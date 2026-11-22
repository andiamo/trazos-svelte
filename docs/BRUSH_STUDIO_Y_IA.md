# Documentación técnica: Brush Studio, Generador de Prompts IA y Moderación de Pinceles

Este documento detalla la arquitectura técnica del **Hito 2** en **`trazos-svelte`**: el sistema que permite a cualquier usuario diseñar pinceles nuevos asistido por IA, probarlos y validarlos en vivo dentro de un sandbox seguro, usarlos localmente y enviarlos para su aprobación comunitaria desde `/admin`.

---

## 1. Visión general de la arquitectura

El flujo completo conecta cuatro capas desacopladas:

```
┌─────────────────────────────┐      ┌──────────────────────────────────┐
│ BrushStudioDialog.svelte    │      │ customBrushes.js                 │
│  - Tab 1: Prompt IA (ES/EN) │─────▶│  - validateBrushCodeStatic()     │
│  - Tab 2: Código + Preview  │      │  - compileCustomBrushClass()     │
└──────────────┬──────────────┘      │  - createSafeP5() + circuitBreak │
               │                     │  - validateBrushContract() (5)   │
     ┌─────────┴─────────┐           └──────────────────┬───────────────┘
     ▼                   ▼                              │
localStorage       POST /api/brushes/submit             │
(uso local)        (MongoDB: status='pending')          │
                         │                              │
                         ▼                              ▼
                 /admin (moderación) ──▶ GET /api/brushes ──▶ brushStore.js
                 BrushPreviewCanvas      (status='approved')  + DrawingOptions
```

---

## 2. Mapa de archivos del subsistema

| Archivo | Responsabilidad |
| :--- | :--- |
| [`src/lib/andiamo2/brushPrompt.js`](../src/lib/andiamo2/brushPrompt.js) | Generador de prompts estructurados (`buildBrushPrompt`) en español e inglés según `$languageStore`. |
| [`src/lib/andiamo2/customBrushes.js`](../src/lib/andiamo2/customBrushes.js) | Validación estática, compilación aislada, proxy `createSafeP5()`, *circuit breaker* y suite contractual de 5 casos (`validateBrushContract`). |
| [`src/lib/andiamo2/pinceles/index.js`](../src/lib/andiamo2/pinceles/index.js) | Registro combinado `BUILTIN_MAP` + `CUSTOM_MAP` (`registerCustomBrushes`, `createBrushInstance`). |
| [`src/lib/stores/brushStore.js`](../src/lib/stores/brushStore.js) | Store reactivo (`allBrushes`, `communityBrushesEnabled`), persistencia en `localStorage`, carga/envío HTTP y refresco por Socket.IO. |
| [`src/lib/components/canvas/BrushPreviewCanvas.svelte`](../src/lib/components/canvas/BrushPreviewCanvas.svelte) | Mini lienzo p5.js interactivo para probar código en tiempo real o reproducir una secuencia de muestra con `Unir`. |
| [`src/lib/components/dialogs/BrushStudioDialog.svelte`](../src/lib/components/dialogs/BrushStudioDialog.svelte) | Diálogo modal SMUI de dos pestañas (*Asistente IA* y *Código y Prueba en Vivo*). |
| [`src/lib/components/canvas/DrawingOptions.svelte`](../src/lib/components/canvas/DrawingOptions.svelte) | Grilla de pinceles suscrita a `$allBrushes` (con insignia `Local` / `★`) y botón `+ Crear / Probar pincel (IA)`. |
| [`src/lib/components/canvas/TrazosCanvas.svelte`](../src/lib/components/canvas/TrazosCanvas.svelte) | Inicializa `initBrushes()` al montar y escucha el evento `brushesUpdated`. |
| [`server/index.js`](../server/index.js) | Endpoints públicos (`/api/brushes`, `/api/brushes/submit`) y de administración (`/admin/api/brushes`, `/admin/api/brushes/:id/moderate`), colección `brushes` en MongoDB. |
| [`src/routes/admin/+page.svelte`](../src/routes/admin/+page.svelte) | Sección *Pinceles de la comunidad* con filtros, validación automática, visor de código, `BrushPreviewCanvas` en vivo y acciones de moderación. |

---

## 3. Generador de Prompts IA (`brushPrompt.js`)

La función pura `buildBrushPrompt({ lang, nombre, trailMode, speedReaction, afterRelease, description })` traduce decisiones artísticas sin tecnicismos en una especificación exacta para cualquier asistente de IA externo (ChatGPT, Claude, Copilot):

1. **Idioma dinámico (`lang`):** toma `$languageStore` (`'es'` o `'en'`), generando instrucciones, encabezados y reglas en el idioma activo de la UI.
2. **Derivación automática de clase:** convierte el nombre del artista (ej. `"Tiza Suave"`) en un identificador JavaScript válido (`PincelTizaSuave`) sin acentos ni espacios.
3. **Inyección de contrato e invariantes:**
   * Exige exactamente `class <Nombre> extends Pincel` con `constructor(id, meta)`, `nuevoPincel()` y `pintar(p5, toques, tinta, escala)`.
   * Documenta la estructura de `Toque` (`{ x, y, p, t, primero, ultimo }`).
   * Enumera explícitamente las reglas anti-errores: no llamar `Math.random()` sin caché por toque en `pintar()`, respetar `tinta` y `escala`, cortar subtrazos cuando `toque.primero` es `true`, y proteger `toques.length === 1` y distancias cero (`fakeToque`).
   * Lista la API exacta permitida en el proxy `safeP5` (sin `window`, `document`, `fetch`, etc.).

---

## 4. Runtime seguro y validación contractual (`customBrushes.js`)

Ejecutar JavaScript escrito por usuarios en navegadores propios o de terceros requiere defensa en profundidad en **tres capas**:

### Capa 1: Validación estática (`validateBrushCodeStatic`)

Antes de compilar o aceptar código (tanto en el navegador como en `POST /api/brushes/submit` del servidor):

* Verifica longitud máxima (`MAX_CUSTOM_BRUSH_CODE_LENGTH = 16000` caracteres).
* Exige la declaración explícita `class <Nombre> extends Pincel`.
* Rechaza patrones peligrosos (`FORBIDDEN_PATTERNS`):
  * Objetos globales/DOM: `window`, `document`, `globalThis`, `self`, `top`, `parent`, `frames`.
  * Red/navegación/almacenamiento: `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `navigator`, `location`, `history`, `localStorage`, `sessionStorage`, `indexedDB`, `cookie`.
  * Carga dinámica o temporizadores: `eval`, `Function`, `Proxy`, `Reflect`, `import`, `require`, `process`, `setTimeout`, `setInterval`, `requestAnimationFrame`.
  * Escapes de prototipo/reflexión: `.constructor`, `['constructor']`, `__proto__`, `.prototype` *(permitiendo el método `constructor(...)` propio de la clase ES6)*.

> **Importante:** en el servidor Node ([`server/index.js`](../server/index.js)) solo se ejecuta `validateBrushCodeStatic()` (análisis sintáctico sin ejecución) para no evaluar código no confiable dentro del proceso Node.

### Capa 2: Compilación aislada, `createSafeP5()` y *Circuit Breaker*

1. **Aislamiento de ámbito (`compileCustomBrushClass`):**
   * Elimina posibles `import` / `export` accidentales.
   * Compila mediante `new Function(...)` en `"use strict"`, pasando únicamente `Pincel`, `distintos` y sombreando explícitamente con `undefined` todos los identificadores de `SHADOWED_GLOBALS` (excepto `eval`, reservado como nombre de parámetro en modo estricto y ya bloqueado estáticamente).
   * Verifica `rawProto instanceof Pincel` y fuerza los metadatos aprobados (`id`, `nombre`, `descripcion`).
2. **Proxy congelado `createSafeP5(p5)`:**
   * Cacheado por instancia `p5` en un `WeakMap`.
   * Expone únicamente propiedades de lectura (`width`, `height`, `frameCount`), constantes gráficas (`PI`, `CENTER`, `ROUND`, `CLOSE`, etc.) y métodos seguros de dibujo/matemática (`SAFE_P5_METHODS`). Se congela con `Object.freeze(safe)`.
3. **Circuit breaker (`wrapBrushPrototype`):**
   * Envuelve `nuevoPincel()` y `pintar()` en cada instancia.
   * Si un pincel personalizado lanza excepciones 3 veces durante la animación, se desactiva silenciosamente (`disabled = true`) y registra una advertencia en consola, evitando que un fallo rompa la sala para otros usuarios.

### Capa 3: Validador contractual de 5 casos (`validateBrushContract`)

Utiliza un mock completo de `p5` (`createValidatorMockP5`) para verificar 6 pasos (`compile` + 5 invariantes) antes de guardar o enviar:

1. `compile`: análisis estático y compilación válidos.
2. `nuevoPincel`: devuelve instancias independientes (`b1 !== rawProto && b1 !== b2`).
3. `singlePoint`: tolera un clic único (`toques.length === 1`).
4. `joinedAndFake`: soporta múltiples subtrazos con `toque.primero` (`Unir`) y coordenadas duplicadas al final (`fakeToque`), avanzando el reloj (`advanceMillis(16)`).
5. `zeroBounds`: no falla con `escala = 0` ni `alpha(tinta) = 0`.
6. `finiteCoords`: inspecciona todas las coordenadas pasadas a `point`, `line`, `rect`, `ellipse`, `vertex`, etc. asegurando `Number.isFinite(val)` (sin `NaN` ni `Infinity`).

---

## 5. Arquitectura de la UI del Brush Studio

### 5.1 `BrushPreviewCanvas.svelte`

Componente autónomo de vista previa (`P5` embebido) reutilizado tanto en [`BrushStudioDialog.svelte`](../src/lib/components/dialogs/BrushStudioDialog.svelte) como en [`/admin`](../src/routes/admin/+page.svelte):

* **Doble modo:**
  * Por defecto inicia reproduciendo un **bucle de muestra con `Unir`** (una onda sinusoidal seguida de una pausa real y un segundo subtrazo circular) para verificar animación, desvanecimiento y saltos entre subtrazos inmediatamente.
  * Con `interactive = true`, hacer clic y arrastrar sobre el mini lienzo reemplaza la muestra por trazos dibujados en vivo por el usuario (con botones *"Ver bucle de muestra (Unir)"* y *"Limpiar"*).
* Responde reactivamente a cambios de `code` (recompilando el prototipo al editar) y `escala`.
* Ejecuta `p5.remove()` en `onDestroy` para liberar memoria WebGL/2D al cerrar el modal o cambiar de pincel.

### 5.2 `BrushStudioDialog.svelte`

Diálogo modal basado en `@smui/dialog`:

* Sincroniza `$openModals` al abrirse/cerrarse (y en `onDestroy`) para bloquear eventos de dibujo y atajos de teclado del tablero principal mientras el usuario edita o prueba.
* **Pestaña 1 — Asistente IA (Prompt):** formulario guiado (*estela vs punta*, *reacción a velocidad*, *bucle*, *idea visual*) conectado a `buildBrushPrompt()` + botón de copia al portapapeles con confirmación por `Snackbar`.
* **Pestaña 2 — Código y Prueba en Vivo:**
  * Selector rápido de borradores locales guardados (cargar o eliminar).
  * Editor de código precargado con `DEFAULT_BRUSH_TEMPLATE` (`PincelBurbujas`).
  * Botón *"Validar (5 pruebas)"* con lista visual de resultados (`✓`/`✗`).
  * `BrushPreviewCanvas` + deslizador de escala (`0.2x–4.0x`).
  * Acción **`Usar en mi tablero`**: valida, persiste en `localStorage` (`trazos_local_brushes_v1`), actualiza `$allBrushes` y selecciona el pincel en `$canvasParams.brushId`.
  * Acción **`Enviar a la comunidad`**: habilitada únicamente cuando `$communityBrushesEnabled` es `true` (MongoDB activo); deshabilitada con aviso explicativo cuando el servidor corre en `start:memory-off`.

---

## 6. Estado, red y moderación en `/admin`

### 6.1 `brushStore.js` y sincronización en salas

* `initBrushes()` carga primero los borradores de `localStorage` (disponibles al instante incluso sin conexión/BD) y luego consulta `GET /api/brushes`.
* Los pinceles comunitarios aprobados (`source: 'community'`) y locales (`source: 'local'`) se compilan con `compileCustomBrushClass()` y se registran mediante `registerCustomBrushes()`.
* **Resolución en salas:** cuando un usuario dibuja con un pincel local no publicado aún, otros clientes cuyo registro no tenga ese `id` hacen *fallback* limpio a `PincelAndiamo` en `createBrushInstance()`. Una vez aprobado en `/admin`, el servidor emite `io.emit('brushesUpdated')` y todas las salas abiertas llaman a `refreshCommunityBrushes()` para actualizar su paleta en vivo.

### 6.2 Endpoints y colección `brushes` en MongoDB (`server/index.js`)

* **Colección `brushes`** (índices `{ id: 1 }` único y `{ status: 1, createdAt: -1 }`):
  ```json
  {
    "id": "comm-burbujas-a1b2c3",
    "nombre": "Burbujas",
    "descripcion": "Círculos orgánicos que acompañan el trazo",
    "author": "Ana",
    "code": "class PincelBurbujas extends Pincel { ... }",
    "status": "pending | approved | rejected",
    "createdAt": "ISODate",
    "reviewedAt": "ISODate | null",
    "reviewedBy": "admin | null",
    "approvedAt": "ISODate | null"
  }
  ```
* **`GET /api/brushes`:** devuelve `{ memoryEnabled: false, brushes: [] }` en `memory-off`, o los pinceles con `status: 'approved'` si MongoDB está activo.
* **`POST /api/brushes/submit`:** devuelve HTTP `503` (`community_brushes_disabled`) en `memory-off`; valida metadatos y `validateBrushCodeStatic()`, inserta con `status: 'pending'` y notifica a los administradores vía `admin:brushes-updated`.
* **`GET /admin/api/brushes` y `POST /admin/api/brushes/:id/moderate`:** protegidos por sesión de administrador (`getAdminFromRequest`); permiten aprobar (`approve`), rechazar (`reject`) o desactivar (`disable`) pinceles aprobados, propagando cambios al instante vía `brushesUpdated` y `admin:brushes-updated`.

### 6.3 Panel `/admin` (`src/routes/admin/+page.svelte`)

La sección **"Pinceles de la comunidad"** ofrece:

* Contadores y pestañas por estado (`Pendientes`, `Aprobados`, `Rechazados`).
* Actualización automática en vivo mediante el evento socket `admin:brushes-updated`.
* Panel de revisión con resultado de `validateBrushContract()`, bloque de código fuente completo y `BrushPreviewCanvas` interactivo para verificar el comportamiento animado antes de publicar.
