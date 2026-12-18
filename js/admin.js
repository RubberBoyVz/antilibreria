import { CONFIG } from './config.js';
import { lookupBookByIsbn } from './bookLookup.js';
import {
  apiClient,
  cleanIsbn,
  createBookCoverElement,
  filterBooks,
  findMatchingIsbnCopies,
  getModalityLabel,
  isValidIsbn,
  normalizeModality,
  sanitizeCoverUrl,
  showToast
} from './utils.js';

const state = {
  pin: '',
  books: [],
  activeTab: 'add',
  activeScanner: null,
  activeScannerMode: null,
  removeQuery: '',
  highlightedIsbn: '',
  pendingConfirmId: null,
  pendingConfirmTimer: null
};

const els = {
  adminSiteName: document.getElementById('admin-site-name'),
  demoBanner: document.getElementById('demo-banner'),
  logoutBtn: document.getElementById('logout-btn'),

  pinGate: document.getElementById('pin-gate'),
  pinForm: document.getElementById('pin-form'),
  pinInput: document.getElementById('pin-input'),
  pinError: document.getElementById('pin-error'),
  pinSubmitBtn: document.getElementById('pin-submit-btn'),

  workspace: document.getElementById('admin-workspace'),
  tabButtons: document.querySelectorAll('.tab-btn'),
  panels: {
    add: document.getElementById('panel-add'),
    remove: document.getElementById('panel-remove'),
    qr: document.getElementById('panel-qr')
  },

  startAddScanBtn: document.getElementById('start-add-scan-btn'),
  stopAddScanBtn: document.getElementById('stop-add-scan-btn'),
  manualEntryBtn: document.getElementById('manual-entry-btn'),
  addScannerWrap: document.getElementById('add-scanner-wrap'),
  scannerError: document.getElementById('scanner-error'),
  lookupStatus: document.getElementById('lookup-status'),
  duplicateIsbnAlert: document.getElementById('duplicate-isbn-alert'),

  addBookForm: document.getElementById('add-book-form'),
  isbnInput: document.getElementById('book-isbn'),
  lookupIsbnBtn: document.getElementById('lookup-isbn-btn'),
  coverPreviewRow: document.getElementById('cover-preview-row'),
  coverPreviewSlot: document.getElementById('cover-preview-slot'),
  coverInput: document.getElementById('book-cover'),
  titleInput: document.getElementById('book-title'),
  authorInput: document.getElementById('book-author'),
  categoryInput: document.getElementById('book-category'),
  categoryDatalist: document.getElementById('category-datalist'),
  quantityInput: document.getElementById('book-quantity'),
  notesInput: document.getElementById('book-notes'),
  saveBookBtn: document.getElementById('save-book-btn'),
  clearFormBtn: document.getElementById('clear-form-btn'),

  startRemoveScanBtn: document.getElementById('start-remove-scan-btn'),
  stopRemoveScanBtn: document.getElementById('stop-remove-scan-btn'),
  removeScannerWrap: document.getElementById('remove-scanner-wrap'),
  adminRefreshBtn: document.getElementById('admin-refresh-btn'),
  removeSearchInput: document.getElementById('remove-search-input'),
  clearRemoveSearchBtn: document.getElementById('clear-remove-search-btn'),
  removeMatchBanner: document.getElementById('remove-match-banner'),
  removeCount: document.getElementById('remove-count'),
  removeBookList: document.getElementById('remove-book-list'),

  qrUrlInput: document.getElementById('qr-url-input'),
  qrPosterTitle: document.getElementById('qr-poster-title'),
  qrBox: document.getElementById('qr-box'),
  qrUrlCaption: document.getElementById('qr-url-caption'),
  qrIgCaption: document.getElementById('qr-ig-caption'),
  printQrBtn: document.getElementById('print-qr-btn'),
  copyQrUrlBtn: document.getElementById('copy-qr-url-btn')
};

/* ==================== Inicialización y Autenticación ==================== */

function hydrateAdminStatic() {
  if (els.adminSiteName) els.adminSiteName.textContent = CONFIG.SITE_NAME;
  if (els.qrPosterTitle) els.qrPosterTitle.textContent = CONFIG.SITE_NAME;
  if (els.qrIgCaption) els.qrIgCaption.textContent = CONFIG.INSTAGRAM_HANDLE;
  document.title = `Panel Encargado · ${CONFIG.SITE_NAME}`;

  if (apiClient.isDemoMode() && els.demoBanner) {
    els.demoBanner.classList.remove('hidden');
  }

  // Poblar sugerencias de categorías
  els.categoryDatalist.textContent = '';
  for (const cat of CONFIG.SUGGESTED_CATEGORIES) {
    const opt = document.createElement('option');
    opt.value = cat;
    els.categoryDatalist.appendChild(opt);
  }

  // URL pública por defecto para el cartel QR
  const defaultCatalogUrl = new URL('./index.html', window.location.href).href;
  els.qrUrlInput.value = defaultCatalogUrl;
}

async function unlockWithPin(pin, { silent = false } = {}) {
  els.pinError.classList.add('hidden');
  els.pinSubmitBtn.disabled = true;
  els.pinSubmitBtn.textContent = 'Verificando...';

  try {
    await apiClient.verifyPin(pin);
    state.pin = String(pin).trim();
    try {
      localStorage.setItem(CONFIG.PIN_STORAGE_KEY, state.pin);
    } catch {
      // Ignorar si almacenamiento está bloqueado
    }

    els.pinGate.classList.add('hidden');
    els.workspace.classList.remove('hidden');
    els.logoutBtn.classList.remove('hidden');

    await loadInventory({ forceRefresh: true });
    renderQrCode();
  } catch (err) {
    if (!silent) {
      els.pinError.textContent = err.message || 'PIN incorrecto.';
      els.pinError.classList.remove('hidden');
    } else {
      try {
        localStorage.removeItem(CONFIG.PIN_STORAGE_KEY);
      } catch {
        // Ignorar
      }
    }
  } finally {
    els.pinSubmitBtn.disabled = false;
    els.pinSubmitBtn.textContent = 'Desbloquear panel';
  }
}

function logout() {
  stopActiveScanner();
  state.pin = '';
  try {
    localStorage.removeItem(CONFIG.PIN_STORAGE_KEY);
  } catch {
    // Ignorar
  }
  els.pinInput.value = '';
  els.workspace.classList.add('hidden');
  els.logoutBtn.classList.add('hidden');
  els.pinGate.classList.remove('hidden');
  els.pinInput.focus();
}

async function loadInventory({ forceRefresh = false } = {}) {
  els.adminRefreshBtn.disabled = true;
  try {
    const result = await apiClient.fetchBooks({ forceRefresh });
    state.books = result.books;
    renderRemoveList();
    updateDuplicateIsbnNotice(els.isbnInput.value);
  } catch (err) {
    showToast(err.message || 'No se pudo cargar el inventario.', 'error');
  } finally {
    els.adminRefreshBtn.disabled = false;
  }
}

/* ==================== Navegación por Pestañas ==================== */

function switchTab(tabName) {
  stopActiveScanner();
  state.activeTab = tabName;

  for (const btn of els.tabButtons) {
    const isActive = btn.dataset.tab === tabName;
    btn.classList.toggle('tab-btn--active', isActive);
    btn.setAttribute('aria-selected', String(isActive));
  }

  for (const [key, panel] of Object.entries(els.panels)) {
    panel.classList.toggle('hidden', key !== tabName);
  }

  if (tabName === 'remove') {
    renderRemoveList();
  } else if (tabName === 'qr') {
    renderQrCode();
  }
}

/* ==================== Escáner de Cámara (html5-qrcode) ==================== */

async function stopActiveScanner() {
  if (state.activeScanner) {
    try {
      await state.activeScanner.stop();
    } catch {
      // Ya detenido
    }
    try {
      state.activeScanner.clear();
    } catch {
      // Ignorar
    }
    state.activeScanner = null;
    state.activeScannerMode = null;
  }
  els.addScannerWrap.classList.add('hidden');
  els.removeScannerWrap.classList.add('hidden');
}

async function startScanner(mode) {
  els.scannerError.classList.add('hidden');

  if (state.activeScannerMode === mode) {
    await stopActiveScanner();
    return;
  }

  await stopActiveScanner();

  if (typeof window.Html5Qrcode === 'undefined') {
    showScannerError('No se cargó la librería del escáner. Verifica tu conexión o usa Captura Manual.');
    return;
  }

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    showScannerError('La cámara requiere abrir este sitio en HTTPS (o localhost). Usa el campo ISBN manual mientras tanto.');
    return;
  }

  const readerElementId = mode === 'add' ? 'add-scanner-reader' : 'remove-scanner-reader';
  const wrapEl = mode === 'add' ? els.addScannerWrap : els.removeScannerWrap;
  wrapEl.classList.remove('hidden');

  const formats = window.Html5QrcodeSupportedFormats
    ? [window.Html5QrcodeSupportedFormats.EAN_13]
    : undefined;

  const scanner = new window.Html5Qrcode(readerElementId, formats ? { formatsToSupport: formats } : undefined);
  state.activeScanner = scanner;
  state.activeScannerMode = mode;

  let handled = false;

  try {
    await scanner.start(
      { facingMode: 'environment' },
      {
        fps: 10,
        qrbox: { width: 260, height: 110 },
        aspectRatio: 1.6
      },
      async (decodedText) => {
        if (handled) return;
        const cleaned = cleanIsbn(decodedText);
        if (!isValidIsbn(cleaned)) {
          return;
        }
        handled = true;

        if (navigator.vibrate) {
          navigator.vibrate(100);
        }

        await stopActiveScanner();

        if (mode === 'add') {
          els.isbnInput.value = cleaned;
          updateDuplicateIsbnNotice(cleaned);
          await runIsbnLookup(cleaned);
        } else {
          handleRemoveScannedIsbn(cleaned);
        }
      },
      () => {
        // Ignorar frames sin código detectado
      }
    );
  } catch (err) {
    await stopActiveScanner();
    showScannerError(
      'No se pudo iniciar la cámara trasera. Revisa los permisos del navegador o escribe el ISBN manualmente.'
    );
    console.warn('Scanner error:', err);
  }
}

function showScannerError(message) {
  if (state.activeTab === 'add') {
    els.scannerError.textContent = message;
    els.scannerError.classList.remove('hidden');
  } else {
    showToast(message, 'error');
  }
}

/* ==================== Alta de Ejemplares & Autocompletado ==================== */

function updateCoverPreview() {
  const safeUrl = sanitizeCoverUrl(els.coverInput.value);
  els.coverPreviewSlot.textContent = '';

  if (safeUrl || els.titleInput.value.trim()) {
    els.coverPreviewRow.classList.remove('hidden');
    els.coverPreviewSlot.appendChild(
      createBookCoverElement({
        title: els.titleInput.value.trim() || 'Libro',
        author: els.authorInput.value.trim(),
        cover_url: safeUrl
      })
    );
  } else {
    els.coverPreviewRow.classList.add('hidden');
  }
}

function updateDuplicateIsbnNotice(rawIsbn) {
  const matches = findMatchingIsbnCopies(state.books, rawIsbn);
  if (matches.length === 0) {
    els.duplicateIsbnAlert.classList.add('hidden');
    els.duplicateIsbnAlert.textContent = '';
    return;
  }

  const label = matches.length === 1 ? '1 copia disponible' : `${matches.length} copias disponibles`;
  els.duplicateIsbnAlert.textContent =
    `Aviso: ya hay ${label} de este ISBN en el inventario ("${matches[0].title}"). ` +
    'Si estás registrando otro ejemplar físico, puedes guardarlo y diferenciarlo en Observaciones.';
  els.duplicateIsbnAlert.classList.remove('hidden');
}

function setLookupStatus(message, variant = 'info') {
  if (!message) {
    els.lookupStatus.classList.add('hidden');
    els.lookupStatus.textContent = '';
    return;
  }
  els.lookupStatus.className = `inline-alert inline-alert--${variant}`;
  els.lookupStatus.textContent = message;
  els.lookupStatus.classList.remove('hidden');
}

async function runIsbnLookup(rawIsbn) {
  const cleaned = cleanIsbn(rawIsbn);
  els.isbnInput.value = cleaned;
  updateDuplicateIsbnNotice(cleaned);

  if (!cleaned) {
    setLookupStatus('Escribe o escanea un ISBN para buscar metadatos.', 'info');
    return;
  }

  els.lookupIsbnBtn.disabled = true;
  setLookupStatus(`Buscando metadatos para ISBN ${cleaned}...`, 'info');

  try {
    const result = await lookupBookByIsbn(cleaned);
    if (result.found && result.book) {
      els.titleInput.value = result.book.title || '';
      els.authorInput.value = result.book.author || '';
      if (result.book.category) {
        els.categoryInput.value = result.book.category;
      }
      els.coverInput.value = result.book.cover_url || '';
      updateCoverPreview();
      setLookupStatus(`Datos completados desde ${result.source}. Revisa y guarda.`, 'success');
    } else {
      setLookupStatus(result.reason || 'Sin resultados. Completa los datos manualmente.', 'warning');
      els.titleInput.focus();
    }
  } finally {
    els.lookupIsbnBtn.disabled = false;
  }
}

function resetAddForm({ focusTitle = false } = {}) {
  els.addBookForm.reset();
  els.quantityInput.value = '1';
  els.coverPreviewRow.classList.add('hidden');
  els.coverPreviewSlot.textContent = '';
  els.duplicateIsbnAlert.classList.add('hidden');
  els.scannerError.classList.add('hidden');
  setLookupStatus('');

  if (focusTitle) {
    els.titleInput.focus();
  }
}

async function handleAddSubmit(e) {
  e.preventDefault();

  const title = els.titleInput.value.trim();
  const author = els.authorInput.value.trim();

  if (!title || !author) {
    showToast('Título y autor son obligatorios.', 'error');
    if (!title) els.titleInput.focus();
    else els.authorInput.focus();
    return;
  }

  const selectedModality =
    els.addBookForm.querySelector('input[name="modality"]:checked')?.value || 'intercambio';
  const quantity = Math.min(Math.max(parseInt(els.quantityInput.value, 10) || 1, 1), 10);

  const bookData = {
    isbn: cleanIsbn(els.isbnInput.value),
    title,
    author,
    category: els.categoryInput.value.trim() || 'General',
    cover_url: sanitizeCoverUrl(els.coverInput.value),
    modality: normalizeModality(selectedModality),
    notes: els.notesInput.value.trim()
  };

  els.saveBookBtn.disabled = true;
  els.saveBookBtn.textContent = 'Guardando...';

  try {
    const response = await apiClient.addBook(state.pin, bookData, quantity);
    const createdList = Array.isArray(response.books) && response.books.length > 0
      ? response.books
      : response.book
        ? [response.book]
        : [];

    if (createdList.length > 0) {
      state.books = [...createdList, ...state.books];
    } else {
      await loadInventory({ forceRefresh: true });
    }

    const msg = quantity > 1
      ? `${quantity} copias de "${title}" agregadas`
      : `"${title}" agregado al inventario`;
    showToast(msg, 'success');
    resetAddForm();
    renderRemoveList();
  } catch (err) {
    showToast(err.message || 'Error al guardar el ejemplar.', 'error');
  } finally {
    els.saveBookBtn.disabled = false;
    els.saveBookBtn.textContent = 'Guardar en inventario';
  }
}

/* ==================== Baja Rápida (Entregar) ==================== */

function handleRemoveScannedIsbn(isbn) {
  state.highlightedIsbn = isbn;
  state.removeQuery = isbn;
  els.removeSearchInput.value = isbn;
  els.clearRemoveSearchBtn.classList.remove('hidden');

  const matches = findMatchingIsbnCopies(state.books, isbn);
  if (matches.length === 0) {
    els.removeMatchBanner.textContent = `No se encontró ningún ejemplar disponible con ISBN ${isbn}.`;
    els.removeMatchBanner.className = 'inline-alert inline-alert--warning';
    els.removeMatchBanner.classList.remove('hidden');
  } else if (matches.length === 1) {
    els.removeMatchBanner.textContent = `Ejemplar encontrado: "${matches[0].title}". Pulsa "Marcar como entregado" para darlo de baja.`;
    els.removeMatchBanner.className = 'inline-alert inline-alert--success';
    els.removeMatchBanner.classList.remove('hidden');
  } else {
    els.removeMatchBanner.textContent = `Hay ${matches.length} copias disponibles con ISBN ${isbn}. Elige la copia física que entregas guiándote por modalidad u observaciones.`;
    els.removeMatchBanner.className = 'inline-alert inline-alert--warning';
    els.removeMatchBanner.classList.remove('hidden');
  }

  renderRemoveList();
}

function clearPendingConfirm() {
  if (state.pendingConfirmTimer) {
    clearTimeout(state.pendingConfirmTimer);
    state.pendingConfirmTimer = null;
  }
  state.pendingConfirmId = null;
}

async function handleRemoveButtonClick(book, buttonEl) {
  // Confirmación ligera en dos toques sobre el mismo botón para evitar bajas accidentales
  if (state.pendingConfirmId !== book.id) {
    clearPendingConfirm();
    state.pendingConfirmId = book.id;
    renderRemoveList();
    state.pendingConfirmTimer = setTimeout(() => {
      state.pendingConfirmId = null;
      renderRemoveList();
    }, 4500);
    return;
  }

  clearPendingConfirm();
  buttonEl.disabled = true;
  buttonEl.textContent = 'Procesando...';

  try {
    await apiClient.removeBook(state.pin, book.id);
    state.books = state.books.filter((b) => b.id !== book.id);
    showToast(`"${book.title}" marcado como entregado`, 'success');
    renderRemoveList();
    updateDuplicateIsbnNotice(els.isbnInput.value);
  } catch (err) {
    showToast(err.message || 'No se pudo dar de baja el ejemplar.', 'error');
    buttonEl.disabled = false;
    renderRemoveList();
  }
}

function renderRemoveList() {
  const filtered = filterBooks(state.books, { query: state.removeQuery });
  const total = state.books.length;

  els.removeCount.textContent = state.removeQuery.trim()
    ? `Mostrando ${filtered.length} de ${total} ejemplares disponibles`
    : `${total} ejemplares disponibles`;

  els.removeBookList.textContent = '';

  if (filtered.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'state-panel';
    empty.textContent = total === 0
      ? 'No hay ejemplares disponibles en inventario.'
      : 'No hay ejemplares que coincidan con tu búsqueda.';
    els.removeBookList.appendChild(empty);
    return;
  }

  const fragment = document.createDocumentFragment();

  for (const book of filtered) {
    const row = document.createElement('article');
    row.className = 'admin-book-item';
    if (state.highlightedIsbn && cleanIsbn(book.isbn) === state.highlightedIsbn) {
      row.classList.add('admin-book-item--highlight');
    }

    const meta = document.createElement('div');
    meta.className = 'admin-book-meta';

    const title = document.createElement('strong');
    title.textContent = book.title;

    const author = document.createElement('span');
    author.className = 'admin-book-sub';
    author.textContent = book.author;

    const badges = document.createElement('div');
    badges.className = 'book-badges';

    const modKey = normalizeModality(book.modality);
    const modBadge = document.createElement('span');
    modBadge.className = `badge badge--${modKey}`;
    modBadge.textContent = getModalityLabel(modKey);
    badges.appendChild(modBadge);

    if (book.category) {
      const catBadge = document.createElement('span');
      catBadge.className = 'badge badge--category';
      catBadge.textContent = book.category;
      badges.appendChild(catBadge);
    }

    const details = document.createElement('span');
    details.className = 'admin-book-sub';
    const metaParts = [];
    if (book.isbn) metaParts.push(`ISBN: ${book.isbn}`);
    if (book.created_at) metaParts.push(`Alta: ${book.created_at}`);
    details.textContent = metaParts.join(' · ');

    meta.append(title, author, badges);
    if (metaParts.length > 0) meta.appendChild(details);

    if (book.notes) {
      const notes = document.createElement('p');
      notes.className = 'book-notes';
      notes.textContent = book.notes;
      meta.appendChild(notes);
    }

    const isConfirming = state.pendingConfirmId === book.id;
    const actionBtn = document.createElement('button');
    actionBtn.type = 'button';
    actionBtn.className = isConfirming ? 'btn btn--accent btn--sm' : 'btn btn--danger btn--sm';
    actionBtn.textContent = isConfirming ? 'Confirmar entrega' : 'Marcar como entregado';
    actionBtn.addEventListener('click', () => handleRemoveButtonClick(book, actionBtn));

    row.append(meta, actionBtn);
    fragment.appendChild(row);
  }

  els.removeBookList.appendChild(fragment);
}

/* ==================== Cartel QR Imprimible ==================== */

function renderQrCode() {
  const url = els.qrUrlInput.value.trim() || new URL('./index.html', window.location.href).href;
  els.qrUrlCaption.textContent = url;
  els.qrBox.textContent = '';

  if (typeof window.qrcode === 'function') {
    try {
      const qr = window.qrcode(0, 'M');
      qr.addData(url);
      qr.make();
      // createSvgTag devuelve un SVG puro seguro generado localmente
      const parser = new DOMParser();
      const svgDoc = parser.parseFromString(qr.createSvgTag(6, 2), 'image/svg+xml');
      const svgEl = svgDoc.documentElement;
      svgEl.setAttribute('aria-hidden', 'true');
      els.qrBox.appendChild(svgEl);
      return;
    } catch {
      // Fallback abajo
    }
  }

  const fallback = document.createElement('p');
  fallback.style.margin = '12px';
  fallback.style.fontSize = '0.88rem';
  fallback.style.color = 'var(--ink-muted)';
  fallback.textContent = 'Conéctate a internet para generar la imagen QR, o copia el enlace inferior.';
  els.qrBox.appendChild(fallback);
}

/* ==================== Eventos ==================== */

function bindEvents() {
  els.pinForm.addEventListener('submit', (e) => {
    e.preventDefault();
    unlockWithPin(els.pinInput.value);
  });

  els.logoutBtn.addEventListener('click', logout);

  for (const btn of els.tabButtons) {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  }

  els.startAddScanBtn.addEventListener('click', () => startScanner('add'));
  els.stopAddScanBtn.addEventListener('click', stopActiveScanner);
  els.manualEntryBtn.addEventListener('click', async () => {
    await stopActiveScanner();
    resetAddForm({ focusTitle: true });
    setLookupStatus('Modo captura manual: ingresa título, autor y los detalles que tengas.', 'info');
  });

  els.lookupIsbnBtn.addEventListener('click', () => runIsbnLookup(els.isbnInput.value));
  els.isbnInput.addEventListener('input', () => updateDuplicateIsbnNotice(els.isbnInput.value));
  els.isbnInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      runIsbnLookup(els.isbnInput.value);
    }
  });

  els.coverInput.addEventListener('input', updateCoverPreview);
  els.addBookForm.addEventListener('submit', handleAddSubmit);
  els.clearFormBtn.addEventListener('click', () => resetAddForm());

  els.startRemoveScanBtn.addEventListener('click', () => startScanner('remove'));
  els.stopRemoveScanBtn.addEventListener('click', stopActiveScanner);
  els.adminRefreshBtn.addEventListener('click', async () => {
    await loadInventory({ forceRefresh: true });
    showToast('Inventario actualizado', 'success');
  });

  els.removeSearchInput.addEventListener('input', (e) => {
    state.removeQuery = e.target.value;
    state.highlightedIsbn = '';
    els.removeMatchBanner.classList.add('hidden');
    els.clearRemoveSearchBtn.classList.toggle('hidden', state.removeQuery.length === 0);
    renderRemoveList();
  });

  els.clearRemoveSearchBtn.addEventListener('click', () => {
    state.removeQuery = '';
    state.highlightedIsbn = '';
    els.removeSearchInput.value = '';
    els.clearRemoveSearchBtn.classList.add('hidden');
    els.removeMatchBanner.classList.add('hidden');
    renderRemoveList();
    els.removeSearchInput.focus();
  });

  els.qrUrlInput.addEventListener('input', renderQrCode);
  els.printQrBtn.addEventListener('click', () => window.print());
  els.copyQrUrlBtn.addEventListener('click', async () => {
    const url = els.qrUrlInput.value.trim();
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      showToast('Enlace copiado al portapapeles', 'success');
    } catch {
      showToast('Copia manualmente el enlace mostrado arriba.', 'info');
    }
  });

  window.addEventListener('beforeunload', () => {
    stopActiveScanner();
  });
}

hydrateAdminStatic();
bindEvents();

// Auto-desbloqueo si hay PIN guardado en localStorage
try {
  const savedPin = localStorage.getItem(CONFIG.PIN_STORAGE_KEY);
  if (savedPin) {
    unlockWithPin(savedPin, { silent: true });
  }
} catch {
  // Ignorar
}
