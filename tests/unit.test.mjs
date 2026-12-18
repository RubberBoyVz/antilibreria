import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import {
  cleanIsbn,
  extractCategories,
  filterBooks,
  findMatchingIsbnCopies,
  groupIdenticalCopies,
  isValidIsbn,
  isValidIsbn10,
  isValidIsbn13,
  normalizeText,
  sanitizeCoverUrl
} from '../js/utils.js';

import {
  lookupBookByIsbn,
  mapCategoryToSpanish,
  parseGoogleBooksResponse,
  parseOpenLibraryResponse
} from '../js/bookLookup.js';

import { CONFIG } from '../js/config.js';
import { createDevServer, parseEnvContent } from '../scripts/dev.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CODE_GS_PATH = path.resolve(__dirname, '../apps-script/Code.gs');

/* ==================== 1. Utilidades de texto, ISBN y catálogo ==================== */

test('normalizeText elimina acentos, diacríticos y mayúsculas', () => {
  assert.equal(normalizeText('  García Márquez — Cien Años  '), 'garcia marquez — cien anos');
  assert.equal(normalizeText('Árbol de Diána · Poesía'), 'arbol de diana · poesia');
  assert.equal(normalizeText(null), '');
});

test('validación de ISBN-10 e ISBN-13 funciona con guiones y rechaza inválidos', () => {
  assert.equal(cleanIsbn('978-84-376-0494-7'), '9788437604947');
  assert.equal(isValidIsbn13('978-84-376-0494-7'), true);
  assert.equal(isValidIsbn13('9788437604948'), false);
  assert.equal(isValidIsbn10('0-306-40615-2'), true);
  assert.equal(isValidIsbn10('0-8044-2957-X'), true);
  assert.equal(isValidIsbn('1234567890123'), false);
});

test('sanitizeCoverUrl convierte http a https y bloquea esquemas inseguros', () => {
  assert.equal(
    sanitizeCoverUrl('http://books.google.com/books/content?id=123'),
    'https://books.google.com/books/content?id=123'
  );
  assert.equal(sanitizeCoverUrl('https://covers.openlibrary.org/b/id/1-M.jpg'), 'https://covers.openlibrary.org/b/id/1-M.jpg');
  assert.equal(sanitizeCoverUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeCoverUrl(''), '');
});

test('filterBooks busca en título, autor, categoría y observaciones sin importar acentos', () => {
  const books = [
    {
      id: '1',
      isbn: '9788437604947',
      title: 'Pedro Páramo',
      author: 'Juan Rulfo',
      category: 'Novela',
      modality: 'intercambio',
      notes: 'Edición Cátedra'
    },
    {
      id: '2',
      isbn: '',
      title: 'Árbol de Diana',
      author: 'Alejandra Pizarnik',
      category: 'Poesía',
      modality: 'donacion',
      notes: 'Pasta dura restaurada'
    }
  ];

  assert.equal(filterBooks(books, { query: 'paramo' }).length, 1);
  assert.equal(filterBooks(books, { query: 'catedra' }).length, 1);
  assert.equal(filterBooks(books, { query: 'pasta dura' }).length, 1);
  assert.equal(filterBooks(books, { modality: 'donacion' }).length, 1);
  assert.equal(filterBooks(books, { category: 'Poesía' }).length, 1);
  assert.deepEqual(extractCategories(books), ['Novela', 'Poesía']);
});

test('groupIdenticalCopies agrupa copias idénticas y separa copias con distinta modalidad u observaciones', () => {
  const books = [
    {
      id: 'a1',
      isbn: '9786071605757',
      title: 'Los amorosos',
      author: 'Jaime Sabines',
      category: 'Poesía',
      modality: 'donacion',
      notes: ''
    },
    {
      id: 'a2',
      isbn: '9786071605757',
      title: 'Los amorosos',
      author: 'Jaime Sabines',
      category: 'Poesía',
      modality: 'donacion',
      notes: ''
    },
    {
      id: 'b1',
      isbn: '9788497592208',
      title: 'Cien años de soledad',
      author: 'Gabriel García Márquez',
      category: 'Novela',
      modality: 'intercambio',
      notes: 'Edición bolsillo'
    },
    {
      id: 'b2',
      isbn: '9788497592208',
      title: 'Cien años de soledad',
      author: 'Gabriel García Márquez',
      category: 'Novela',
      modality: 'venta',
      notes: 'Pasta dura · $120'
    }
  ];

  const grouped = groupIdenticalCopies(books);
  assert.equal(grouped.length, 3);

  const sabines = grouped.find((g) => g.title === 'Los amorosos');
  assert.equal(sabines.copiesCount, 2);
  assert.deepEqual(sabines.copyIds, ['a1', 'a2']);

  const cienAnos = grouped.filter((g) => g.title === 'Cien años de soledad');
  assert.equal(cienAnos.length, 2);
  assert.equal(findMatchingIsbnCopies(books, '978-84-9759-220-8').length, 2);
});

/* ==================== 2. Metadatos ISBN (Google Books + Open Library) ==================== */

test('mapCategoryToSpanish traduce categorías en inglés', () => {
  assert.equal(mapCategoryToSpanish('Poetry / General'), 'Poesía');
  assert.equal(mapCategoryToSpanish('Fiction / Classics'), 'Novela');
  assert.equal(mapCategoryToSpanish('History'), 'Historia');
});

test('parseGoogleBooksResponse normaliza portada a HTTPS y extrae campos', () => {
  const parsed = parseGoogleBooksResponse(
    {
      items: [
        {
          volumeInfo: {
            title: 'Ficciones',
            authors: ['Jorge Luis Borges'],
            categories: ['Short Stories'],
            imageLinks: {
              thumbnail: 'http://books.google.com/books/content?id=abc'
            }
          }
        }
      ]
    },
    '9788420674209'
  );

  assert.deepEqual(parsed, {
    isbn: '9788420674209',
    title: 'Ficciones',
    author: 'Jorge Luis Borges',
    category: 'Cuento',
    cover_url: 'https://books.google.com/books/content?id=abc'
  });
});

test('lookupBookByIsbn hace fallback automático a Open Library si Google Books no encuentra datos', async () => {
  const calls = [];
  const fakeFetch = async (url) => {
    calls.push(url);
    if (url.includes('googleapis.com')) {
      return { ok: true, json: async () => ({ totalItems: 0 }) };
    }
    if (url.includes('openlibrary.org')) {
      return {
        ok: true,
        json: async () => ({
          'ISBN:9788437604947': {
            title: 'Pedro Páramo',
            authors: [{ name: 'Juan Rulfo' }],
            subjects: [{ name: 'Fiction' }],
            cover: { medium: 'http://covers.openlibrary.org/b/id/999-M.jpg' }
          }
        })
      };
    }
    throw new Error('Unexpected URL');
  };

  const result = await lookupBookByIsbn('978-84-376-0494-7', fakeFetch);
  assert.equal(calls.length, 2);
  assert.equal(result.found, true);
  assert.equal(result.source, 'Open Library');
  assert.equal(result.book.title, 'Pedro Páramo');
  assert.equal(result.book.author, 'Juan Rulfo');
  assert.equal(result.book.category, 'Novela');
  assert.equal(result.book.cover_url, 'https://covers.openlibrary.org/b/id/999-M.jpg');
});

test('parseOpenLibraryResponse devuelve null cuando falta la clave', () => {
  assert.equal(parseOpenLibraryResponse({}, '9788437604947'), null);
});

/* ==================== 3. Backend Google Apps Script (Code.gs simulado) ==================== */

function createAppsScriptSandbox({ pin = '4321' } = {}) {
  const sheets = new Map();

  function makeSheet(name) {
    const grid = [];

    const ensureSize = (rows, cols) => {
      while (grid.length < rows) grid.push([]);
      for (let r = 0; r < rows; r++) {
        while (grid[r].length < cols) grid[r].push('');
      }
    };

    const sheetObj = {
      name,
      frozenRows: 0,
      setFrozenRows(n) {
        this.frozenRows = n;
      },
      getLastRow() {
        return grid.length;
      },
      getDataRange() {
        return {
          getValues: () => grid.map((row) => [...row])
        };
      },
      getRange(rowOrA1, col, numRows = 1, numCols = 1) {
        if (typeof rowOrA1 === 'string') {
          return {
            setNumberFormat: () => {}
          };
        }
        return {
          setValues(values) {
            ensureSize(rowOrA1 - 1 + values.length, col - 1 + (values[0]?.length || numCols));
            for (let r = 0; r < values.length; r++) {
              for (let c = 0; c < values[r].length; c++) {
                grid[rowOrA1 - 1 + r][col - 1 + c] = values[r][c];
              }
            }
          },
          setValue(val) {
            ensureSize(rowOrA1, col);
            grid[rowOrA1 - 1][col - 1] = val;
          },
          setFontWeight: () => {},
          setNumberFormat: () => {}
        };
      },
      _grid: grid
    };

    sheets.set(name, sheetObj);
    return sheetObj;
  }

  const sandbox = {
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ({
        getSheetByName: (name) => sheets.get(name) || null,
        insertSheet: (name) => makeSheet(name)
      })
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (key) => (key === 'ADMIN_PIN' ? pin : null)
      })
    },
    LockService: {
      getScriptLock: () => ({
        tryLock: () => true,
        releaseLock: () => {}
      })
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (text) => ({
        _text: text,
        setMimeType() {
          return this;
        },
        getContent() {
          return this._text;
        }
      })
    },
    Date,
    Math,
    JSON,
    Object,
    String,
    parseInt,
    isNaN
  };

  const source = fs.readFileSync(CODE_GS_PATH, 'utf8');
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);
  return { sandbox, sheets };
}

test('Code.gs: setupSheet, verify PIN, add individual/múltiple con observaciones, fórmula segura y remove individual', () => {
  const { sandbox, sheets } = createAppsScriptSandbox({ pin: '9876' });

  // 1. Configurar hoja con 10 columnas A:J
  const setupRes = sandbox.setupSheet();
  assert.equal(setupRes.ok, true);
  assert.equal(setupRes.headers.length, 10);
  assert.equal(setupRes.headers[9], 'notes');

  // 2. PIN incorrecto rechazado
  const badPin = JSON.parse(
    sandbox.doPost({ postData: { contents: JSON.stringify({ pin: '0000', action: 'verify' }) } }).getContent()
  );
  assert.equal(badPin.ok, false);

  // 3. PIN correcto aceptado
  const goodPin = JSON.parse(
    sandbox.doPost({ postData: { contents: JSON.stringify({ pin: '9876', action: 'verify' }) } }).getContent()
  );
  assert.equal(goodPin.ok, true);

  // 4. Alta de 2 copias con observaciones e intento de inyección de fórmula
  const addRes = JSON.parse(
    sandbox
      .doPost({
        postData: {
          contents: JSON.stringify({
            pin: '9876',
            action: 'add',
            quantity: 2,
            book: {
              isbn: '978-84-376-0494-7',
              title: 'Pedro Páramo',
              author: 'Juan Rulfo',
              category: 'Novela',
              cover_url: 'http://example.com/cover.jpg',
              modality: 'intercambio',
              notes: '=SUM(A1:A2) pasta dura'
            }
          })
        }
      })
      .getContent()
  );

  assert.equal(addRes.ok, true);
  assert.equal(addRes.count, 2);
  assert.equal(addRes.books.length, 2);
  assert.notEqual(addRes.books[0].id, addRes.books[1].id);
  assert.equal(addRes.books[0].cover_url, 'https://example.com/cover.jpg');

  // Verificar sanitización contra inyección de fórmula en la celda de Sheets
  const rawGrid = sheets.get('libros')._grid;
  assert.equal(rawGrid.length, 3); // encabezado + 2 copias
  assert.equal(rawGrid[1][9].startsWith("'="), true);

  // 5. doGet devuelve las 2 copias disponibles
  const getBefore = JSON.parse(sandbox.doGet({}).getContent());
  assert.equal(getBefore.ok, true);
  assert.equal(getBefore.count, 2);

  // 6. Dar de baja SOLO la primera copia; la segunda sigue disponible
  const removeRes = JSON.parse(
    sandbox
      .doPost({
        postData: {
          contents: JSON.stringify({
            pin: '9876',
            action: 'remove',
            id: addRes.books[0].id
          })
        }
      })
      .getContent()
  );
  assert.equal(removeRes.ok, true);
  assert.equal(removeRes.status, 'entregado');

  const getAfter = JSON.parse(sandbox.doGet({}).getContent());
  assert.equal(getAfter.count, 1);
  assert.equal(getAfter.books[0].id, addRes.books[1].id);
});

/* ==================== 4. Variables de entorno (.env) y servidor local ==================== */

test('parseEnvContent soporta comentarios, comillas, prefijo export y URLs', () => {
  const parsed = parseEnvContent(`
    # Comentario de prueba
    API_URL=https://script.google.com/macros/s/TEST_ID/exec
    export QUOTED="https://example.com/path?a=1&b=2"
    SINGLE='valor_simple'
  `);
  assert.equal(parsed.API_URL, 'https://script.google.com/macros/s/TEST_ID/exec');
  assert.equal(parsed.QUOTED, 'https://example.com/path?a=1&b=2');
  assert.equal(parsed.SINGLE, 'valor_simple');
});

test('CONFIG carga sin errores con js/env.js por defecto en el repositorio', () => {
  assert.equal(CONFIG.SITE_NAME, 'Anti Librería Misterios');
  assert.equal(typeof CONFIG.API_URL, 'string');
});

test('createDevServer inyecta /js/env.js en memoria y bloquea acceso directo a /.env', async () => {
  const tmpEnv = path.resolve(__dirname, '.tmp-test-env');
  fs.writeFileSync(tmpEnv, 'API_URL=https://script.google.com/macros/s/DEMO_TEST/exec\n', 'utf8');

  const server = createDevServer({ envPath: tmpEnv });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const { port } = server.address();
    const envRes = await fetch(`http://127.0.0.1:${port}/js/env.js`);
    assert.equal(envRes.status, 200);
    const envText = await envRes.text();
    assert.match(envText, /https:\/\/script\.google\.com\/macros\/s\/DEMO_TEST\/exec/);

    const dotEnvRes = await fetch(`http://127.0.0.1:${port}/.env`);
    assert.equal(dotEnvRes.status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpEnv, { force: true });
  }
});
