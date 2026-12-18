/**
 * Variables de entorno de despliegue.
 *
 * En el repositorio se mantiene vacío para operar en Modo Demo de forma segura.
 * - En local: `node scripts/dev.mjs` inyecta `/js/env.js` en memoria desde `.env`.
 * - En producción: `.github/workflows/deploy.yml` inyecta el Secret `API_URL` al publicar en GitHub Pages.
 */
export const ENV = {
  API_URL: ''
};
