# Documentación técnica: Migración de Trazos.club al motor Andiamo 2 (Hito 1)

Este documento describe la arquitectura técnica y los cambios implementados en **`trazos-svelte`** (rama `andiamo2`) para incorporar el motor extensible de pinceles y secuencias sincronizadas de **Andiamo 2**, manteniendo las **4 capas colaborativas**, la compatibilidad con el servidor Express/Socket.IO existente, la exportación a GIF y el diseño de controles flotantes.

---

## 1. Resumen de objetivos del Hito 1

1. **Desacoplar la línea temporal del pincel:** reemplazar el acoplamiento Andiamo 1 (`StrokeGesture` + `Ribbon` único) por el modelo `Trazo` + `Toque` + `Pincel`.
2. **Incorporar los 9 pinceles de Andiamo 2 en p5.js / Canvas 2D:** `Andiamo`, `Línea`, `Cinta`, `Chispa`, `Círculo`, `YellowTail`, `Cuadros`, `Abanico` y `Rects`.
3. **Soportar los nuevos modos de trazo en vivo y en red:** **Repetir** (bucle), **1 vez** (auto-borrado), **Fijo** y **Unir** (`Tab`, secuencias de múltiples pinceladas con pausas reales compartidas entre usuarios).
4. **Preservar la UI existente y la exportación GIF:** extender [`DrawingOptions.svelte`](../src/lib/components/canvas/DrawingOptions.svelte) con la estética circular de [`FloatingOption.svelte`](../src/lib/components/canvas/FloatingOption.svelte) sin alterar [`GifDialog.svelte`](../src/lib/components/dialogs/GifDialog.svelte) ni el contrato de [`server/index.js`](../server/index.js).

---

## 2. Mapa de archivos nuevos y modificados

### Nuevos módulos del motor (`src/lib/andiamo2/`)

| Archivo | Rol |
| :--- | :--- |
| [`parameters.js`](../src/lib/andiamo2/parameters.js) | Constantes del motor (`LAYER_COUNT = 4`, límites de trazos/toques, rangos de escala y borrado, parámetros de spline y paleta `STROKE_COLORS`). |
| [`interpolacion.js`](../src/lib/andiamo2/interpolacion.js) | Clase `NumeroInterpolado`: filtro resorte-amortiguador para suavizado de opacidades y transiciones. |
| [`trazos.js`](../src/lib/andiamo2/trazos.js) | Clases `Toque` y `Trazo`, `crearToque()`, `generateGestureId()`, reproducción por búsqueda binaria, modos y fundido de borrado. |
| [`capas.js`](../src/lib/andiamo2/capas.js) | Clase `CapaDibujo` para gestión de lista de trazos y opacidad animada por capa. |
| [`pinceles/Pincel.js`](../src/lib/andiamo2/pinceles/Pincel.js) | Clase base `Pincel` y helper `distintos(ptoque, toque)`. |
| [`pinceles/PincelAndiamo.js`](../src/lib/andiamo2/pinceles/PincelAndiamo.js) | Port de `PincelAndiamo` usando `BSpline` y renderizado optimizado por tiras continuas en Canvas 2D. |
| [`pinceles/PincelYellowTail.js`](../src/lib/andiamo2/pinceles/PincelYellowTail.js) | Port de `PincelYellowTail` (Golan Levin) adaptado a `p5.width`/`p5.height`, `escala` y batching Canvas 2D. |
| [`pinceles/PincelBasicos.js`](../src/lib/andiamo2/pinceles/PincelBasicos.js) | Implementaciones de `PincelLinea`, `PincelCinta`, `PincelChispa`, `PincelCirculo`, `PincelCuadrados`, `PincelAbanico` y `PincelRectangulos`. |
| [`pinceles/index.js`](../src/lib/andiamo2/pinceles/index.js) | Registro `BUILTIN_BRUSHES`, `DEFAULT_BRUSH_ID`, `createBrushInstance()` y `getBrushMetadata()`. |
| [`andiamo2.test.js`](../src/lib/andiamo2/andiamo2.test.js) | Suite de pruebas unitarias (`node --test`) para motor temporal y contrato de borde de los 9 pinceles. |

### Componentes, íconos y stores modificados

| Archivo | Cambios principales |
| :--- | :--- |
| [`boardStore.js`](../src/lib/stores/boardStore.js) | Nuevo esquema de `canvasParams` (`brushId`, `singleShot`, `joiningActive`, `scale`, `eraseDuration`, etc.) y store `boardActions`. |
| [`TrazosCanvas.svelte`](../src/lib/components/canvas/TrazosCanvas.svelte) | Integración completa del bucle con `Trazo`/`Pincel`, protocolo Socket.IO extendido, `Unir` en red, filtro de clics UI y atajos de teclado. |
| [`DrawingOptions.svelte`](../src/lib/components/canvas/DrawingOptions.svelte) | Selector flotante de pinceles (grilla 3×3), selector de modo (`Repetir`, `1 vez`, `Fijo`, `Unir`), deslizador de borrado y borrado de capa vía `boardActions`. |
| [`FloatingOption.svelte`](../src/lib/components/canvas/FloatingOption.svelte) | Ajuste responsivo (`width: auto` en móvil, `70px` en escritorio) para alojar el séptimo botón sin desbordar pantallas angostas. |
| [`BrushIcon.svelte`](../src/lib/components/icons/BrushIcon.svelte) | Nuevo ícono SVG (`40×40`) en la estética verde `#00FF00` de la barra de herramientas. |

> **Nota:** los archivos originales de [`src/lib/andiamo/`](../src/lib/andiamo) se mantuvieron sin eliminar porque [`splines.js`](../src/lib/andiamo/splines.js) y [`multimap.js`](../src/lib/andiamo/multimap.js) siguen siendo reutilizados por `PincelAndiamo.js` y `TrazosCanvas.svelte`.

---

## 3. Detalles de implementación del motor (`src/lib/andiamo2/`)

### 3.1 Tiempos relativos en `Toque` y `Trazo`

A diferencia del sketch de escritorio (donde todos los trazos comparten el `millis()` de una única JVM), en Trazos.club cada cliente tiene su propio reloj de navegador y el historial `previousLines` se reproduce más tarde. Por ello:

* `Toque.t` almacena **milisegundos relativos** respecto a `Trazo.tiempoComienzo` (`t >= 0`), en lugar de un `millis()` absoluto.
* En el bucle `Trazo.dibujate(p5, opacidadCapa, nowMs)`:
  * `elapsed = Math.max(0, nowMs - this.tiempoComienzo)`
  * `duracionCiclo = Math.max(1, this.tiempoFinal + 1)`
  * `t = elapsed % duracionCiclo`
* Al recibir trazos remotos por socket, cada cliente fija `tiempoComienzo = _p5.millis()` local en el primer `PRESS` y utiliza los `data.t` relativos entrantes, logrando reproducción y pausas idénticas entre usuarios.

### 3.2 Corrección en `Trazo.buscarIndice(tiempoRel)`

Durante las pruebas unitarias se detectó un error límite en la búsqueda binaria original (`mini = idx`), donde `Math.floor((maxi - mini) / 2)` quedaba estancado cuando `mini === maxi - 1` y `tiempoRel >= toques[n - 1].t`. Se corrigió a búsqueda binaria estándar:

* `maxi = idx - 1` cuando `tiempoRel < t0`.
* `mini = idx + 1` cuando `tiempoRel >= t1`.

### 3.3 Ciclo de borrado manual y modo `1 vez`

* **Modo `1 vez` (`cerrate(true, duracionBorrado)`):** reproduce el trazo una sola vez con su duración original, ejecuta el desvanecimiento sobre el `fakeToque` final (`duracionBorrado`) y marca `removido = true` al concluir (contemplando incluso el caso límite `duracionBorrado <= 0`).
* **Borrado manual (`Trazo.remover(nowMs)`):** registra `tiempoInicioRemocion = nowMs` y desvanece el trazo inmediatamente en `Math.min(duracionBorrado, DELETE_FADE_MAX_MS)` (`<= 800 ms`), tanto si el trazo estaba en bucle como si estaba en modo `Fijo`.

### 3.4 Contrato `Pincel` y optimizaciones para navegador

Todos los pinceles implementan:

```js
class Pincel {
  nuevoPincel() {}
  pintar(p5, toques, tinta, escala) {}
}
```

* **`p5` explícito:** se pasa la instancia `p5` de `p5-svelte` a `pintar(...)` (en lugar de usar variables globales de Processing) para mantener encapsulación y facilitar futuras pruebas/sandboxes.
* **`tinta` como `p5.Color`:** `Trazo.dibujate()` construye `p5.color(r, g, b, alpha)` ya modulado por `opacidadCapa * factorOpacidad * factorBorrado * 255`.
* **`PincelAndiamo.js`:** conserva exactamente las curvas `BSpline` y ancho inverso a la velocidad de `andiamo2`, pero dibuja cada subtrazo continuo (separado por `toque.primero`) como un único polígono cerrado sobre `p5.drawingContext` (`ctx.beginPath()` → borde izquierdo → borde derecho inverso → `ctx.fill()`), evitando costuras de antialiasing y cientos de llamadas `quad()`.
* **`PincelYellowTail.js`:** agrupa todos los polígonos (`polygons[]`) y copias toroidales (`crosses[]`) en una sola llamada `ctx.fill()` cuando `p5.drawingContext` está disponible, y escala `thickness = INIT_TH * escala` usando dinámicamente `p5.width` y `p5.height` (con `p5.windowResized`).

---

## 4. Protocolo Socket.IO y secuencias unidas (`Unir`)

[`TrazosCanvas.svelte`](../src/lib/components/canvas/TrazosCanvas.svelte) mantiene compatibilidad con [`server/index.js`](../server/index.js) sin requerir cambios en el backend para este hito:

### Campos del evento `externalMouseEvent`

* **`PRESS`:** incluye `x`, `y`, `t` (relativo), `color`, `alpha`, `scale` (y `stroke_weight` por compatibilidad), `brush_id`, `layer`, `fixed`, `looping`, `single_shot`, `erase_duration`, `joining`, `gesture_id`, `id`.
* **`DRAGGED`:** incluye `x`, `y`, `t`, `color`, `scale`, `brush_id`, `layer`, `gesture_id`, `id`.
* **`RELEASED`:** incluye `joining: true | false` además de los metadatos finales.
  * Si `joining === true`, `server/index.js` limpia el trazo activo en vuelo al soltar el botón, pero el cliente receptor llama a `trazo.toquePrevioEsUltimo()` y mantiene el `Trazo` abierto (`cerrado === false`, `remoteComplete = false`) esperando el próximo `PRESS` con el mismo `gesture_id`.
  * Si `joining === false`, el trazo se cierra de inmediato (`cerrate(...)`, `remoteComplete = true`).
* **`CLOSE_JOIN`:** emitido cuando el usuario finaliza la secuencia unida (desactivando `Unir`, presionando `Tab`, tocando la píldora `join-pill`, o cambiando de capa/pincel mientras `joiningActive` está activo). Cierra el `Trazo` abierto en los clientes remotos (`cerrate(...)`).

### Compatibilidad con eventos previos

Al recibir eventos sin `brush_id`, `scale` o `erase_duration` (por ejemplo, datos antiguos), `externalMouseEvent` aplica valores seguros por defecto: `DEFAULT_BRUSH_ID` (`'andiamo'`), `data.scale ?? data.stroke_weight ?? 1`, y `DEFAULT_ERASE_DURATION_MS` (`2000`). Si un `brush_id` remoto no existe en el registro local, `createBrushInstance()` hace fallback a `'andiamo'`.

---

## 5. Cambios de interfaz y experiencia de usuario

* **Misma barra flotante (`DrawingOptions.svelte`):**
  * **Selector de pinceles (`BrushIcon`):** abre una grilla 3×3 con los 9 pinceles, su nombre localizado (`es` / `en` según `$languageStore`) y su atajo de teclado.
  * **Selector de modo (`LoopIcon` / `NoloopIcon`):** abre un panel con **Repetir (bucle)**, **1 vez (auto-borrado)**, **Fijo** y el interruptor **Unir trazos (`Tab`)**.
  * **Indicador de secuencia unida (`.join-pill`):** aparece en pantalla únicamente cuando `grouping && joiningActive` está activo, permitiendo cerrar y reproducir la secuencia con un clic o `Tab`.
  * **Deslizador de velocidad/borrado (`SpeedIcon`):** mapea el rango del deslizador a `eraseDuration` entre `200 ms` y `12000 ms` (valor inicial `2000 ms`).
  * **Protección contra trazos accidentales:** `isCanvasInteractionTarget(event)` verifica `event.target === $canvas.elt` para evitar iniciar un trazo al pulsar botones o píldoras sobre el lienzo.
* **Atajos de teclado en sala** (desactivados automáticamente cuando `$openModals > 0` o hay un campo de texto enfocado):
  * `Espacio`: alternar bucle (`Repetir` / `Fijo`).
  * `Tab`: alternar `Unir` (cierra automáticamente la secuencia abierta si se desactiva).
  * `1`–`4`: cambiar a capa 1–4.
  * `Supr` / `Backspace`: borrar la capa seleccionada.
  * `Q W E R T Y U I O`: seleccionar pincel 1–9.

---

## 6. Pruebas y verificación realizadas

1. **Pruebas unitarias (`npm test`):**
   * 14 pruebas totales en verde (9 existentes de GIF + 5 nuevas en [`andiamo2.test.js`](../src/lib/andiamo2/andiamo2.test.js)):
     * Búsqueda binaria de timestamps relativos (`buscarIndice`).
     * Auto-borrado en modo `1 vez`.
     * Borrado manual inmediato (`remover()`).
     * Convergencia de `NumeroInterpolado`.
     * Contrato de borde para los 9 pinceles (toque único, `fakeToque` duplicado, secuencia unida con `primero`, `escala = 0` y `alpha = 0`, instancias independientes vía `nuevoPincel()` y ausencia de valores `NaN`).
2. **ESLint:** `0` errores en todos los módulos de `src/lib/andiamo2/`, `boardStore.js`, `TrazosCanvas.svelte` y `BrushIcon.svelte`.
3. **Compilación de producción (`npm run build`):** exitosa con `@sveltejs/adapter-node`, probada localmente con `npm run start:memory-off`.

---

## 7. Alcance pendiente (Hito 2 — Fases 3 y 4)

Queda planificado para el siguiente hito sobre esta base:

* **Brush Studio local (`BrushStudioDialog.svelte`):** editor/pegado de código JS `Pincel` con ejecución aislada (`safeP5`), vista previa en vivo en bucle, validación automática del contrato de 5 casos y generador de prompt guiado para asistentes de IA.
* **Publicación moderada en `/admin`:** envío de pinceles personalizados a MongoDB (`status: 'pending'`), previsualización y aprobación/rechazo en [`/admin`](../src/routes/admin/+page.svelte) y carga dinámica de pinceles aprobados en las salas.
