/**
 * Anti Librería Misterios — Backend Google Apps Script (Web App)
 *
 * Hoja de cálculo: "Inventario Anti Librería Misterios"
 * Pestaña: "libros"
 * Columnas (A:J):
 *   A: id | B: isbn | C: title | D: author | E: category
 *   F: cover_url | G: modality | H: status | I: created_at | J: notes
 *
 * Configuración requerida:
 *   1. Ejecutar setupSheet() una vez desde el editor de Apps Script.
 *   2. En Configuración del proyecto -> Propiedades de la secuencia de comandos,
 *      agregar la propiedad ADMIN_PIN con el PIN numérico del encargado.
 *   3. Implementar -> Nueva implementación -> Aplicación web:
 *      - Ejecutar como: Yo
 *      - Quién tiene acceso: Cualquier persona
 */

var SHEET_NAME = 'libros';
var HEADERS = [
  'id',
  'isbn',
  'title',
  'author',
  'category',
  'cover_url',
  'modality',
  'status',
  'created_at',
  'notes'
];
var VALID_MODALITIES = ['donacion', 'intercambio', 'venta'];
var MAX_BATCH_QUANTITY = 20;

/**
 * Crea o verifica la pestaña "libros" con los encabezados A1:J1 y formato de texto para ISBN.
 * Ejecutar manualmente una vez al configurar la hoja de cálculo.
 */
function setupSheet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_NAME);

  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
  }

  var headerRange = sheet.getRange(1, 1, 1, HEADERS.length);
  headerRange.setValues([HEADERS]);
  headerRange.setFontWeight('bold');
  sheet.setFrozenRows(1);

  // Evita que Google Sheets convierta ISBN-13 en notación científica
  sheet.getRange('B:B').setNumberFormat('@');

  return { ok: true, sheet: SHEET_NAME, headers: HEADERS };
}

/**
 * Endpoint GET público: devuelve todos los libros con status === 'disponible'.
 */
function doGet(e) {
  try {
    var sheet = getBooksSheet_(false);
    if (!sheet) {
      return jsonResponse_({
        ok: true,
        count: 0,
        updated_at: new Date().toISOString(),
        books: []
      });
    }

    var values = sheet.getDataRange().getValues();
    if (!values || values.length <= 1) {
      return jsonResponse_({
        ok: true,
        count: 0,
        updated_at: new Date().toISOString(),
        books: []
      });
    }

    var colMap = buildColumnMap_(values[0]);
    var books = [];

    for (var i = 1; i < values.length; i++) {
      var row = values[i];
      var title = cleanText_(row[colMap.title]);
      var status = cleanText_(row[colMap.status]).toLowerCase();

      if (!title || status !== 'disponible') {
        continue;
      }

      books.push({
        id: cleanText_(row[colMap.id]) || ('row_' + (i + 1)),
        isbn: cleanIsbn_(row[colMap.isbn]),
        title: title,
        author: cleanText_(row[colMap.author]) || 'Autor desconocido',
        category: cleanText_(row[colMap.category]) || 'General',
        cover_url: normalizeCoverUrl_(row[colMap.cover_url]),
        modality: normalizeModality_(row[colMap.modality]),
        status: 'disponible',
        created_at: formatCellDate_(row[colMap.created_at]),
        notes: cleanText_(row[colMap.notes])
      });
    }

    return jsonResponse_({
      ok: true,
      count: books.length,
      updated_at: new Date().toISOString(),
      books: books
    });
  } catch (err) {
    return jsonResponse_({
      ok: false,
      error: 'Error al leer el inventario: ' + (err && err.message ? err.message : String(err))
    });
  }
}

/**
 * Endpoint POST protegido por PIN:
 *   - action: 'verify' -> valida el PIN del encargado
 *   - action: 'add'    -> inserta 1 o más copias físicas (quantity: 1..20)
 *   - action: 'remove' -> cambia status a 'entregado' para un id específico
 *
 * Nota CORS: el cliente envía el JSON como Content-Type: text/plain;charset=utf-8
 * para evitar preflight OPTIONS en Google Apps Script.
 */
function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse_({ ok: false, error: 'Solicitud vacía.' });
    }

    var payload;
    try {
      payload = JSON.parse(e.postData.contents);
    } catch (parseErr) {
      return jsonResponse_({ ok: false, error: 'JSON inválido en la solicitud.' });
    }

    var pinCheck = validatePin_(payload.pin);
    if (!pinCheck.ok) {
      return jsonResponse_(pinCheck);
    }

    var action = cleanText_(payload.action).toLowerCase();

    if (action === 'verify') {
      return jsonResponse_({ ok: true, message: 'PIN válido.' });
    }

    if (action === 'add') {
      return handleAddBook_(payload);
    }

    if (action === 'remove') {
      return handleRemoveBook_(payload);
    }

    return jsonResponse_({ ok: false, error: 'Acción no reconocida: ' + action });
  } catch (err) {
    return jsonResponse_({
      ok: false,
      error: 'Error en el servidor: ' + (err && err.message ? err.message : String(err))
    });
  }
}

/**
 * Inserta uno o varios ejemplares físicos con bloqueo de concurrencia.
 */
function handleAddBook_(payload) {
  var bookInput = payload.book || payload;
  var title = cleanText_(bookInput.title);
  var author = cleanText_(bookInput.author);

  if (!title) {
    return jsonResponse_({ ok: false, error: 'El título es obligatorio.' });
  }
  if (!author) {
    return jsonResponse_({ ok: false, error: 'El autor es obligatorio.' });
  }

  var quantity = parseInt(payload.quantity || bookInput.quantity || 1, 10);
  if (isNaN(quantity) || quantity < 1) {
    quantity = 1;
  }
  if (quantity > MAX_BATCH_QUANTITY) {
    quantity = MAX_BATCH_QUANTITY;
  }

  var isbn = cleanIsbn_(bookInput.isbn);
  var category = cleanText_(bookInput.category) || 'General';
  var coverUrl = normalizeCoverUrl_(bookInput.cover_url);
  var modality = normalizeModality_(bookInput.modality);
  var notes = cleanText_(bookInput.notes);
  var createdAt = formatTodayIso_();

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    return jsonResponse_({
      ok: false,
      error: 'El inventario está ocupado procesando otro cambio. Intenta de nuevo.'
    });
  }

  try {
    var sheet = getBooksSheet_(true);
    var rows = [];
    var createdBooks = [];

    for (var i = 0; i < quantity; i++) {
      var id = generateShortId_(i);
      var bookObj = {
        id: id,
        isbn: isbn,
        title: title,
        author: author,
        category: category,
        cover_url: coverUrl,
        modality: modality,
        status: 'disponible',
        created_at: createdAt,
        notes: notes
      };

      createdBooks.push(bookObj);
      rows.push([
        id,
        sanitizeFormulaCell_(isbn),
        sanitizeFormulaCell_(title),
        sanitizeFormulaCell_(author),
        sanitizeFormulaCell_(category),
        sanitizeFormulaCell_(coverUrl),
        modality,
        'disponible',
        createdAt,
        sanitizeFormulaCell_(notes)
      ]);
    }

    var startRow = Math.max(sheet.getLastRow() + 1, 2);
    var targetRange = sheet.getRange(startRow, 1, rows.length, HEADERS.length);
    sheet.getRange(startRow, 2, rows.length, 1).setNumberFormat('@');
    sheet.getRange(startRow, 9, rows.length, 1).setNumberFormat('@');
    targetRange.setValues(rows);

    return jsonResponse_({
      ok: true,
      count: createdBooks.length,
      book: createdBooks[0],
      books: createdBooks
    });
  } finally {
    lock.releaseLock();
  }
}

/**
 * Marca un ejemplar físico específico (por id) como 'entregado'.
 */
function handleRemoveBook_(payload) {
  var targetId = cleanText_(payload.id || (payload.book && payload.book.id));
  if (!targetId) {
    return jsonResponse_({ ok: false, error: 'Falta el ID del ejemplar a dar de baja.' });
  }

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    return jsonResponse_({
      ok: false,
      error: 'El inventario está ocupado procesando otro cambio. Intenta de nuevo.'
    });
  }

  try {
    var sheet = getBooksSheet_(false);
    if (!sheet) {
      return jsonResponse_({ ok: false, error: 'No existe la pestaña "' + SHEET_NAME + '".' });
    }

    var values = sheet.getDataRange().getValues();
    if (!values || values.length <= 1) {
      return jsonResponse_({ ok: false, error: 'El inventario está vacío.' });
    }

    var colMap = buildColumnMap_(values[0]);

    for (var i = 1; i < values.length; i++) {
      var rowId = cleanText_(values[i][colMap.id]) || ('row_' + (i + 1));
      if (rowId === targetId) {
        var currentStatus = cleanText_(values[i][colMap.status]).toLowerCase();
        if (currentStatus === 'entregado') {
          return jsonResponse_({ ok: false, error: 'Este ejemplar ya fue marcado como entregado.' });
        }

        sheet.getRange(i + 1, colMap.status + 1).setValue('entregado');
        return jsonResponse_({
          ok: true,
          id: targetId,
          status: 'entregado'
        });
      }
    }

    return jsonResponse_({ ok: false, error: 'No se encontró un ejemplar disponible con ese ID.' });
  } finally {
    lock.releaseLock();
  }
}

/* ==================== Utilidades internas ==================== */

function getBooksSheet_(createIfMissing) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet && createIfMissing) {
    setupSheet();
    sheet = ss.getSheetByName(SHEET_NAME);
  }
  return sheet;
}

function buildColumnMap_(headerRow) {
  var map = {
    id: 0,
    isbn: 1,
    title: 2,
    author: 3,
    category: 4,
    cover_url: 5,
    modality: 6,
    status: 7,
    created_at: 8,
    notes: 9
  };

  if (!headerRow || !headerRow.length) {
    return map;
  }

  for (var i = 0; i < headerRow.length; i++) {
    var key = cleanText_(headerRow[i]).toLowerCase();
    if (Object.prototype.hasOwnProperty.call(map, key)) {
      map[key] = i;
    }
  }

  return map;
}

function validatePin_(inputPin) {
  var expectedPin = PropertiesService.getScriptProperties().getProperty('ADMIN_PIN');
  if (!expectedPin) {
    return {
      ok: false,
      error: 'ADMIN_PIN no está configurado en Propiedades del Script.'
    };
  }

  var provided = cleanText_(inputPin);
  if (!provided || provided !== String(expectedPin).trim()) {
    return { ok: false, error: 'PIN incorrecto.' };
  }

  return { ok: true };
}

function cleanText_(value) {
  if (value === null || value === undefined) {
    return '';
  }
  return String(value).trim();
}

function cleanIsbn_(value) {
  return cleanText_(value).replace(/[^0-9Xx]/g, '').toUpperCase();
}

function normalizeModality_(value) {
  var cleaned = cleanText_(value)
    .toLowerCase()
    .replace('ó', 'o');
  return VALID_MODALITIES.indexOf(cleaned) !== -1 ? cleaned : 'intercambio';
}

function normalizeCoverUrl_(value) {
  var url = cleanText_(value);
  if (!url) {
    return '';
  }
  if (url.indexOf('http://') === 0) {
    return 'https://' + url.slice(7);
  }
  if (url.indexOf('https://') === 0) {
    return url;
  }
  return '';
}

function sanitizeFormulaCell_(value) {
  var str = cleanText_(value);
  if (!str) {
    return '';
  }
  var firstChar = str.charAt(0);
  if (
    firstChar === '=' ||
    firstChar === '+' ||
    firstChar === '-' ||
    firstChar === '@' ||
    firstChar === '\t' ||
    firstChar === '\r'
  ) {
    return "'" + str;
  }
  return str;
}

function formatTodayIso_() {
  var now = new Date();
  if (typeof Utilities !== 'undefined' && typeof Session !== 'undefined') {
    return Utilities.formatDate(now, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  return now.toISOString().slice(0, 10);
}

function formatCellDate_(value) {
  if (!value) {
    return '';
  }
  if (Object.prototype.toString.call(value) === '[object Date]' && !isNaN(value.getTime())) {
    if (typeof Utilities !== 'undefined' && typeof Session !== 'undefined') {
      return Utilities.formatDate(value, Session.getScriptTimeZone(), 'yyyy-MM-dd');
    }
    return value.toISOString().slice(0, 10);
  }
  return cleanText_(value);
}

function generateShortId_(offset) {
  var ts = Date.now().toString(36);
  var rnd = Math.floor(Math.random() * 1679616).toString(36);
  while (rnd.length < 4) {
    rnd = '0' + rnd;
  }
  var suffix = offset ? ('_' + offset) : '';
  return 'bk_' + ts + '_' + rnd + suffix;
}

function jsonResponse_(data) {
  return ContentService
    .createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}
