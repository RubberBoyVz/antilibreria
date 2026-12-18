import { CONFIG } from './config.js';

/**
 * Normaliza texto para búsqueda insensible a acentos, diacríticos y mayúsculas.
 */
export function normalizeText(value) {
  if (value === null || value === undefined) {
    return '';
  }
  return String(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/**
 * Limpia un ISBN eliminando guiones, espacios y caracteres ajenos.
 */
export function cleanIsbn(raw) {
  if (raw === null || raw === undefined) {
    return '';
  }
  return String(raw).replace(/[^0-9Xx]/g, '').toUpperCase();
}

/**
 * Valida dígito verificador de ISBN-10.
 */
export function isValidIsbn10(isbn) {
  const cleaned = cleanIsbn(isbn);
  if (!/^[0-9]{9}[0-9X]$/.test(cleaned)) {
    return false;
  }
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    const digit = cleaned[i] === 'X' ? 10 : Number(cleaned[i]);
    sum += digit * (10 - i);
  }
  return sum % 11 === 0;
}

/**
 * Valida dígito verificador de ISBN-13 (prefijo 978 o 979).
 */
export function isValidIsbn13(isbn) {
  const cleaned = cleanIsbn(isbn);
  if (!/^(978|979)[0-9]{10}$/.test(cleaned)) {
    return false;
  }
  let sum = 0;
  for (let i = 0; i < 13; i++) {
    const digit = Number(cleaned[i]);
    sum += i % 2 === 0 ? digit : digit * 3;
  }
  return sum % 10 === 0;
}

/**
 * Valida si una cadena es un ISBN-10 o ISBN-13 válido.
 */
export function isValidIsbn(raw) {
  const cleaned = cleanIsbn(raw);
  return isValidIsbn10(cleaned) || isValidIsbn13(cleaned);
}

/**
 * Normaliza URLs de portada a HTTPS y descarta esquemas inseguros.
 */
export function sanitizeCoverUrl(url) {
  if (!url || typeof url !== 'string') {
    return '';
  }
  const trimmed = url.trim();
  if (trimmed.startsWith('https://')) {
    return trimmed;
  }
  if (trimmed.startsWith('http://')) {
    return 'https://' + trimmed.slice(7);
  }
  return '';
}

/**
 * Normaliza modalidad a uno de los valores admitidos.
 */
export function normalizeModality(value) {
  const key = normalizeText(value);
  if (key === 'donacion' || key === 'intercambio' || key === 'venta') {
    return key;
  }
  return 'intercambio';
}

export function getModalityLabel(modality) {
  const key = normalizeModality(modality);
  return CONFIG.MODALITIES[key]?.label || 'Intercambio';
}

/**
 * Filtra ejemplares en memoria por texto libre, modalidad y categoría.
 * Busca en título, autor, categoría, ISBN y observaciones (notes).
 */
export function filterBooks(books, { query = '', modality = 'all', category = 'all' } = {}) {
  const normQuery = normalizeText(query);
  const queryTokens = normQuery ? normQuery.split(/\s+/).filter(Boolean) : [];
  const normModality = normalizeText(modality);
  const normCategory = normalizeText(category);

  return books.filter((book) => {
    if (normModality && normModality !== 'all') {
      if (normalizeModality(book.modality) !== normModality) {
        return false;
      }
    }

    if (normCategory && normCategory !== 'all') {
      if (normalizeText(book.category || 'General') !== normCategory) {
        return false;
      }
    }

    if (queryTokens.length > 0) {
      const haystack = normalizeText(
        [book.title, book.author, book.category, book.isbn, book.notes].filter(Boolean).join(' ')
      );
      return queryTokens.every((token) => haystack.includes(token));
    }

    return true;
  });
}

/**
 * Agrupación inteligente para el catálogo público:
 * - Si varias copias tienen el mismo título, autor, modalidad y observaciones,
 *   se agrupan en una sola tarjeta con `copiesCount`.
 * - Si difieren en modalidad u observaciones, permanecen separadas.
 */
export function groupIdenticalCopies(books) {
  const groups = new Map();

  for (const book of books) {
    const key = [
      normalizeText(book.title),
      normalizeText(book.author),
      normalizeModality(book.modality),
      normalizeText(book.notes || '')
    ].join('||');

    if (!groups.has(key)) {
      groups.set(key, {
        ...book,
        modality: normalizeModality(book.modality),
        cover_url: sanitizeCoverUrl(book.cover_url),
        notes: (book.notes || '').trim(),
        copiesCount: 1,
        copyIds: [book.id]
      });
    } else {
      const existing = groups.get(key);
      existing.copiesCount += 1;
      existing.copyIds.push(book.id);
      if (!existing.cover_url && book.cover_url) {
        existing.cover_url = sanitizeCoverUrl(book.cover_url);
      }
      if ((!existing.category || existing.category === 'General') && book.category) {
        existing.category = book.category;
      }
      if (!existing.isbn && book.isbn) {
        existing.isbn = cleanIsbn(book.isbn);
      }
    }
  }

  return Array.from(groups.values());
}

/**
 * Encuentra copias disponibles con el mismo ISBN (para avisos en alta y búsqueda en baja).
 */
export function findMatchingIsbnCopies(books, isbn) {
  const cleaned = cleanIsbn(isbn);
  if (!cleaned) {
    return [];
  }
  return books.filter((book) => cleanIsbn(book.isbn) === cleaned);
}

/**
 * Extrae categorías únicas ordenadas alfabéticamente a partir de los libros disponibles.
 */
export function extractCategories(books) {
  const map = new Map();
  for (const book of books) {
    const label = (book.category || 'General').trim() || 'General';
    const key = normalizeText(label);
    if (!map.has(key)) {
      map.set(key, label);
    }
  }
  return Array.from(map.values()).sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));
}

/* ==================== Caché en sessionStorage ==================== */

export function readCatalogCache() {
  try {
    if (typeof sessionStorage === 'undefined') {
      return null;
    }
    const raw = sessionStorage.getItem(CONFIG.CACHE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.books) || typeof parsed.timestamp !== 'number') {
      return null;
    }
    const age = Date.now() - parsed.timestamp;
    if (age > CONFIG.CACHE_TTL_MS) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function writeCatalogCache(books) {
  try {
    if (typeof sessionStorage === 'undefined') {
      return;
    }
    sessionStorage.setItem(
      CONFIG.CACHE_KEY,
      JSON.stringify({ timestamp: Date.now(), books })
    );
  } catch {
    // Ignorar errores de cuota/modo privado
  }
}

export function clearCatalogCache() {
  try {
    if (typeof sessionStorage === 'undefined') {
      return;
    }
    sessionStorage.removeItem(CONFIG.CACHE_KEY);
  } catch {
    // Ignorar
  }
}

/* ==================== Datos iniciales de Modo Demo ==================== */

const DEMO_SEED_BOOKS = [
  {
    id: 'demo_1',
    isbn: '9788437604947',
    title: 'Pedro Páramo',
    author: 'Juan Rulfo',
    category: 'Novela',
    cover_url: '',
    modality: 'intercambio',
    status: 'disponible',
    created_at: '2026-12-10',
    notes: 'Edición Cátedra, muy buen estado'
  },
  {
    id: 'demo_2',
    isbn: '9786071605757',
    title: 'Los amorosos y otros poemas',
    author: 'Jaime Sabines',
    category: 'Poesía',
    cover_url: '',
    modality: 'donacion',
    status: 'disponible',
    created_at: '2026-12-11',
    notes: ''
  },
  {
    id: 'demo_3',
    isbn: '9786071605757',
    title: 'Los amorosos y otros poemas',
    author: 'Jaime Sabines',
    category: 'Poesía',
    cover_url: '',
    modality: 'donacion',
    status: 'disponible',
    created_at: '2026-12-12',
    notes: ''
  },
  {
    id: 'demo_4',
    isbn: '9788497592208',
    title: 'Cien años de soledad',
    author: 'Gabriel García Márquez',
    category: 'Novela',
    cover_url: '',
    modality: 'intercambio',
    status: 'disponible',
    created_at: '2026-12-12',
    notes: 'Edición bolsillo, hojas amarillas por el tiempo'
  },
  {
    id: 'demo_5',
    isbn: '9788497592208',
    title: 'Cien años de soledad',
    author: 'Gabriel García Márquez',
    category: 'Novela',
    cover_url: '',
    modality: 'venta',
    status: 'disponible',
    created_at: '2026-12-13',
    notes: 'Pasta dura ilustrada · $120'
  },
  {
    id: 'demo_6',
    isbn: '',
    title: 'Antología de poesía mexicana',
    author: 'Varios autores',
    category: 'Poesía',
    cover_url: '',
    modality: 'donacion',
    status: 'disponible',
    created_at: '2026-12-14',
    notes: 'Edición antigua 1978 sin ISBN, lomo restaurado'
  },
  {
    id: 'demo_7',
    isbn: '9788420674209',
    title: 'Ficciones',
    author: 'Jorge Luis Borges',
    category: 'Cuento',
    cover_url: '',
    modality: 'intercambio',
    status: 'disponible',
    created_at: '2026-12-15',
    notes: 'Sin subrayados'
  },
  {
    id: 'demo_8',
    isbn: '9788433966612',
    title: 'Los detectives salvajes',
    author: 'Roberto Bolaño',
    category: 'Novela',
    cover_url: '',
    modality: 'venta',
    status: 'disponible',
    created_at: '2026-12-16',
    notes: 'Anagrama · $150'
  },
  {
    id: 'demo_9',
    isbn: '9788426418197',
    title: 'Árbol de Diana',
    author: 'Alejandra Pizarnik',
    category: 'Poesía',
    cover_url: '',
    modality: 'intercambio',
    status: 'disponible',
    created_at: '2026-12-17',
    notes: 'Edición Lumen, excelente estado'
  }
];

function loadDemoBooks() {
  try {
    const raw = localStorage.getItem(CONFIG.DEMO_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed;
      }
    }
  } catch {
    // Fallback a semilla
  }
  saveDemoBooks(DEMO_SEED_BOOKS);
  return DEMO_SEED_BOOKS.map((b) => ({ ...b }));
}

function saveDemoBooks(books) {
  try {
    localStorage.setItem(CONFIG.DEMO_STORAGE_KEY, JSON.stringify(books));
  } catch {
    // Ignorar
  }
}

/* ==================== Cliente API (Apps Script + Modo Demo) ==================== */

async function fetchWithTimeout(url, options = {}, timeoutMs = CONFIG.API_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      ...options,
      redirect: 'follow',
      signal: controller.signal
    });
    return response;
  } finally {
    clearTimeout(timer);
  }
}

export const apiClient = {
  isDemoMode() {
    return !CONFIG.API_URL || !CONFIG.API_URL.trim();
  },

  async fetchBooks({ forceRefresh = false } = {}) {
    if (!forceRefresh) {
      const cached = readCatalogCache();
      if (cached) {
        return {
          books: cached.books,
          fromCache: true,
          demo: this.isDemoMode()
        };
      }
    }

    if (this.isDemoMode()) {
      const books = loadDemoBooks().filter(
        (b) => normalizeText(b.status || 'disponible') === 'disponible'
      );
      writeCatalogCache(books);
      return { books, fromCache: false, demo: true };
    }

    const url = forceRefresh
      ? `${CONFIG.API_URL}${CONFIG.API_URL.includes('?') ? '&' : '?'}_t=${Date.now()}`
      : CONFIG.API_URL;

    const response = await fetchWithTimeout(url, { method: 'GET' });
    if (!response.ok) {
      throw new Error(`No se pudo consultar el inventario (HTTP ${response.status}).`);
    }

    const data = await response.json();
    if (!data || data.ok === false) {
      throw new Error(data?.error || 'Respuesta inválida del servidor.');
    }

    const books = Array.isArray(data.books) ? data.books : [];
    writeCatalogCache(books);
    return { books, fromCache: false, demo: false };
  },

  async postAction(payload) {
    const response = await fetchWithTimeout(CONFIG.API_URL, {
      method: 'POST',
      // text/plain evita CORS preflight OPTIONS en Google Apps Script
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload)
    });

    if (!response.ok) {
      throw new Error(`Error al comunicar con el inventario (HTTP ${response.status}).`);
    }

    const data = await response.json();
    if (!data || data.ok === false) {
      throw new Error(data?.error || 'No se pudo completar la operación.');
    }
    return data;
  },

  async verifyPin(pin) {
    const cleanedPin = String(pin || '').trim();
    if (!cleanedPin) {
      throw new Error('Ingresa el PIN.');
    }

    if (this.isDemoMode()) {
      if (cleanedPin !== CONFIG.DEMO_PIN) {
        throw new Error(`PIN incorrecto (en modo demo usa ${CONFIG.DEMO_PIN}).`);
      }
      return { ok: true, demo: true };
    }

    return this.postAction({ pin: cleanedPin, action: 'verify' });
  },

  async addBook(pin, bookData, quantity = 1) {
    const qty = Math.min(Math.max(parseInt(quantity, 10) || 1, 1), 20);
    const sanitizedBook = {
      isbn: cleanIsbn(bookData.isbn),
      title: String(bookData.title || '').trim(),
      author: String(bookData.author || '').trim(),
      category: String(bookData.category || '').trim() || 'General',
      cover_url: sanitizeCoverUrl(bookData.cover_url),
      modality: normalizeModality(bookData.modality),
      notes: String(bookData.notes || '').trim()
    };

    if (!sanitizedBook.title || !sanitizedBook.author) {
      throw new Error('Título y autor son obligatorios.');
    }

    if (this.isDemoMode()) {
      if (String(pin || '').trim() !== CONFIG.DEMO_PIN) {
        throw new Error(`PIN incorrecto (en modo demo usa ${CONFIG.DEMO_PIN}).`);
      }
      const current = loadDemoBooks();
      const today = new Date().toISOString().slice(0, 10);
      const created = [];

      for (let i = 0; i < qty; i++) {
        const entry = {
          id: `demo_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}_${i}`,
          ...sanitizedBook,
          status: 'disponible',
          created_at: today
        };
        current.push(entry);
        created.push(entry);
      }

      saveDemoBooks(current);
      clearCatalogCache();
      return { ok: true, count: created.length, book: created[0], books: created, demo: true };
    }

    const result = await this.postAction({
      pin: String(pin || '').trim(),
      action: 'add',
      quantity: qty,
      book: sanitizedBook
    });
    clearCatalogCache();
    return result;
  },

  async removeBook(pin, id) {
    const targetId = String(id || '').trim();
    if (!targetId) {
      throw new Error('ID de ejemplar inválido.');
    }

    if (this.isDemoMode()) {
      if (String(pin || '').trim() !== CONFIG.DEMO_PIN) {
        throw new Error(`PIN incorrecto (en modo demo usa ${CONFIG.DEMO_PIN}).`);
      }
      const current = loadDemoBooks();
      const idx = current.findIndex((b) => b.id === targetId && b.status === 'disponible');
      if (idx === -1) {
        throw new Error('No se encontró ese ejemplar disponible.');
      }
      current[idx] = { ...current[idx], status: 'entregado' };
      saveDemoBooks(current);
      clearCatalogCache();
      return { ok: true, id: targetId, status: 'entregado', demo: true };
    }

    const result = await this.postAction({
      pin: String(pin || '').trim(),
      action: 'remove',
      id: targetId
    });
    clearCatalogCache();
    return result;
  }
};

/* ==================== Utilidades visuales seguras (DOM) ==================== */

const COVER_PALETTES = [
  ['#1f3a32', '#f4ede0'],
  ['#6b3226', '#fbf3ea'],
  ['#2f3e52', '#eef3f8'],
  ['#4e3b2b', '#f7efe6'],
  ['#3c4a2e', '#f2f5ec'],
  ['#523249', '#f8eff5']
];

function pickCoverPalette(seedText) {
  let hash = 0;
  const text = String(seedText || 'libro');
  for (let i = 0; i < text.length; i++) {
    hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
  }
  return COVER_PALETTES[hash % COVER_PALETTES.length];
}

function getInitials(title) {
  const words = String(title || 'L')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'L';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

/**
 * Construye una portada segura con <img> y respaldo tipográfico automático.
 */
export function createBookCoverElement(book) {
  const wrapper = document.createElement('div');
  wrapper.className = 'book-cover';

  const renderFallback = () => {
    wrapper.textContent = '';
    const [bg, fg] = pickCoverPalette(book.title + book.author);
    const placeholder = document.createElement('div');
    placeholder.className = 'book-cover-fallback';
    placeholder.style.backgroundColor = bg;
    placeholder.style.color = fg;

    const initials = document.createElement('span');
    initials.className = 'book-cover-initials';
    initials.textContent = getInitials(book.title);

    const miniTitle = document.createElement('span');
    miniTitle.className = 'book-cover-mini-title';
    miniTitle.textContent = (book.title || '').slice(0, 26);

    placeholder.append(initials, miniTitle);
    wrapper.appendChild(placeholder);
  };

  const safeUrl = sanitizeCoverUrl(book.cover_url);
  if (safeUrl) {
    const img = document.createElement('img');
    img.src = safeUrl;
    img.alt = `Portada de ${book.title || 'libro'}`;
    img.loading = 'lazy';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    img.addEventListener('error', renderFallback, { once: true });
    wrapper.appendChild(img);
  } else {
    renderFallback();
  }

  return wrapper;
}

/**
 * Muestra un mensaje toast temporal accesible.
 */
export function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = `toast toast--${type}`;
  toast.setAttribute('role', 'status');
  toast.textContent = message;

  container.appendChild(toast);
  requestAnimationFrame(() => toast.classList.add('toast--visible'));

  setTimeout(() => {
    toast.classList.remove('toast--visible');
    setTimeout(() => toast.remove(), 260);
  }, 3400);
}
