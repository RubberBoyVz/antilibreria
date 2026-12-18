import { CONFIG } from './config.js';
import { cleanIsbn, normalizeText, sanitizeCoverUrl } from './utils.js';

const CATEGORY_MAP = [
  [/poetr|poes/i, 'Poesía'],
  [/short stor|cuento/i, 'Cuento'],
  [/juvenil|children|infantil|young adult/i, 'Infantil / Juvenil'],
  [/comic|graphic novel|manga/i, 'Cómic'],
  [/philosoph|filosof/i, 'Filosofía'],
  [/histor/i, 'Historia'],
  [/scien|cienc|math|physics|biolog/i, 'Ciencia'],
  [/drama|theater|theatre|teatro/i, 'Teatro'],
  [/essay|ensay|literary criticism/i, 'Ensayo'],
  [/fiction|novel|novela/i, 'Novela']
];

/**
 * Mapea categorías comunes en inglés (Google Books / Open Library) a etiquetas en español.
 */
export function mapCategoryToSpanish(rawCategory) {
  if (!rawCategory || typeof rawCategory !== 'string') {
    return 'General';
  }
  const trimmed = rawCategory.trim();
  if (!trimmed) {
    return 'General';
  }

  for (const [pattern, spanishLabel] of CATEGORY_MAP) {
    if (pattern.test(trimmed)) {
      return spanishLabel;
    }
  }

  // Si ya coincide con alguna categoría sugerida, respetar su capitalización
  const norm = normalizeText(trimmed);
  const existing = CONFIG.SUGGESTED_CATEGORIES.find((c) => normalizeText(c) === norm);
  return existing || trimmed.slice(0, 40);
}

/**
 * Parsea una respuesta JSON de Google Books API.
 */
export function parseGoogleBooksResponse(data, isbn) {
  const item = data?.items?.[0];
  const info = item?.volumeInfo;
  if (!info || !info.title) {
    return null;
  }

  const authors = Array.isArray(info.authors) && info.authors.length > 0
    ? info.authors.join(', ')
    : '';
  const rawCategory = Array.isArray(info.categories) ? info.categories[0] : '';
  const rawCover = info.imageLinks?.thumbnail || info.imageLinks?.smallThumbnail || '';

  return {
    isbn: cleanIsbn(isbn),
    title: String(info.title).trim(),
    author: authors.trim(),
    category: mapCategoryToSpanish(rawCategory),
    cover_url: sanitizeCoverUrl(rawCover)
  };
}

/**
 * Parsea una respuesta JSON de Open Library API (jscmd=data).
 */
export function parseOpenLibraryResponse(data, isbn) {
  const cleaned = cleanIsbn(isbn);
  const entry = data?.[`ISBN:${cleaned}`];
  if (!entry || !entry.title) {
    return null;
  }

  const authors = Array.isArray(entry.authors)
    ? entry.authors.map((a) => a?.name).filter(Boolean).join(', ')
    : '';

  const firstSubject = Array.isArray(entry.subjects)
    ? (typeof entry.subjects[0] === 'string' ? entry.subjects[0] : entry.subjects[0]?.name)
    : '';

  const rawCover = entry.cover?.medium || entry.cover?.large || entry.cover?.small || '';

  return {
    isbn: cleaned,
    title: String(entry.title).trim(),
    author: authors.trim(),
    category: mapCategoryToSpanish(firstSubject),
    cover_url: sanitizeCoverUrl(rawCover)
  };
}

async function fetchJsonWithTimeout(url, fetchImpl, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, { signal: controller.signal });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Busca metadatos por ISBN usando Google Books como fuente primaria
 * y Open Library como respaldo automático.
 */
export async function lookupBookByIsbn(rawIsbn, fetchImpl = fetch) {
  const isbn = cleanIsbn(rawIsbn);
  if (isbn.length !== 10 && isbn.length !== 13) {
    return {
      found: false,
      isbn,
      reason: 'El ISBN debe tener 10 o 13 dígitos.'
    };
  }

  const timeoutMs = CONFIG.LOOKUP_TIMEOUT_MS;

  // 1. Fuente primaria: Google Books API
  try {
    const gbUrl = `https://www.googleapis.com/books/v1/volumes?q=isbn:${encodeURIComponent(isbn)}`;
    const gbData = await fetchJsonWithTimeout(gbUrl, fetchImpl, timeoutMs);
    const parsed = parseGoogleBooksResponse(gbData, isbn);
    if (parsed) {
      return {
        found: true,
        source: 'Google Books',
        book: parsed
      };
    }
  } catch {
    // Continuar con respaldo Open Library
  }

  // 2. Respaldo automático: Open Library API
  try {
    const olUrl = `https://openlibrary.org/api/books?bibkeys=ISBN:${encodeURIComponent(isbn)}&format=json&jscmd=data`;
    const olData = await fetchJsonWithTimeout(olUrl, fetchImpl, timeoutMs);
    const parsed = parseOpenLibraryResponse(olData, isbn);
    if (parsed) {
      return {
        found: true,
        source: 'Open Library',
        book: parsed
      };
    }
  } catch {
    // Ambos fallaron o excedieron tiempo límite
  }

  return {
    found: false,
    isbn,
    reason: 'No se encontraron metadatos automáticos. Puedes completar el formulario manualmente.'
  };
}
