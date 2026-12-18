import { CONFIG } from './config.js';
import {
  apiClient,
  createBookCoverElement,
  extractCategories,
  filterBooks,
  getModalityLabel,
  groupIdenticalCopies,
  normalizeModality,
  showToast
} from './utils.js';

const state = {
  allBooks: [],
  query: '',
  modality: 'all',
  category: 'all',
  loading: false
};

const els = {
  siteTitle: document.getElementById('site-title'),
  siteTagline: document.getElementById('site-tagline'),
  mapsLink: document.getElementById('maps-link'),
  instagramLink: document.getElementById('instagram-link'),
  instagramHandle: document.getElementById('instagram-handle'),
  demoBanner: document.getElementById('demo-banner'),
  searchInput: document.getElementById('search-input'),
  clearSearchBtn: document.getElementById('clear-search-btn'),
  refreshBtn: document.getElementById('refresh-btn'),
  modalityChips: document.getElementById('modality-chips'),
  categorySelect: document.getElementById('category-select'),
  resultsSummary: document.getElementById('results-summary'),
  loadingState: document.getElementById('loading-state'),
  errorState: document.getElementById('error-state'),
  errorMessage: document.getElementById('error-message'),
  retryBtn: document.getElementById('retry-btn'),
  emptyState: document.getElementById('empty-state'),
  emptyTitle: document.getElementById('empty-title'),
  emptyMessage: document.getElementById('empty-message'),
  resetFiltersBtn: document.getElementById('reset-filters-btn'),
  bookGrid: document.getElementById('book-grid')
};

function hydrateBranding() {
  if (els.siteTitle) els.siteTitle.textContent = CONFIG.SITE_NAME;
  if (els.siteTagline) els.siteTagline.textContent = CONFIG.SITE_TAGLINE;
  if (els.mapsLink) els.mapsLink.href = CONFIG.MAPS_URL;
  if (els.instagramLink) els.instagramLink.href = CONFIG.INSTAGRAM_URL;
  if (els.instagramHandle) els.instagramHandle.textContent = CONFIG.INSTAGRAM_HANDLE;
  document.title = `${CONFIG.SITE_NAME} · Catálogo`;

  if (apiClient.isDemoMode() && els.demoBanner) {
    els.demoBanner.classList.remove('hidden');
  }
}

function populateCategories(books) {
  const categories = extractCategories(books);
  const previous = state.category;

  els.categorySelect.textContent = '';
  const allOption = document.createElement('option');
  allOption.value = 'all';
  allOption.textContent = 'Todas las categorías';
  els.categorySelect.appendChild(allOption);

  for (const cat of categories) {
    const option = document.createElement('option');
    option.value = cat;
    option.textContent = cat;
    els.categorySelect.appendChild(option);
  }

  if (categories.includes(previous)) {
    els.categorySelect.value = previous;
  } else {
    state.category = 'all';
    els.categorySelect.value = 'all';
  }
}

function createBookCard(item) {
  const card = document.createElement('article');
  card.className = 'book-card';

  const cover = createBookCoverElement(item);

  const info = document.createElement('div');
  info.className = 'book-info';

  const title = document.createElement('h2');
  title.className = 'book-title';
  title.textContent = item.title;

  const author = document.createElement('p');
  author.className = 'book-author';
  author.textContent = item.author;

  const badges = document.createElement('div');
  badges.className = 'book-badges';

  const modKey = normalizeModality(item.modality);
  const modBadge = document.createElement('span');
  modBadge.className = `badge badge--${modKey}`;
  modBadge.textContent = getModalityLabel(modKey);
  badges.appendChild(modBadge);

  if (item.category) {
    const catBadge = document.createElement('span');
    catBadge.className = 'badge badge--category';
    catBadge.textContent = item.category;
    badges.appendChild(catBadge);
  }

  if (item.copiesCount > 1) {
    const copiesBadge = document.createElement('span');
    copiesBadge.className = 'badge badge--copies';
    copiesBadge.textContent = `${item.copiesCount} disponibles`;
    badges.appendChild(copiesBadge);
  }

  info.append(title, author, badges);

  if (item.notes) {
    const notes = document.createElement('p');
    notes.className = 'book-notes';
    notes.textContent = item.notes;
    info.appendChild(notes);
  }

  card.append(cover, info);
  return card;
}

function renderCatalog() {
  const totalCopies = state.allBooks.length;
  const filteredCopies = filterBooks(state.allBooks, {
    query: state.query,
    modality: state.modality,
    category: state.category
  });
  const groupedItems = groupIdenticalCopies(filteredCopies);

  els.loadingState.classList.add('hidden');
  els.errorState.classList.add('hidden');

  const hasFilters = Boolean(state.query.trim()) || state.modality !== 'all' || state.category !== 'all';

  if (totalCopies === 0) {
    els.resultsSummary.textContent = '0 ejemplares disponibles';
    els.bookGrid.classList.add('hidden');
    els.emptyTitle.textContent = 'Catálogo temporalmente vacío';
    els.emptyMessage.textContent = 'Pronto agregaremos nuevos libros al puesto. ¡Vuelve en un momento!';
    els.resetFiltersBtn.classList.add('hidden');
    els.emptyState.classList.remove('hidden');
    return;
  }

  if (filteredCopies.length === 0) {
    els.resultsSummary.textContent = `0 de ${totalCopies} ejemplares`;
    els.bookGrid.classList.add('hidden');
    els.emptyTitle.textContent = 'Sin coincidencias';
    els.emptyMessage.textContent = 'No encontramos libros con esa búsqueda o filtro.';
    els.resetFiltersBtn.classList.remove('hidden');
    els.emptyState.classList.remove('hidden');
    return;
  }

  els.emptyState.classList.add('hidden');
  els.bookGrid.classList.remove('hidden');

  const copyLabel = (n) => (n === 1 ? 'ejemplar' : 'ejemplares');
  els.resultsSummary.textContent = hasFilters
    ? `Mostrando ${filteredCopies.length} de ${totalCopies} ${copyLabel(totalCopies)}`
    : `${totalCopies} ${copyLabel(totalCopies)} disponibles`;

  const fragment = document.createDocumentFragment();
  for (const item of groupedItems) {
    fragment.appendChild(createBookCard(item));
  }

  els.bookGrid.textContent = '';
  els.bookGrid.appendChild(fragment);
}

async function loadBooks({ forceRefresh = false } = {}) {
  if (state.loading) return;
  state.loading = true;
  els.refreshBtn.disabled = true;

  if (state.allBooks.length === 0) {
    els.loadingState.classList.remove('hidden');
    els.bookGrid.classList.add('hidden');
    els.emptyState.classList.add('hidden');
    els.errorState.classList.add('hidden');
  }

  try {
    const result = await apiClient.fetchBooks({ forceRefresh });
    state.allBooks = result.books;
    populateCategories(state.allBooks);
    renderCatalog();

    if (forceRefresh) {
      showToast('Catálogo actualizado', 'success');
    }
  } catch (err) {
    if (state.allBooks.length > 0) {
      showToast(err.message || 'No se pudo actualizar. Mostrando copia en memoria.', 'error');
    } else {
      els.loadingState.classList.add('hidden');
      els.bookGrid.classList.add('hidden');
      els.emptyState.classList.add('hidden');
      els.errorMessage.textContent = err.message || 'Revisa tu señal móvil e inténtalo de nuevo.';
      els.errorState.classList.remove('hidden');
      els.resultsSummary.textContent = 'Sin conexión';
    }
  } finally {
    state.loading = false;
    els.refreshBtn.disabled = false;
  }
}

function resetFilters() {
  state.query = '';
  state.modality = 'all';
  state.category = 'all';
  els.searchInput.value = '';
  els.clearSearchBtn.classList.add('hidden');
  els.categorySelect.value = 'all';

  for (const chip of els.modalityChips.querySelectorAll('.chip')) {
    chip.classList.toggle('chip--active', chip.dataset.modality === 'all');
  }

  renderCatalog();
  els.searchInput.focus();
}

function bindEvents() {
  els.searchInput.addEventListener('input', (e) => {
    state.query = e.target.value;
    els.clearSearchBtn.classList.toggle('hidden', state.query.length === 0);
    renderCatalog();
  });

  els.clearSearchBtn.addEventListener('click', () => {
    state.query = '';
    els.searchInput.value = '';
    els.clearSearchBtn.classList.add('hidden');
    renderCatalog();
    els.searchInput.focus();
  });

  els.modalityChips.addEventListener('click', (e) => {
    const btn = e.target.closest('.chip');
    if (!btn) return;
    state.modality = btn.dataset.modality || 'all';
    for (const chip of els.modalityChips.querySelectorAll('.chip')) {
      chip.classList.toggle('chip--active', chip === btn);
    }
    renderCatalog();
  });

  els.categorySelect.addEventListener('change', (e) => {
    state.category = e.target.value || 'all';
    renderCatalog();
  });

  els.refreshBtn.addEventListener('click', () => loadBooks({ forceRefresh: true }));
  els.retryBtn.addEventListener('click', () => loadBooks({ forceRefresh: true }));
  els.resetFiltersBtn.addEventListener('click', resetFilters);
}

hydrateBranding();
bindEvents();
loadBooks();
