# Trazos.club (`trazos-svelte`)

Plataforma web de **dibujo colectivo animado en tiempo real** desarrollada con **SvelteKit**, **p5.js** (`p5-svelte`), **Socket.IO**, **Express** y **MongoDB**.

Trazos.club traslada a la web la mecánica de dibujo en vivo de **Andiamo**: múltiples personas pueden conectarse a una misma sala desde distintos lugares para dibujar simultáneamente con trazos animados que se repiten en bucle (*loop*), organizados en capas, con presencia de usuarios en línea y exportación de animaciones en GIF.

---

## Arquitectura general del proyecto

* **Frontend (`src/`):**
  * **SvelteKit (`@sveltejs/adapter-node`)** con rutas para inicio (`/`), selector de salas (`/board`), lienzo colaborativo (`/board/[room]`), información del proyecto (`/info`), servicios (`/services`), socios (`/socios`), contacto (`/contact`) y panel de administración (`/admin`).
  * **Motor de dibujo (`src/lib/andiamo/`):** implementación en JavaScript/p5.js del motor original de Andiamo (`StrokeGesture`, `Ribbon`, `BSpline`, `parameters.js`).
  * **Componentes del lienzo (`src/lib/components/canvas/`):** [`TrazosCanvas.svelte`](./src/lib/components/canvas/TrazosCanvas.svelte) (bucle p5.js y sincronización de trazos locales/remotos), [`DrawingOptions.svelte`](./src/lib/components/canvas/DrawingOptions.svelte) (barra flotante de capas, borrado, bucle, velocidad, grosor y color) y [`FloatingOption.svelte`](./src/lib/components/canvas/FloatingOption.svelte).
  * **Estado y red (`src/lib/stores/`):** `boardStore.js` (capas y parámetros), `socketStore.js` (conexión Socket.IO y presencia) y `gifStore.js` / `src/lib/utils/gif.js` (captura del lienzo a GIF).
* **Servidor (`server/`):**
  * [`server/index.js`](./server/index.js): servidor **Express + Socket.IO** que sirve la aplicación compilada de SvelteKit (`./build/handler.js`), retransmite eventos de dibujo en vivo (`externalMouseEvent`, `deleteEvent`), gestiona salas públicas/privadas (`/api/boards/active`), procesa GIFs (`/files`, `/api/gifs/giphy`), persiste trazos temporales en MongoDB para reproducir el historial a quienes entran tarde (`previousLines`) y expone el panel `/admin`.

> Para la arquitectura del **Brush Studio**, generador de prompts IA, sandbox seguro y moderación en `/admin`, consultá [`docs/BRUSH_STUDIO_Y_IA.md`](./docs/BRUSH_STUDIO_Y_IA.md).

---

## Guía paso a paso para probar Trazos localmente

### Requisitos previos

* **Node.js 18+ / 20+** y **npm** (verificado con Node `v20.12.0` y npm `10.5.0`).
* **MongoDB** *(opcional)*: solo es necesario si querés probar la memoria persistente de las salas (`previousLines`) y el panel `/admin`. Podés probar el dibujo colaborativo en vivo **sin instalar MongoDB** usando el modo `start:memory-off`.

### Paso 1: Instalar dependencias

Desde la carpeta `trazos-svelte`:

```bash
cd trazos-svelte
npm install
```

> Al finalizar `npm install`, el script `prepare` compila automáticamente los temas de Svelte Material UI (`static/smui.css` y `static/smui-dark.css`).

### Paso 2: Configurar variables de entorno (opcional para pruebas básicas)

Podés copiar el archivo de ejemplo si querés personalizar puertos, MongoDB o GIPHY:

```bash
cp .env.example .env
```

Si no creás `.env`, el servidor funciona igualmente con sus valores por defecto en el puerto **`3000`**.

### Paso 3: Compilar la aplicación

> **Importante sobre `npm run dev` vs `npm run build` + `npm start`:**
> El comando `npm run dev` (`vite dev`) solo levanta el servidor de desarrollo frontend y usa un *stub* mínimo de Socket.IO en [`vite.config.js`](./vite.config.js) que **no** sincroniza trazos ni salas.
> Para probar el lienzo colaborativo real, las salas, el envío de eventos y la exportación de GIFs, compilá el proyecto y ejecutá el servidor Node de [`server/index.js`](./server/index.js):

```bash
npm run build
```

### Paso 4: Iniciar el servidor local

Elegí una de las dos modalidades según tengas o no MongoDB corriendo:

#### Opción A — Sin MongoDB (la más rápida para probar dibujo, salas y pinceles locales)

```bash
npm run start:memory-off
```

* Funciona todo el dibujo en vivo, los 9 pinceles base, el Estudio de Pinceles locales (`localStorage`), creación de salas, presencia en línea, sincronización entre pestañas y descarga de GIFs.
* Deshabilita el historial persistente de salas (`previousLines`), el envío de pinceles a la comunidad (`POST /api/brushes/submit`) y el panel `/admin`.

#### Opción B — Con MongoDB (prueba completa: historial de salas, pinceles de la comunidad y `/admin`)

1. **Instalá e iniciá MongoDB localmente en `127.0.0.1:27017`:**
   * **En macOS con Homebrew:**
     ```bash
     brew tap mongodb/brew
     brew install mongodb-community
     brew services start mongodb-community
     ```
     *(Para detenerlo más adelante: `brew services stop mongodb-community`.)*
   * **O usando Docker (sin instalar MongoDB en el sistema):**
     ```bash
     docker run -d --name trazos-mongo -p 27017:27017 mongo:7
     ```
     *(Para detenerlo/iniciarlo luego: `docker stop trazos-mongo` / `docker start trazos-mongo`.)*
2. **Creá un usuario administrador una sola vez** para ingresar a `/admin`:
   ```bash
   npm run admin:user -- admin tu_clave_segura
   ```
3. **Iniciá el servidor con MongoDB habilitado:**
   ```bash
   npm run start:memory-on
   # o simplemente: npm start
   ```
4. **Probar el flujo completo de pinceles de la comunidad:**
   * En una sala (`/board/<sala>`), abrí el selector de pinceles y hacé clic en **`+ Crear / Probar pincel (IA)`**.
   * Generá o pegá un pincel, probalo en la vista previa y presioná **`Enviar a la comunidad`**.
   * Abrí **`http://localhost:3000/admin`**, iniciá sesión con el usuario creado en el paso 2, revisá el pincel pendiente en **"Pinceles de la comunidad"** (con vista previa en vivo y código) y hacé clic en **`Aprobar y publicar`**. El pincel aparecerá automáticamente en las salas abiertas.

### Paso 5: Probar en el navegador

1. Abrí **`http://localhost:3000`** en tu navegador.
2. Hacé clic en **"Comenzar a dibujar"** o **"Ver salas"** (`/board`) para crear una sala nueva (por ejemplo `/board/abc123`).
3. **Probar dibujo colaborativo:** copiá la URL de la sala y abrila en **otra pestaña o ventana de incógnito**. Al dibujar en una pestaña deberías ver los trazos animados aparecer en tiempo real en la otra, junto al contador de usuarios conectados (`en línea`).
4. **Probar herramientas del lienzo:** probá cambiar de capa (`Capa 1–4`), activar/desactivar el bucle (*loop*), variar velocidad/tamaño/color, borrar capa y generar un GIF desde el ícono de GIF en la barra superior.
5. **Depuración opcional de sockets:** si querés ver los eventos Socket.IO en la consola del navegador, agregá `?debugTrazosSocket=1` a la URL de la sala (o activá `DEBUG_TRAZOS_SOCKET=true` en el servidor).

---

## Scripts útiles (`package.json`)

| Comando | Descripción |
| :--- | :--- |
| `npm install` | Instala dependencias y compila temas SMUI (`prepare`). |
| `npm run build` | Compila la app SvelteKit en `./build` para que la sirva `server/index.js`. |
| `npm run start:memory-off` | Inicia el servidor completo en `http://localhost:3000` sin requerir MongoDB. |
| `npm run start:memory-on` | Inicia el servidor completo con memoria de trazos en MongoDB activada. |
| `npm start` | Ejecuta `node ./server` usando la configuración de `.env` (memoria activada por defecto). |
| `npm run dev` | Solo desarrollo visual de UI/CSS con Vite (sin backend Socket.IO de salas). |
| `npm run admin:user -- <usuario> <clave>` | Crea o actualiza un usuario administrador en MongoDB para `/admin`. |
| `npm test` | Ejecuta las pruebas unitarias con `node --test`. |
| `npm run lint` | Ejecuta ESLint sobre el proyecto. |

---

## Variables de entorno

Podés definirlas en `.env` (tomando `.env.example` como plantilla):

* **Servidor y memoria de salas (MongoDB):**
  * `PORT` (por defecto `3000`)
  * `TRAZOS_MEMORY_ENABLED` (`true`/`false`, por defecto `true`)
  * `MONGO_URL` (por defecto `mongodb://127.0.0.1:27017`)
  * `MONGO_DB_NAME` (por defecto `mongo_trazos`)
  * `MONGO_LINES_COLLECTION` (por defecto `lines`)
  * `TRAZOS_MEMORY_TTL_SECONDS` (por defecto `10800`, 3 horas)
  * `TRAZOS_MEMORY_REPLAY_LIMIT` (por defecto `0` = sin límite)
  * `ADMIN_SESSION_TTL_SECONDS` (por defecto `86400`, 24 horas)
  * `DEBUG_TRAZOS_SOCKET` (`true`/`false`, logs de eventos de socket en servidor)
* **Exportación de GIFs / GIPHY:**
  * `GIPHY_API_KEY` (requerida solo si se sube a GIPHY; descargar GIF local funciona sin esta clave)
  * `GIPHY_USERNAME` (por defecto `trazosclub`)
  * `GIPHY_TAGS` (por defecto `trazos,trazosclub,processing,collaborative,drawing,draw`)
  * `GIF_TEMP_DIR` (por defecto `static/user-img`)
  * `GIF_MAX_BYTES` (por defecto `12582912`, 12 MB)
  * `GIF_TEMP_TTL_SECONDS` (por defecto `1800`, 30 minutos)
  * `GIF_CLEANUP_INTERVAL_SECONDS` (por defecto `300`, 5 minutos)
* **Formulario de contacto y analítica (opcionales):**
  * `BREVO_API_KEY`, `CONTACT_TO_EMAIL`, `CONTACT_FROM_EMAIL`, `CONTACT_SENDER_NAME`
  * `PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`
  * `PUBLIC_GA_MEASUREMENT_ID`

