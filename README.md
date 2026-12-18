# Anti Librería Misterios · Catálogo e Inventario

Aplicación web estática, gratuita y de cero mantenimiento para gestionar el inventario del puesto **Anti Librería Misterios** (~100 ejemplares físicos) usando **Google Sheets** como base de datos, **Google Apps Script** como API y un escáner móvil de códigos de barras **ISBN**.

- **Ubicación**: [Google Maps](https://maps.app.goo.gl/AkJQHt1JLsGq4L8UA)
- **Instagram**: [@poesiaenvozalta_](https://www.instagram.com/poesiaenvozalta_/)

---

## Características principales

- **Catálogo público ultrarrápido (`index.html`)**: descarga el inventario en una sola petición (con caché de 5 minutos en `sessionStorage`), filtra al instante en memoria sin importar acentos ni mayúsculas (título, autor, categoría y observaciones) y agrupa copias idénticas bajo una etiqueta `N disponibles` mientras mantiene separadas las copias que difieren en modalidad u observaciones.
- **Panel móvil del encargado (`admin.html`)**: protegido por PIN, escáner ISBN-13 con cámara trasera (`html5-qrcode`), autocompletado automático (Google Books + respaldo Open Library), captura manual rápida, selector de copias idénticas, aviso no bloqueante si ya existe una copia de ese ISBN, campo de **Observaciones**, baja rápida individual y **cartel QR imprimible**.
- **Modo demostración local**: mientras `API_URL` en `js/config.js` esté vacía, puedes probar todo el sitio localmente con libros de ejemplo (PIN demo: `1234`).

---

## Guía de puesta en marcha en 5 pasos

### Paso 1: Crear la hoja de cálculo en Google Sheets
1. Crea una hoja nueva en [Google Sheets](https://sheets.new) llamada **Inventario Anti Librería Misterios**.
2. Abre **Extensiones → Apps Script**.
3. Borra el código inicial y pega el contenido completo de [`apps-script/Code.gs`](./apps-script/Code.gs).
4. Guarda el proyecto, selecciona la función **`setupSheet`** en la barra superior y haz clic en **Ejecutar** (autoriza los permisos la primera vez).
   - Esto crea automáticamente la pestaña `libros` con las 10 columnas (`A:J`): `id`, `isbn`, `title`, `author`, `category`, `cover_url`, `modality`, `status`, `created_at`, `notes`.

### Paso 2: Configurar el PIN del encargado
1. Dentro del editor de Apps Script, ve a **Configuración del proyecto** (ícono de engrane a la izquierda).
2. Baja hasta **Propiedades de la secuencia de comandos** y haz clic en **Agregar propiedad**.
   - **Propiedad**: `ADMIN_PIN`
   - **Valor**: tu PIN numérico (por ejemplo `4829`).
3. Haz clic en **Guardar propiedades**.

### Paso 3: Desplegar Google Apps Script como API Web
1. En Apps Script haz clic en **Implementar → Nueva implementación**.
2. Selecciona tipo **Aplicación web**.
3. Configura:
   - **Ejecutar como**: `Yo`
   - **Quién tiene acceso**: `Cualquier persona`
4. Haz clic en **Implementar** y copia la **URL de la aplicación web** (termina en `/exec`).
   > Si más adelante modificas `Code.gs`, recuerda usar **Implementar → Gestionar implementaciones → Editar (Nueva versión)** para que los cambios se reflejen en la misma URL.

### Paso 4: Conectar el frontend
1. Abre [`js/config.js`](./js/config.js).
2. Pega la URL copiada en `API_URL`:
   ```js
   API_URL: 'https://script.google.com/macros/s/TU_ID_AQUI/exec',
   ```
3. Guarda el archivo. Con esto se desactiva automáticamente el Modo Demo y el sitio se conecta en vivo a tu Google Sheet.

### Paso 5: Publicar en GitHub Pages (HTTPS) e imprimir el QR
1. Crea un repositorio nuevo en GitHub (por ejemplo `anti-libreria-misterios`).
2. Conecta este repositorio local y sube la rama `main`:
   ```bash
   git add .
   git commit -m "MVP inicial Anti Librería Misterios"
   git remote add origin https://github.com/TU_USUARIO/anti-libreria-misterios.git
   git push -u origin main
   ```
3. En GitHub ve a **Settings → Pages**:
   - **Source**: `Deploy from a branch`
   - **Branch**: `main` y carpeta `/ (root)` → **Save**.
4. En 1–2 minutos tu catálogo estará en vivo con HTTPS automático (requisito necesario para usar la cámara en celulares).
5. Abre `https://TU_USUARIO.github.io/anti-libreria-misterios/admin.html` desde tu celular, inicia sesión con tu PIN y entra a la pestaña **Cartel QR** para imprimir el código QR del puesto.

---

## Desarrollo y pruebas locales

No requiere instalación de dependencias (`node_modules` vacío):

```bash
# Levantar servidor estático local (localhost habilita la cámara)
python3 -m http.server 8080

# Ejecutar pruebas unitarias (utilidades, lookup ISBN y backend Code.gs simulado)
node --test tests/unit.test.mjs
```
