#!/usr/bin/env node
/**
 * Servidor estático local sin dependencias para Anti Librería Misterios.
 * Lee `.env` (ignorado por Git) e inyecta `/js/env.js` dinámicamente en memoria,
 * sin modificar archivos rastreados del repositorio.
 *
 * Uso:
 *   node scripts/dev.mjs
 *   PORT=3000 node scripts/dev.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const ENV_FILE = path.join(ROOT_DIR, '.env');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8'
};

/**
 * Parsea un archivo `.env` sencillo (KEY=VALUE, comentarios #, comillas opcionales).
 */
export function parseEnvContent(content) {
  const result = {};
  if (!content || typeof content !== 'string') {
    return result;
  }

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }

    const cleaned = line.startsWith('export ') ? line.slice(7).trim() : line;
    const eqIndex = cleaned.indexOf('=');
    if (eqIndex <= 0) {
      continue;
    }

    const key = cleaned.slice(0, eqIndex).trim();
    let value = cleaned.slice(eqIndex + 1).trim();

    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    }

    if (key) {
      result[key] = value;
    }
  }

  return result;
}

export function loadLocalEnv(envPath = ENV_FILE) {
  try {
    if (!fs.existsSync(envPath)) {
      return {};
    }
    const content = fs.readFileSync(envPath, 'utf8');
    return parseEnvContent(content);
  } catch {
    return {};
  }
}

export function createDevServer({ rootDir = ROOT_DIR, envPath = ENV_FILE } = {}) {
  return http.createServer((req, res) => {
    const requestUrl = new URL(req.url || '/', 'http://localhost');
    let pathname = decodeURIComponent(requestUrl.pathname);

    if (pathname === '/') {
      pathname = '/index.html';
    }

    // Inyección en memoria de /js/env.js usando .env local
    if (pathname === '/js/env.js') {
      const envVars = loadLocalEnv(envPath);
      const apiUrl = (envVars.API_URL || '').trim();
      const body = `export const ENV = ${JSON.stringify({ API_URL: apiUrl }, null, 2)};\n`;
      res.writeHead(200, {
        'Content-Type': 'application/javascript; charset=utf-8',
        'Cache-Control': 'no-store'
      });
      res.end(body);
      return;
    }

    // Bloquear acceso HTTP directo a archivos ocultos (.env, .git, etc.)
    const segments = pathname.split('/').filter(Boolean);
    if (segments.some((seg) => seg.startsWith('.'))) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }

    const resolvedPath = path.resolve(rootDir, '.' + pathname);
    if (!resolvedPath.startsWith(rootDir + path.sep)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    fs.stat(resolvedPath, (err, stats) => {
      if (err || !stats.isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
      }

      const ext = path.extname(resolvedPath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      res.writeHead(200, {
        'Content-Type': contentType,
        'Cache-Control': 'no-store'
      });
      fs.createReadStream(resolvedPath).pipe(res);
    });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT) || 8080;
  const host = process.env.HOST || '127.0.0.1';
  const server = createDevServer();

  server.listen(port, host, () => {
    const envVars = loadLocalEnv();
    const hasApiUrl = Boolean((envVars.API_URL || '').trim());
    console.log(`Anti Librería Misterios en http://${host}:${port}`);
    console.log(
      hasApiUrl
        ? 'Modo conectado: API_URL cargada en memoria desde .env'
        : 'Modo demostración local: .env sin API_URL (PIN demo: 1234)'
    );
  });
}
