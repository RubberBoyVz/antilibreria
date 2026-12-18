import { ENV } from './env.js';

/**
 * Configuración global de Anti Librería Misterios.
 *
 * `API_URL` se inyecta desde `js/env.js`:
 * - En local: usando `.env` + `node scripts/dev.mjs`.
 * - En producción: usando el Secret `API_URL` en GitHub Actions al desplegar en GitHub Pages.
 * - Mientras esté vacía, la aplicación opera automáticamente en Modo Demo local.
 */
export const CONFIG = {
  SITE_NAME: 'Anti Librería Misterios',
  SITE_TAGLINE: 'Puesto de libros · Donación, intercambio y venta',
  MAPS_URL: 'https://maps.app.goo.gl/AkJQHt1JLsGq4L8UA',
  INSTAGRAM_URL: 'https://www.instagram.com/poesiaenvozalta_/',
  INSTAGRAM_HANDLE: '@poesiaenvozalta_',

  API_URL: (ENV?.API_URL || '').trim(),

  // Solo aplica cuando API_URL está vacía (Modo Demo local)
  DEMO_PIN: '1234',

  // Caché local del catálogo público (5 minutos)
  CACHE_TTL_MS: 5 * 60 * 1000,
  CACHE_KEY: 'alm_catalog_cache_v1',
  PIN_STORAGE_KEY: 'alm_admin_pin_v1',
  DEMO_STORAGE_KEY: 'alm_demo_inventory_v1',

  // Timeouts de red (en milisegundos)
  LOOKUP_TIMEOUT_MS: 5500,
  API_TIMEOUT_MS: 12000,

  MODALITIES: {
    donacion: { label: 'Donación', short: 'Donación' },
    intercambio: { label: 'Intercambio', short: 'Intercambio' },
    venta: { label: 'Venta', short: 'Venta' }
  },

  SUGGESTED_CATEGORIES: [
    'Poesía',
    'Novela',
    'Cuento',
    'Ensayo',
    'Historia',
    'Filosofía',
    'Ciencia',
    'Teatro',
    'Infantil / Juvenil',
    'Cómic',
    'Otro'
  ]
};
