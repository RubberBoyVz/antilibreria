# Anti Librería Misterios

Catálogo web e inventario móvil de costo cero para **Anti Librería Misterios**, un puesto callejero de libros en movimiento (donación, intercambio y venta).

- **Ubicación**: [Ver en Google Maps](https://maps.app.goo.gl/AkJQHt1JLsGq4L8UA)
- **Instagram**: [@poesiaenvozalta_](https://www.instagram.com/poesiaenvozalta_/)

---

## ¿Qué es este proyecto?

Este repositorio alberga una aplicación web estática y ultraligera diseñada para que un puesto callejero de ~100 libros pueda mantener su inventario actualizado desde un celular sin servidores de pago ni bases de datos que se pausen por inactividad:

- **Para lectores (`index.html`)**: acceso rápido mediante código QR impreso en el puesto. Descarga el inventario en una sola petición (~15–25 KB), lo guarda en caché por 5 minutos y permite buscar al instante en memoria sin importar acentos ni mayúsculas (por título, autor, categoría u observaciones). Agrupa copias idénticas bajo una etiqueta `N disponibles` y muestra por separado copias con distinta modalidad o notas.
- **Para encargados (`admin.html`)**: panel móvil protegido por PIN con escáner de códigos de barras **ISBN-13** usando la cámara trasera (`html5-qrcode`), autocompletado automático de título, autor, género y portada (Google Books con respaldo en Open Library), captura manual rápida para ediciones antiguas, aviso de copias ya existentes, campo de **Observaciones**, baja rápida por ejemplar físico y generador de **cartel QR imprimible**.

---

## Arquitectura (Costo $0 y Cero Mantenimiento)

```mermaid
flowchart LR
    Publico["Visitante (index.html)"] -->|"GET catálogo JSON"| GAS["Google Apps Script"]
    Admin["Encargado (admin.html)"] -->|"Escáner ISBN"| Meta["Google Books / Open Library"]
    Admin -->|"POST protegido por PIN"| GAS
    GAS <-->|"Lectura / Escritura"| Sheet["Google Sheets (pestaña: libros)"]
```

| Capa | Tecnología | Propósito |
| :--- | :--- | :--- |
| Frontend estático | HTML5 + CSS ligero + JS Vanilla (ESM) | Carga instantánea en señal móvil limitada, sin paso de build ni `node_modules`. |
| Escáner móvil | `html5-qrcode` | Lectura de códigos EAN-13 / ISBN desde el navegador móvil vía HTTPS. |
| Metadatos ISBN | Google Books API + Open Library API | Autocompletado gratuito de metadatos y portadas desde el cliente. |
| Base de datos | Google Sheets (10 columnas `A:J`) | Gratuita, permanente y editable manualmente desde el celular si hace falta. |
| API serverless | Google Apps Script (`apps-script/Code.gs`) | Endpoints `doGet` (lectura pública) y `doPost` (escritura protegida por `ADMIN_PIN`). |
| Hosting y despliegue | GitHub Pages + GitHub Actions | Alojamiento HTTPS gratuito con inyección de `API_URL` mediante secreto de despliegue. |

> **Nota sobre seguridad**: En una aplicación estática, el navegador del visitante siempre consulta el endpoint público (`doGet`) para leer los libros disponibles. La protección real del inventario reside en el backend (`Code.gs`), donde `ADMIN_PIN` se almacena exclusivamente en `PropertiesService` de Google Apps Script y valida todas las operaciones de escritura (`verify`, `add`, `remove`). Además, el workflow de GitHub Actions evita incluir la URL del script en el código fuente del repositorio.

---

## Estructura del Repositorio

```text
.
├── index.html                  # Catálogo público con buscador instantáneo
├── admin.html                  # Panel privado (PIN, escáner ISBN, alta/baja, cartel QR)
├── manifest.json               # Manifiesto PWA instalable en móvil
├── assets/icon.svg             # Ícono vectorial
├── css/styles.css              # Estilos mobile-first de alto contraste + modo impresión
├── js/
│   ├── config.js               # Identidad, enlaces y configuración global
│   ├── env.js                  # Placeholder vacío en repo (inyectado en local/deploy)
│   ├── utils.js                # Normalización, validación ISBN, agrupación y cliente API
│   ├── catalog.js              # Lógica del catálogo público y caché en sessionStorage
│   ├── bookLookup.js           # Consulta de metadatos ISBN (Google Books + Open Library)
│   └── admin.js                # PIN, escáner de cámara, alta/baja y generador QR
├── apps-script/Code.gs         # Backend para Google Sheets (doGet, doPost, setupSheet)
├── scripts/dev.mjs             # Servidor local sin dependencias con carga de .env
├── tests/unit.test.mjs         # Suite de pruebas unitarias (node:test)
└── .github/workflows/deploy.yml # Despliegue automático a GitHub Pages
```

---

## Desarrollo Local y Pruebas

No requiere instalar dependencias (`npm install` no es necesario). Solo se necesita **Node.js 18+** (o Python 3 para modo demo).

### 1. Probar al instante en Modo Demo
Sin configurar Google Sheets, el sitio funciona con un inventario de ejemplo guardado en `localStorage` (PIN de prueba: `1234`):

```bash
node scripts/dev.mjs
# o con Python:
python3 -m http.server 8080
```

- Catálogo público: `http://127.0.0.1:8080/index.html`
- Panel del encargado: `http://127.0.0.1:8080/admin.html`

### 2. Probar conectado a una hoja de Google Sheets (`.env` local)
Copia la plantilla `.env.example` como `.env` (ignorado por Git) y coloca la URL de tu Web App de Google Apps Script:

```bash
cp .env.example .env
# Edita .env con tu API_URL y levanta el servidor local:
node scripts/dev.mjs
```

`scripts/dev.mjs` lee `.env` e inyecta `/js/env.js` únicamente en memoria sin modificar archivos rastreados por Git.

### 3. Ejecutar pruebas automatizadas

```bash
node --test tests/unit.test.mjs
```

---

## ¿Cómo adaptar y desplegar este proyecto para otra librería?

Cualquier proyecto comunitario o librería independiente puede reutilizar esta arquitectura haciendo *fork* del repositorio:

1. **Personalizar marca**: editar nombre, enlaces y categorías en [`js/config.js`](./js/config.js) y [`manifest.json`](./manifest.json).
2. **Crear la base de datos en Google Sheets**:
   - Crear una hoja en Google Sheets y abrir **Extensiones → Apps Script**.
   - Pegar [`apps-script/Code.gs`](./apps-script/Code.gs), guardar y ejecutar una vez la función `setupSheet()` (crea la pestaña `libros` con columnas `A:J`: `id`, `isbn`, `title`, `author`, `category`, `cover_url`, `modality`, `status`, `created_at`, `notes`).
3. **Configurar el PIN de administrador**:
   - En Apps Script ir a **Configuración del proyecto → Propiedades de la secuencia de comandos** y agregar la propiedad `ADMIN_PIN` con el PIN numérico elegido.
4. **Publicar el backend de Apps Script**:
   - Ir a **Implementar → Nueva implementación → Aplicación web** (*Ejecutar como: Yo*, *Quién tiene acceso: Cualquier persona*) y copiar la URL terminada en `/exec`.
5. **Desplegar en GitHub Pages con GitHub Actions**:
   - En el repositorio de GitHub ir a **Settings → Secrets and variables → Actions** y crear el secreto **`API_URL`** con la URL copiada en el paso anterior.
   - Ir a **Settings → Pages → Build and deployment → Source** y seleccionar **GitHub Actions**.
   - Al hacer *push* a `main` (o ejecutar el workflow manualmente desde la pestaña **Actions**), el sitio quedará publicado con HTTPS automático y listo para imprimir el cartel QR desde `admin.html`.
