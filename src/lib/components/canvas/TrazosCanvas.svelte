
<P5 {sketch} />
{#if $canvasParams.grouping && $canvasParams.joiningActive}
    <button class="join-pill" type="button" on:click={closeJoinedStroke}>
        <span class="join-dot"></span>
        <span>{$languageStore === 'es' ? 'Grabando secuencia unida — Cerrar (Tab)' : 'Recording joined sequence — Finish (Tab)'}</span>
    </button>
{/if}
<script>
    import P5 from 'p5-svelte';
    import { onMount, onDestroy } from 'svelte';
    import MultiMap from '$lib/andiamo/multimap';
    import { NumeroInterpolado } from '$lib/andiamo2/interpolacion';
    import { centerPan, clampPan, normalizeVirtualCanvas, screenToCanvas } from '$lib/andiamo2/pan';
    import {
        DEFAULT_ERASE_DURATION_MS,
        MAX_TRAZOS
    } from '$lib/andiamo2/parameters';
    import { BUILTIN_BRUSHES, createBrushInstance, DEFAULT_BRUSH_ID } from '$lib/andiamo2/pinceles';
    import { crearToque, Trazo } from '$lib/andiamo2/trazos';
    import {
        boardActions,
        canvas,
        canvasParams,
        currentGesture,
        layers,
        openModals,
        otherGestures,
        p,
        prevGesture,
        reset,
        viewport,
        virtualCanvas
    } from '$lib/stores/boardStore';
    import { boardFeatures, clientConnect, deleteLayer as emitDeleteLayer, id, socket } from '$lib/stores/socketStore';
    import { loadCanvasUsername } from '$lib/stores/usernameStore';
    import { languageStore } from '$lib/stores/languageStore';

    const REPLAY_SPEED_MULTIPLIER = 2;
    const REPLAY_MAX_GAP_MS = 120;
    const REPLAY_MAX_EVENTS_PER_FRAME = 80;

    let _p5;
    let replayQueue = [];
    let replayStartAt = null;
    const panXInterp = new NumeroInterpolado(0);
    const panYInterp = new NumeroInterpolado(0);
    let hasInitializedPan = false;
    let lastSyncedViewport = {
        viewWidth: 0,
        viewHeight: 0,
        panX: NaN,
        panY: NaN,
        targetPanX: NaN,
        targetPanY: NaN
    };

    function debugTrazosSocketEnabled() {
        if (typeof window === 'undefined') return false;
        return window.localStorage?.DEBUG_TRAZOS_SOCKET === 'true'
            || new URLSearchParams(window.location.search).get('debugTrazosSocket') === '1';
    }

    function debugSocketEvent(action, data) {
        if (!debugTrazosSocketEnabled()) return;
        console.log('[trazos-socket]', action, {
            event: data?.e,
            id: data?.id,
            gestureId: data?.gesture_id,
            brushId: data?.brush_id,
            layer: data?.layer,
            x: data?.x,
            y: data?.y
        });
    }

    function handleKeyDown(event) {
        if ($openModals > 0) return;
        const activeTag = document.activeElement?.tagName;
        if (['INPUT', 'TEXTAREA', 'SELECT'].includes(activeTag) || document.activeElement?.isContentEditable) {
            return;
        }

        if (event.key === ' ') {
            event.preventDefault();
            canvasParams.update((params) => {
                const nextLooping = !params.looping;
                return {
                    ...params,
                    looping: nextLooping,
                    singleShot: nextLooping ? false : params.singleShot,
                    fixed: !nextLooping && !params.singleShot
                };
            });
            return;
        }

        if (event.key === 'Tab') {
            event.preventDefault();
            if ($canvasParams.grouping) {
                canvasParams.update((params) => ({ ...params, grouping: false }));
                closeJoinedStroke();
            } else {
                canvasParams.update((params) => ({ ...params, grouping: true }));
            }
            return;
        }

        if (['1', '2', '3', '4'].includes(event.key)) {
            const targetLayer = Number(event.key) - 1;
            if ($canvasParams.joiningActive && targetLayer !== $canvasParams.layer) {
                closeJoinedStroke();
            }
            canvasParams.update((params) => ({ ...params, layer: targetLayer }));
            return;
        }

        if (event.key === 'Backspace' || event.key === 'Delete') {
            event.preventDefault();
            deleteLocalAndEmitLayer($canvasParams.layer);
            return;
        }

        const matchedBrush = BUILTIN_BRUSHES.find((b) => b.teclas.includes(event.key));
        if (matchedBrush) {
            if ($canvasParams.joiningActive && matchedBrush.id !== $canvasParams.brushId) {
                closeJoinedStroke();
            }
            canvasParams.update((params) => ({ ...params, brushId: matchedBrush.id }));
        }
    }

    $: if ($boardFeatures?.virtualCanvas) {
        applyVirtualCanvasDimensions($boardFeatures.virtualCanvas, !hasInitializedPan);
        hasInitializedPan = true;
    }

    function syncViewportStore() {
        if (!_p5) return;
        const viewWidth = _p5.width || 1200;
        const viewHeight = _p5.height || 800;
        const panX = panXInterp.valor;
        const panY = panYInterp.valor;
        const targetPanX = panXInterp.objetivo;
        const targetPanY = panYInterp.objetivo;

        if (
            lastSyncedViewport.viewWidth === viewWidth &&
            lastSyncedViewport.viewHeight === viewHeight &&
            Math.abs(lastSyncedViewport.panX - panX) < 0.05 &&
            Math.abs(lastSyncedViewport.panY - panY) < 0.05 &&
            lastSyncedViewport.targetPanX === targetPanX &&
            lastSyncedViewport.targetPanY === targetPanY
        ) {
            return;
        }

        lastSyncedViewport = { viewWidth, viewHeight, panX, panY, targetPanX, targetPanY };
        viewport.set({ viewWidth, viewHeight, panX, panY, targetPanX, targetPanY });
    }

    function applyVirtualCanvasDimensions(nextDims, shouldCenter = false) {
        const normalized = normalizeVirtualCanvas(nextDims);
        virtualCanvas.set(normalized);
        if (!_p5) return;

        _p5._virtualWidth = normalized.width;
        _p5._virtualHeight = normalized.height;

        if (shouldCenter) {
            const centered = centerPan(_p5.width, _p5.height, normalized.width, normalized.height);
            panXInterp.valor = centered.panX;
            panXInterp.objetivo = centered.panX;
            panXInterp.velocidad = 0;
            panXInterp.interpolando = false;
            panYInterp.valor = centered.panY;
            panYInterp.objetivo = centered.panY;
            panYInterp.velocidad = 0;
            panYInterp.interpolando = false;
        } else {
            const clamped = clampPan(
                panXInterp.objetivo,
                panYInterp.objetivo,
                _p5.width,
                _p5.height,
                normalized.width,
                normalized.height
            );
            panXInterp.establecerObjetivo(clamped.panX);
            panYInterp.establecerObjetivo(clamped.panY);
        }
        syncViewportStore();
    }

    function setPan(nextX, nextY) {
        if (!_p5) return;
        const dims = $virtualCanvas;
        const clamped = clampPan(nextX, nextY, _p5.width, _p5.height, dims.width, dims.height);
        panXInterp.establecerObjetivo(clamped.panX);
        panYInterp.establecerObjetivo(clamped.panY);
        syncViewportStore();
    }

    function recenterPan() {
        if (!_p5) return;
        const dims = $virtualCanvas;
        const centered = centerPan(_p5.width, _p5.height, dims.width, dims.height);
        panXInterp.establecerObjetivo(centered.panX);
        panYInterp.establecerObjetivo(centered.panY);
        syncViewportStore();
    }

    onMount(() => {
        otherGestures.set([new MultiMap(), new MultiMap(), new MultiMap(), new MultiMap()]);
        layers.set([[], [], [], []]);
        currentGesture.set(null);

        const storedUsername = loadCanvasUsername();
        clientConnect(storedUsername);
        $socket?.on('externalMouseEvent', externalMouseEvent);
        $socket?.on('deleteEvent', deleteHandler);
        $socket?.on('previousLines', async function(lines) {
            replayQueue = buildReplayQueue(lines);
            replayStartAt = null;
        });

        boardActions.set({
            closeJoinedStroke,
            deleteLayer: deleteLocalAndEmitLayer,
            setPan,
            centerPan: recenterPan
        });

        window.addEventListener('keydown', handleKeyDown);
    });

    onDestroy(() => {
        window.removeEventListener('keydown', handleKeyDown);
        boardActions.set({ closeJoinedStroke: null, deleteLayer: null, setPan: null, centerPan: null });
        $p?.remove();
        $socket?.disconnect();
    });

    const sketch = (p5) => {
        $p = p5;
        _p5 = p5;

        p5.setup = () => {
            const w = window.innerWidth;
            const h = window.innerHeight;
            $canvas = p5.createCanvas(w, h);
            reset();

            const initialDims = normalizeVirtualCanvas($boardFeatures?.virtualCanvas || $virtualCanvas);
            virtualCanvas.set(initialDims);
            p5._virtualWidth = initialDims.width;
            p5._virtualHeight = initialDims.height;

            const centered = centerPan(p5.width, p5.height, initialDims.width, initialDims.height);
            panXInterp.valor = centered.panX;
            panXInterp.objetivo = centered.panX;
            panXInterp.velocidad = 0;
            panXInterp.interpolando = false;
            panYInterp.valor = centered.panY;
            panYInterp.objetivo = centered.panY;
            panYInterp.velocidad = 0;
            panYInterp.interpolando = false;
            hasInitializedPan = Boolean($boardFeatures?.virtualCanvas);
            syncViewportStore();
        };

        p5.windowResized = () => {
            p5.resizeCanvas(window.innerWidth, window.innerHeight);
            const dims = $virtualCanvas;
            const clamped = clampPan(
                panXInterp.objetivo,
                panYInterp.objetivo,
                p5.width,
                p5.height,
                dims.width,
                dims.height
            );
            panXInterp.establecerObjetivo(clamped.panX);
            panYInterp.establecerObjetivo(clamped.panY);
            syncViewportStore();
        };

        p5.draw = () => {
            p5.background(0);
            panXInterp.actualizar();
            panYInterp.actualizar();
            syncViewportStore();
            drainReplayQueue(p5);
            const nowMs = p5.millis();

            p5.push();
            p5.translate(-panXInterp.valor, -panYInterp.valor);

            p5.push();
            p5.noFill();
            p5.stroke(255, 255, 255, 28);
            p5.strokeWeight(1);
            p5.rect(0, 0, $virtualCanvas.width, $virtualCanvas.height);
            p5.pop();

            for (let i = $layers.length - 1; i >= 0; i--) {
                const other = $otherGestures[i];
                const remoteStrokes = other.values();
                for (let j = 0; j < remoteStrokes.length; j++) {
                    const trazo = remoteStrokes[j];
                    trazo.dibujate(p5, 1, nowMs);
                    if (trazo.removido && trazo.remoteComplete !== false) {
                        other.remove(trazo.id);
                    }
                }

                const localLayer = $layers[i];
                for (let j = localLayer.length - 1; j >= 0; j--) {
                    const trazo = localLayer[j];
                    trazo.dibujate(p5, 1, nowMs);
                    if (trazo.removido) {
                        localLayer.splice(j, 1);
                    }
                }

                if ($currentGesture && $currentGesture.capa === i) {
                    $currentGesture.dibujate(p5, 1, nowMs);
                }
            }

            p5.pop();
        };

        p5.mousePressed = (event) => gestureStart(p5, event);
        p5.mouseDragged = (event) => gestureDrag(p5, event);
        p5.mouseReleased = (event) => gestureFinish(p5, event);
        p5.touchStarted = (event) => gestureStart(p5, event);
        p5.touchMoved = (event) => gestureDrag(p5, event);
        p5.touchEnded = (event) => gestureFinish(p5, event);
    };

    function parseEventTimestamp(timestamp) {
        if (!timestamp) return null;
        const millis = new Date(timestamp).getTime();
        if (Number.isFinite(millis)) return millis;
        return null;
    }

    function buildReplayQueue(lines) {
        const queue = [];
        let replayOffset = 0;
        let prevTimestamp = null;
        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            const currentTimestamp = parseEventTimestamp(line.timestamp);
            if (prevTimestamp !== null && currentTimestamp !== null) {
                const realGap = Math.max(0, currentTimestamp - prevTimestamp);
                const cappedGap = Math.min(realGap, REPLAY_MAX_GAP_MS);
                replayOffset += cappedGap / REPLAY_SPEED_MULTIPLIER;
            } else if (i > 0) {
                replayOffset += 1000 / 60;
            }
            queue.push({
                at: replayOffset,
                data: line.data
            });
            if (currentTimestamp !== null) prevTimestamp = currentTimestamp;
        }
        return queue;
    }

    function drainReplayQueue(p5) {
        if (!replayQueue.length) return;
        if (replayStartAt === null) replayStartAt = p5.millis();
        const elapsed = p5.millis() - replayStartAt;
        let processed = 0;
        while (
            replayQueue.length &&
            replayQueue[0].at <= elapsed &&
            processed < REPLAY_MAX_EVENTS_PER_FRAME
        ) {
            const item = replayQueue.shift();
            externalMouseEvent(item.data);
            processed++;
        }
    }

    function findOpenRemoteTrazo(layer, gestureKey) {
        const list = $otherGestures[layer]?.get(gestureKey);
        if (!list || !list.length) return null;
        for (let i = list.length - 1; i >= 0; i--) {
            if (!list[i].cerrado) return list[i];
        }
        return null;
    }

    function externalMouseEvent(data) {
        if (!_p5 || !data) return;
        debugSocketEvent('receive', data);
        const gestureKey = data.gesture_id || data.id;
        const layer = Math.max(0, Math.min($layers.length - 1, normalizeLayer(data.layer)));
        const nowMs = _p5.millis();

        if (data.e === 'PRESS') {
            let trazo = findOpenRemoteTrazo(layer, gestureKey);
            if (!trazo) {
                const brushId = data.brush_id || DEFAULT_BRUSH_ID;
                const scale = Number(data.scale ?? data.stroke_weight ?? 1);
                const opacity = Number(data.alpha ?? 255) / 255;
                const eraseDuration = Number(data.erase_duration ?? DEFAULT_ERASE_DURATION_MS);
                const repetir = data.fixed ? false : (data.looping !== undefined ? Boolean(data.looping) : true);

                trazo = new Trazo({
                    capaIndex: layer,
                    pincel: createBrushInstance(brushId),
                    tinta: Array.isArray(data.color) ? data.color : [255, 255, 255],
                    factorOpacidad: Number.isFinite(opacity) ? opacity : 1,
                    factorEscala: Number.isFinite(scale) ? scale : 1,
                    repetir,
                    duracionBorrado: eraseDuration,
                    tiempoComienzo: nowMs,
                    gestureId: gestureKey,
                    ownerId: data.id
                });
                trazo.remoteComplete = false;
                $otherGestures[layer].put(gestureKey, trazo);
            }

            const tRel = Number.isFinite(data.t) && trazo.toques.length > 0 ? data.t : 0;
            const prev = trazo.toques[trazo.toques.length - 1];
            const toque = crearToque(
                data.x,
                data.y,
                prev ? prev.x : data.x,
                prev ? prev.y : data.y,
                tRel,
                true
            );
            trazo.agregarUnToque(toque);
            return;
        }

        if (data.e === 'DRAGGED') {
            const trazo = findOpenRemoteTrazo(layer, gestureKey);
            if (!trazo) {
                debugSocketEvent('ignore missing gesture for drag', data);
                return;
            }
            const prev = trazo.toques[trazo.toques.length - 1];
            const tRel = Number.isFinite(data.t) ? data.t : Math.max(0, nowMs - trazo.tiempoComienzo);
            const toque = crearToque(
                data.x,
                data.y,
                prev ? prev.x : data.x,
                prev ? prev.y : data.y,
                tRel,
                false
            );
            trazo.agregarUnToque(toque);
            return;
        }

        if (data.e === 'RELEASED') {
            const trazo = findOpenRemoteTrazo(layer, gestureKey);
            if (!trazo) {
                debugSocketEvent('ignore missing gesture for release', data);
                return;
            }
            const prev = trazo.toques[trazo.toques.length - 1];
            const tRel = Number.isFinite(data.t) ? data.t : Math.max(0, nowMs - trazo.tiempoComienzo);
            const toque = crearToque(
                data.x,
                data.y,
                prev ? prev.x : data.x,
                prev ? prev.y : data.y,
                tRel,
                false
            );
            trazo.agregarUnToque(toque);

            if (data.joining) {
                trazo.toquePrevioEsUltimo();
                trazo.remoteComplete = false;
            } else {
                trazo.repetir = Boolean(data.looping);
                const eraseDuration = Number(data.erase_duration ?? DEFAULT_ERASE_DURATION_MS);
                trazo.cerrate(Boolean(data.single_shot), eraseDuration);
                trazo.remoteComplete = true;
            }
            return;
        }

        if (data.e === 'CLOSE_JOIN') {
            const trazo = findOpenRemoteTrazo(layer, gestureKey);
            if (!trazo) return;
            trazo.repetir = Boolean(data.looping);
            const eraseDuration = Number(data.erase_duration ?? DEFAULT_ERASE_DURATION_MS);
            trazo.cerrate(Boolean(data.single_shot), eraseDuration);
            trazo.remoteComplete = true;
        }
    }

    function deleteLocalAndEmitLayer(layerIdx) {
        const nowMs = _p5 ? _p5.millis() : 0;
        if ($currentGesture && $currentGesture.capa === layerIdx) {
            closeJoinedStroke();
        }
        const targetLayer = $layers[layerIdx];
        if (targetLayer) {
            for (const trazo of targetLayer) {
                trazo.remover(nowMs);
            }
        }
        emitDeleteLayer(layerIdx);
    }

    function deleteHandler(data) {
        const layer = Math.max(0, Math.min($layers.length - 1, normalizeLayer(data.layer)));
        const deleteId = data.id;
        const gestureId = data.gesture_id;
        const nowMs = _p5 ? _p5.millis() : 0;

        replayQueue = replayQueue.filter((item) => !replayEventMatchesDelete(item.data, data));

        if (gestureId) {
            fadeGestures($otherGestures[layer] ? $otherGestures[layer].get(gestureId) : [], nowMs);
            fadeGestures($layers[layer].filter((trazo) => trazo.gestureId == gestureId), nowMs);
            if ($currentGesture && $currentGesture.gestureId == gestureId) {
                $currentGesture.remover(nowMs);
                $currentGesture = null;
                canvasParams.update((params) => ({ ...params, joiningActive: false }));
            }
            return;
        }

        fadeGestures(
            $otherGestures[layer]
                ? $otherGestures[layer].values().filter((trazo) => trazo.ownerId == deleteId)
                : [],
            nowMs
        );

        if (deleteId == $id) {
            fadeGestures($layers[layer], nowMs);
            if ($currentGesture && $canvasParams.layer === layer) {
                $currentGesture.remover(nowMs);
                $currentGesture = null;
                canvasParams.update((params) => ({ ...params, joiningActive: false }));
            }
        }
    }

    function normalizeLayer(layer) {
        const normalized = Number(layer || 0);
        return Number.isFinite(normalized) ? normalized : 0;
    }

    function replayEventMatchesDelete(eventData, deleteData) {
        if (!eventData || !deleteData) return false;
        if (deleteData.gesture_id) {
            return String(eventData.gesture_id || '') === String(deleteData.gesture_id);
        }
        if (deleteData.id == null) return false;
        return String(eventData.id) === String(deleteData.id)
            && normalizeLayer(eventData.layer) === normalizeLayer(deleteData.layer);
    }

    function fadeGestures(gestures, nowMs) {
        if (!gestures) return;
        for (const trazo of gestures) {
            trazo.remover(nowMs);
            trazo.remoteComplete = true;
        }
    }

    function isCanvasInteractionTarget(event) {
        if (!event?.target || !$canvas?.elt) return true;
        return event.target === $canvas.elt;
    }

    function finalizeLocalTrazo() {
        const trazo = $currentGesture;
        if (!trazo) return;
        trazo.repetir = $canvasParams.looping;
        trazo.cerrate($canvasParams.singleShot, $canvasParams.eraseDuration);

        if (!trazo.removido) {
            const targetLayer = $layers[trazo.capa];
            if (targetLayer.length >= MAX_TRAZOS) {
                targetLayer.shift();
            }
            $layers[trazo.capa] = [...targetLayer, trazo];
        }

        $prevGesture = trazo;
        $currentGesture = null;
        canvasParams.update((params) => ({ ...params, joiningActive: false }));
    }

    function closeJoinedStroke() {
        const trazo = $currentGesture;
        if (!trazo) {
            canvasParams.update((params) => ({ ...params, joiningActive: false }));
            return;
        }
        const tRel = _p5 ? Math.max(0, Math.round(_p5.millis() - trazo.tiempoComienzo)) : trazo.tiempoFinal;
        const payload = {
            e: 'CLOSE_JOIN',
            gesture_id: trazo.gestureId,
            layer: trazo.capa,
            id: $id,
            t: tRel,
            looping: $canvasParams.looping,
            single_shot: $canvasParams.singleShot,
            erase_duration: $canvasParams.eraseDuration
        };
        finalizeLocalTrazo();
        debugSocketEvent('emit', payload);
        $socket?.emit('externalMouseEvent', payload);
    }

    function gestureStart(p5, event) {
        if ($openModals > 0) return;
        if (!isCanvasInteractionTarget(event)) return;

        const nowMs = p5.millis();
        if (!$currentGesture) {
            $currentGesture = new Trazo({
                capaIndex: $canvasParams.layer,
                pincel: createBrushInstance($canvasParams.brushId),
                tinta: $canvasParams.color,
                factorOpacidad: $canvasParams.alpha / 255,
                factorEscala: $canvasParams.scale,
                repetir: $canvasParams.looping,
                duracionBorrado: $canvasParams.eraseDuration,
                tiempoComienzo: nowMs,
                ownerId: $id
            });
        }

        const tRel = Math.max(0, Math.round(nowMs - $currentGesture.tiempoComienzo));
        const pos = screenToCanvas(p5.mouseX, p5.mouseY, panXInterp.valor, panYInterp.valor);
        const prevPos = screenToCanvas(p5.pmouseX, p5.pmouseY, panXInterp.valor, panYInterp.valor);
        const toque = crearToque(pos.x, pos.y, prevPos.x, prevPos.y, tRel, true);
        $currentGesture.agregarUnToque(toque);

        const movement = {
            e: 'PRESS',
            x: pos.x,
            y: pos.y,
            t: tRel,
            color: $canvasParams.color,
            alpha: $canvasParams.alpha,
            stroke_weight: $canvasParams.scale,
            scale: $canvasParams.scale,
            brush_id: $canvasParams.brushId,
            layer: $currentGesture.capa,
            fixed: $canvasParams.fixed,
            looping: $canvasParams.looping,
            single_shot: $canvasParams.singleShot,
            erase_duration: $canvasParams.eraseDuration,
            joining: $canvasParams.grouping,
            gesture_id: $currentGesture.gestureId,
            id: $id
        };

        debugSocketEvent('emit', movement);
        $socket?.emit('externalMouseEvent', movement);
    }

    function gestureDrag(p5) {
        if ($openModals > 0) return;
        if (!$currentGesture) return;

        const nowMs = p5.millis();
        const tRel = Math.max(0, Math.round(nowMs - $currentGesture.tiempoComienzo));
        const pos = screenToCanvas(p5.mouseX, p5.mouseY, panXInterp.valor, panYInterp.valor);
        const prevPos = screenToCanvas(p5.pmouseX, p5.pmouseY, panXInterp.valor, panYInterp.valor);
        const toque = crearToque(pos.x, pos.y, prevPos.x, prevPos.y, tRel, false);
        $currentGesture.agregarUnToque(toque);

        const movement = {
            e: 'DRAGGED',
            x: pos.x,
            y: pos.y,
            t: tRel,
            color: $canvasParams.color,
            scale: $canvasParams.scale,
            brush_id: $canvasParams.brushId,
            layer: $currentGesture.capa,
            gesture_id: $currentGesture.gestureId,
            id: $id
        };
        debugSocketEvent('emit', movement);
        $socket?.emit('externalMouseEvent', movement);

        return false;
    }

    function gestureFinish(p5) {
        if ($openModals > 0) return;
        if (!$currentGesture) return;

        const nowMs = p5.millis();
        const tRel = Math.max(0, Math.round(nowMs - $currentGesture.tiempoComienzo));
        const pos = screenToCanvas(p5.mouseX, p5.mouseY, panXInterp.valor, panYInterp.valor);
        const prevPos = screenToCanvas(p5.pmouseX, p5.pmouseY, panXInterp.valor, panYInterp.valor);
        const toque = crearToque(pos.x, pos.y, prevPos.x, prevPos.y, tRel, false);
        $currentGesture.agregarUnToque(toque);

        const isJoining = $canvasParams.grouping;
        const movement = {
            e: 'RELEASED',
            x: pos.x,
            y: pos.y,
            t: tRel,
            color: $canvasParams.color,
            scale: $canvasParams.scale,
            brush_id: $canvasParams.brushId,
            layer: $currentGesture.capa,
            looping: $canvasParams.looping,
            single_shot: $canvasParams.singleShot,
            erase_duration: $canvasParams.eraseDuration,
            joining: isJoining,
            gesture_id: $currentGesture.gestureId,
            id: $id
        };

        if (isJoining) {
            $currentGesture.toquePrevioEsUltimo();
            canvasParams.update((params) => ({ ...params, joiningActive: true }));
        } else {
            finalizeLocalTrazo();
        }

        debugSocketEvent('emit', movement);
        $socket?.emit('externalMouseEvent', movement);
    }
</script>

<style>
.join-pill {
    align-items: center;
    background: rgba(16, 40, 48, 0.9);
    border: 1px solid rgba(0, 255, 160, 0.45);
    border-radius: 999px;
    color: #d8fff0;
    cursor: pointer;
    display: flex;
    font-family: var(--trz-font-ui, monospace);
    font-size: 0.78rem;
    gap: 8px;
    left: 50%;
    padding: 7px 14px;
    position: fixed;
    top: 76px;
    transform: translateX(-50%);
    z-index: 120;
}

.join-dot {
    background: #00ff99;
    border-radius: 999px;
    display: inline-block;
    height: 8px;
    width: 8px;
}
</style>
