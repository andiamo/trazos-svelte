# Documentación técnica: Lienzo extendido y minimapa (`lienzo-infinito`)

Este documento describe la arquitectura e implementación de la funcionalidad de **lienzo virtual extendido** y **navegación por minimapa** en **`trazos-svelte`** (rama `lienzo-infinito`), abarcando tanto la configuración y sincronización en el servidor como el sistema de coordenadas, renderizado y UI en el cliente.

---

## 1. Resumen del modelo

* **Espacio compartido vs. ventana local:** cada sala posee un **lienzo virtual compartido** de tamaño configurable (`virtualCanvas: { width, height }`, por defecto `3600 × 2400 px`, rango válido `320 .. 16000 px`). Cada cliente visualiza la porción que corresponde a las dimensiones reales de su dispositivo (`window.innerWidth × window.innerHeight`) y se desplaza de forma independiente mediante su propio `panX` / `panY`.
* **Coordenadas en red:** todos los eventos de trazo (`PRESS`, `DRAGGED`, `RELEASED`) se registran y transmiten en **coordenadas del lienzo virtual**, garantizando que los trazos dibujados desde dispositivos con resoluciones distintas coincidan exactamente en el espacio compartido.
* **Configuración previa y en vivo desde `/admin`:** el administrador puede definir un tamaño global por defecto para salas nuevas, preconfigurar dimensiones por código de sala antes de que entren usuarios, y ajustar el lienzo de una sala en vivo con propagación inmediata por Socket.IO.
* **Minimapa en barra de herramientas:** los usuarios abren el minimapa desde un botón dedicado en la barra flotante de dibujo (`FloatingOption`), con vista previa en tiempo real de trazos locales y remotos, rectángulo del área visible, arrastre suave y botón de centrado.

---

## 2. Mapa de archivos nuevos y modificados

| Archivo | Rol |
| :--- | :--- |
| [`server/canvas-config.js`](../server/canvas-config.js) | Validación y normalización de dimensiones del lienzo (`320..16000`), valor por defecto (`3600×2400`) y normalización de nombres de sala. |
| [`server/canvas-config.test.js`](../server/canvas-config.test.js) | Pruebas unitarias (`node --test`) para validación de dimensiones y nombres de sala. |
| [`server/index.js`](../server/index.js) | Gestión de configuración global/por sala, persistencia en MongoDB (`board_settings`), eventos Socket.IO de administración y difusión de `features.virtualCanvas` a los clientes. |
| [`src/routes/admin/+page.svelte`](../src/routes/admin/+page.svelte) | Interfaz `/admin` para configurar el tamaño global por defecto, preconfigurar salas por código y editar el lienzo de tableros en vivo. |
| [`src/lib/andiamo2/parameters.js`](../src/lib/andiamo2/parameters.js) | Constantes por defecto (`DEFAULT_VIRTUAL_CANVAS_WIDTH = 3600`, `DEFAULT_VIRTUAL_CANVAS_HEIGHT = 2400`, límites min/max). |
| [`src/lib/andiamo2/pan.js`](../src/lib/andiamo2/pan.js) | Funciones puras de límites (`getPanBounds`), acotado (`clampPan`), centrado (`centerPan`) y transformación pantalla → lienzo (`screenToCanvas`). |
| [`src/lib/andiamo2/trazos.js`](../src/lib/andiamo2/trazos.js) | Cacheo de `this.atoques` en `Trazo.dibujate()` para previsualización animada en el minimapa. |
| [`src/lib/andiamo2/pinceles/PincelYellowTail.js`](../src/lib/andiamo2/pinceles/PincelYellowTail.js) | Uso de `p5._virtualWidth` / `p5._virtualHeight` para envolver el gesto cinético sobre el lienzo extendido. |
| [`src/lib/andiamo2/andiamo2.test.js`](../src/lib/andiamo2/andiamo2.test.js) | Pruebas unitarias de `pan.js` (pantallas menores y mayores al lienzo) y de `PincelYellowTail` con dimensiones virtuales. |
| [`src/lib/stores/socketStore.js`](../src/lib/stores/socketStore.js) | Store `boardFeatures` actualizado al recibir `boardSessionInfo` y `boardFeaturesUpdated`. |
| [`src/lib/stores/boardStore.js`](../src/lib/stores/boardStore.js) | Stores `virtualCanvas` y `viewport`, y acciones `setPan` / `centerPan` en `boardActions`. |
| [`src/lib/components/canvas/TrazosCanvas.svelte`](../src/lib/components/canvas/TrazosCanvas.svelte) | Interpolación de pan (`NumeroInterpolado`), `translate(-panX, -panY)`, transformación de entrada con `screenToCanvas` y compartición de `otherGestures`. |
| [`src/lib/components/canvas/FloatingOption.svelte`](../src/lib/components/canvas/FloatingOption.svelte) | Ajuste de captura de `pointerdown` para evitar cerrar un cajón si un arrastre iniciado adentro se suelta fuera del contenedor. |
| [`src/lib/components/icons/MinimapIcon.svelte`](../src/lib/components/icons/MinimapIcon.svelte) | Ícono SVG `40×40` para la barra de herramientas. |
| [`src/lib/components/canvas/MinimapDrawer.svelte`](../src/lib/components/canvas/MinimapDrawer.svelte) | Cajón flotante con `<canvas>` interactivo, vista previa de las 4 capas (locales y remotas), rectángulo de vista, botón `Centro` y lectura de coordenadas. |
| [`src/lib/components/canvas/DrawingOptions.svelte`](../src/lib/components/canvas/DrawingOptions.svelte) | Incorporación del botón de minimapa en la barra flotante y ajuste responsivo en móvil para 8 botones. |

---

## 3. Arquitectura del servidor (`server/`)

### 3.1 Configuración y límites (`server/canvas-config.js`)

* `DEFAULT_VIRTUAL_CANVAS`: `{ width: 3600, height: 2400 }`.
* Rango permitido: `MIN_VIRTUAL_CANVAS_SIZE = 320` hasta `MAX_VIRTUAL_CANVAS_SIZE = 16000` (enteros).
* Variables de entorno opcionales al arranque en [`server/index.js`](../server/index.js):
  * `DEFAULT_CANVAS_WIDTH`
  * `DEFAULT_CANVAS_HEIGHT`

### 3.2 Estado en memoria y persistencia en MongoDB (`board_settings`)

En [`server/index.js`](../server/index.js):

* `globalCanvasConfig`: tamaño por defecto para cualquier sala nueva sin configuración específica.
* `preconfiguredBoards` (`Map<string, { width, height }>`): mapa de configuraciones por código de sala, independiente del ciclo de vida de conexiones activas (`boards`). Si todos los usuarios salen de una sala y se elimina su entrada transitoria en `boards`, su tamaño preconfigurado se conserva en `preconfiguredBoards`.
* Cuando `TRAZOS_MEMORY_ENABLED` está habilitado y MongoDB está conectado:
  * Al iniciar (`initDB()` → `loadBoardSettings()`), se lee la colección `board_settings`:
    * Documento `{ _id: 'global', type: 'global', virtualCanvas }` → restaura `globalCanvasConfig`.
    * Documentos `{ _id: 'room:<boardId>', type: 'room', boardId, virtualCanvas }` → pueblan `preconfiguredBoards`.
  * Cada actualización desde `/admin` realiza `upsert` o `deleteOne` en `board_settings`.

### 3.3 Flujo de eventos Socket.IO

#### Hacia los clientes de sala (`handleBoardConnection`)

* **`boardSessionInfo`** (emitido al conectar): incluye `features: { autoEraseOldTrazos, virtualCanvas: { width, height } }`, resuelto en `ensureBoard()` mediante `preconfiguredBoards.get(boardId) || globalCanvasConfig`.
* **`boardFeaturesUpdated`** (emitido a `io.to(board.id)`): notifica en vivo `{ roomId, features }` cuando el administrador modifica las dimensiones de la sala activa o preconfigura una sala que ya tiene usuarios conectados.

#### Desde y hacia `/admin` (`handleAdminConnection`)

* **`admin:state`**: además de `totals` y `boards` (cada tablero incluye `features.virtualCanvas`), envía `globalCanvas` y `preconfiguredBoards`.
* **`admin:update-global-canvas`**: actualiza `globalCanvasConfig` y persiste `_id: 'global'`.
* **`admin:set-room-canvas`**: valida el código de sala (`normalizeRoomName`) y dimensiones; guarda en `preconfiguredBoards` y MongoDB, y si la sala está activa en `boards`, actualiza `board.features.virtualCanvas` y emite `boardFeaturesUpdated` a la sala.
* **`admin:delete-room-canvas`**: elimina la configuración personalizada de `preconfiguredBoards` y de `board_settings`.
* **`admin:update-board-features`**: admite `autoEraseOldTrazos` y/o `virtualCanvas`; si se actualiza `virtualCanvas`, lo guarda también para ese `boardId` y emite `boardFeaturesUpdated` a los clientes conectados.

---

## 4. Arquitectura del cliente (`src/`)

### 4.1 Sistema de coordenadas y acotado (`src/lib/andiamo2/pan.js`)

El lienzo virtual ocupa el rectángulo `[0 .. virtualWidth] × [0 .. virtualHeight]` y cada navegador expone una ventana de tamaño `viewWidth × viewHeight`:

* **Si el lienzo virtual es mayor o igual que la ventana (`virtual >= view`):**
  * `panX ∈ [0, virtualWidth - viewWidth]`
  * `panY ∈ [0, virtualHeight - viewHeight]`
* **Si la pantalla del usuario es más grande que el lienzo virtual (`virtual < view`):**
  * `getPanBounds()` fija `min = max = (virtual - view) * 0.5` (negativo), centrando automáticamente el lienzo virtual dentro de la pantalla del dispositivo sin desalinear las coordenadas compartidas.
* **Centrado inicial (`centerPan`):** ubica la vista inicial de cada usuario en `((virtualWidth - viewWidth) * 0.5, (virtualHeight - viewHeight) * 0.5)`.
* **Conversión de entrada (`screenToCanvas`):**
  ```js
  x = Math.round(sx + panX)
  y = Math.round(sy + panY)
  ```

### 4.2 Ciclo de renderizado y red (`TrazosCanvas.svelte`)

1. **Inicialización y sincronización:**
   * En `p5.setup()`, inicializa `panXInterp` y `panYInterp` (`NumeroInterpolado`) centrados sobre `$boardFeatures?.virtualCanvas` (o `3600×2400` por defecto hasta recibir `boardSessionInfo`).
   * Si `boardSessionInfo` llega después de `setup()`, `applyVirtualCanvasDimensions(..., true)` centra el pan una sola vez (`hasInitializedPan`). Cambios posteriores por `boardFeaturesUpdated` o `p5.windowResized()` conservan la posición del usuario re-acotada a los nuevos límites (`shouldCenter = false`).
2. **Dibujo con desplazamiento (`p5.draw()`):**
   * Avanza `panXInterp.actualizar()` y `panYInterp.actualizar()`, sincronizando el store `viewport` solo cuando cambia la posición o el tamaño de ventana.
   * Aplica `p5.push(); p5.translate(-panXInterp.valor, -panYInterp.valor);`, dibuja un borde sutil `rect(0, 0, virtualWidth, virtualHeight)` para indicar los límites del lienzo compartido y renderiza todas las capas (`$otherGestures`, `$layers`, `$currentGesture`).
   * Actualiza `_p5._virtualWidth` y `_p5._virtualHeight` para que `PincelYellowTail` envuelva sus polígonos sobre el lienzo virtual completo.
3. **Captura de gestos y reproducción remota:**
   * `gestureStart`, `gestureDrag` y `gestureFinish` convierten `mouseX/mouseY` y `pmouseX/pmouseY` con `screenToCanvas(..., panXInterp.valor, panYInterp.valor)` antes de agregar `Toque`s y emitir `externalMouseEvent`.
   * Tanto los trazos entrantes en tiempo real como el historial `previousLines` ya llegan en coordenadas del lienzo virtual, por lo que no requieren transformación adicional al recibirse.

### 4.3 Stores y comunicación entre canvas y barra (`boardStore.js` y `socketStore.js`)

* `socketStore.js` expone `boardFeatures`, actualizado en `boardSessionInfo` y `boardFeaturesUpdated` (y reiniciado en `initSocket()`).
* `boardStore.js` expone:
  * `virtualCanvas`: `{ width, height }`.
  * `viewport`: `{ viewWidth, viewHeight, panX, panY, targetPanX, targetPanY }`.
  * `otherGestures`: compartido entre `TrazosCanvas.svelte` y `MinimapDrawer.svelte` para previsualizar trazos remotos junto con `$layers` y `$currentGesture`.
  * `boardActions`: registra `setPan(x, y)` y `centerPan()`.

### 4.4 UI del minimapa y barra de herramientas

* **Botón en la barra ([`DrawingOptions.svelte`](../src/lib/components/canvas/DrawingOptions.svelte)):** agrega una octava opción con [`FloatingOption`](../src/lib/components/canvas/FloatingOption.svelte) y [`MinimapIcon`](../src/lib/components/icons/MinimapIcon.svelte). En pantallas `<= 540px`, `.floating-opt` ajusta su tamaño/margen (`box-sizing: border-box; width: 38px; margin: 3px; padding: 3px;`) para que los 8 botones entren sin desbordar horizontalmente.
* **Cajón flotante ([`MinimapDrawer.svelte`](../src/lib/components/canvas/MinimapDrawer.svelte)):**
  * Escala proporcionalmente el lienzo virtual dentro de un área máxima de `240 × 160 px`.
  * Renderiza en `<canvas>` mediante `requestAnimationFrame`: grilla de referencia basada en `viewWidth × viewHeight`, vista previa en vivo de los trazos activos (`trazo.atoques || trazo.toques`) de las 4 capas respetando cortes `toque.primero` y submuestreo por distancia (`>= 1.2 px`), y el rectángulo verde del viewport actual.
  * Soporta mouse y pantalla táctil (`pointerdown`/`pointermove`/`pointerup` con `setPointerCapture`): arrastrar desde dentro del rectángulo conserva el desplazamiento relativo del agarre; tocar fuera centra la vista en el punto tocado.
  * Incluye botón **`Centro` / `Center`** (`$boardActions.centerPan?.()`) y lectura numérica `(panX, panY)` + dimensiones del lienzo.
  * En escritorio (`@media (min-width: 768px)`), el cajón se posiciona con `top: 0; transform: none;` respecto al botón superior del minimapa para quedar completamente debajo de la barra superior (`TopAppBar`).
* **Cierre seguro en [`FloatingOption.svelte`](../src/lib/components/canvas/FloatingOption.svelte):** registra `pointerdown` en fase de captura para evitar que soltar un arrastre fuera del minimapa (o de los deslizadores) dispare el cierre por clic externo.

---

## 5. Verificación realizada

1. **Pruebas unitarias (`npm test`):** `19/19` en verde, incluyendo pruebas para `server/canvas-config.js`, `src/lib/andiamo2/pan.js` y `PincelYellowTail` con `_virtualWidth` / `_virtualHeight`.
2. **ESLint:** `0` errores en todos los archivos nuevos y modificados.
3. **Build de producción (`npm run build`):** compilación exitosa con `@sveltejs/adapter-node`.
