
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
        p,
        prevGesture,
        reset
    } from '$lib/stores/boardStore';
    import { boardFull, clientConnect, deleteLayer as emitDeleteLayer, id, socket } from '$lib/stores/socketStore';
    import { loadCanvasUsername } from '$lib/stores/usernameStore';
    import { languageStore } from '$lib/stores/languageStore';
    import { createDragBatcher } from '$lib/utils/dragBatcher';

    const REPLAY_SPEED_MULTIPLIER = 2;
    const REPLAY_MAX_GAP_MS = 120;
    const REPLAY_MAX_EVENTS_PER_FRAME = 80;
    const DRAG_BATCH_INTERVAL_MS = 33;
    const DRAG_BATCH_MAX_POINTS = 16;

    let _p5;
    let replayQueue = [];
    let replayStartAt = null;
    let lastSeenSeq = null;
    const dragBatcher = createDragBatcher({
        intervalMs: DRAG_BATCH_INTERVAL_MS,
        maxPoints: DRAG_BATCH_MAX_POINTS,
        emit: (payload) => {
            debugSocketEvent('emit', payload);
            $socket?.emit('externalMouseEvent', payload);
        }
    });
    const otherGestures = [
        new MultiMap(),
        new MultiMap(),
        new MultiMap(),
        new MultiMap()
    ];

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
        if ($openModals > 0 || $boardFull) return;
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

    function updateLastSeenSeq(seq) {
        if (!Number.isInteger(seq) || seq < 0) return;
        if (lastSeenSeq === null || seq > lastSeenSeq) {
            lastSeenSeq = seq;
        }
    }

    function clearRemoteBoardState() {
        for (let i = 0; i < otherGestures.length; i++) {
            otherGestures[i] = new MultiMap();
        }
    }

    function handleSocketConnect() {
        if ($boardFull) return;
        const storedUsername = loadCanvasUsername();
        clientConnect(storedUsername, { sinceSeq: lastSeenSeq });
    }

    function handleBoardSessionInfo(data) {
        if (lastSeenSeq === null && data?.currentSeq === 0) {
            updateLastSeenSeq(0);
        }
    }

    function handlePreviousLines(payload) {
        const isLegacyArray = Array.isArray(payload);
        const mode = isLegacyArray ? 'snapshot' : (payload?.mode || 'snapshot');
        const lines = isLegacyArray ? payload : (Array.isArray(payload?.lines) ? payload.lines : []);
        const currentSeq = isLegacyArray ? null : payload?.currentSeq;

        if (mode === 'snapshot') {
            clearRemoteBoardState();
            replayQueue = buildReplayQueue(lines);
            replayStartAt = null;
            if (Number.isInteger(currentSeq)) {
                lastSeenSeq = currentSeq;
            }
            return;
        }

        const deltaItems = buildReplayQueue(lines);
        if (deltaItems.length > 0) {
            if (replayQueue.length === 0) {
                replayQueue = deltaItems;
                replayStartAt = null;
            } else {
                const tailAt = replayQueue[replayQueue.length - 1].at;
                for (let i = 0; i < deltaItems.length; i++) {
                    replayQueue.push({
                        at: tailAt + deltaItems[i].at,
                        kind: deltaItems[i].kind,
                        data: deltaItems[i].data
                    });
                }
            }
        }
        if (Number.isInteger(currentSeq)) {
            updateLastSeenSeq(currentSeq);
        }
    }

    onMount(() => {
        $socket?.on('connect', handleSocketConnect);
        $socket?.on('boardSessionInfo', handleBoardSessionInfo);
        $socket?.on('externalMouseEvent', externalMouseEvent);
        $socket?.on('externalMouseBatch', externalMouseBatch);
        $socket?.on('deleteEvent', deleteHandler);
        $socket?.on('previousLines', handlePreviousLines);

        if ($socket?.connected) {
            handleSocketConnect();
        }

        boardActions.set({
            closeJoinedStroke,
            deleteLayer: deleteLocalAndEmitLayer
        });

        window.addEventListener('keydown', handleKeyDown);
    });

    onDestroy(() => {
        dragBatcher.clear();
        $socket?.off('connect', handleSocketConnect);
        $socket?.off('boardSessionInfo', handleBoardSessionInfo);
        $socket?.off('externalMouseEvent', externalMouseEvent);
        $socket?.off('externalMouseBatch', externalMouseBatch);
        $socket?.off('deleteEvent', deleteHandler);
        $socket?.off('previousLines', handlePreviousLines);
        window.removeEventListener('keydown', handleKeyDown);
        boardActions.set({ closeJoinedStroke: null, deleteLayer: null });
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
        };

        p5.windowResized = () => {
            p5.resizeCanvas(window.innerWidth, window.innerHeight);
        };

        p5.draw = () => {
            p5.background(0);
            drainReplayQueue(p5);
            const nowMs = p5.millis();

            for (let i = $layers.length - 1; i >= 0; i--) {
                const other = otherGestures[i];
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
                kind: line.kind || 'draw',
                data: line.data
            });
            if (currentTimestamp !== null) prevTimestamp = currentTimestamp;
        }
        return queue;
    }

    function hasLocalGesture(layer, gestureKey) {
        if (!gestureKey) return false;
        if ($currentGesture && $currentGesture.gestureId === gestureKey) return true;
        const localLayer = $layers[layer];
        if (!localLayer) return false;
        for (let i = 0; i < localLayer.length; i++) {
            if (localLayer[i].gestureId === gestureKey) return true;
        }
        return false;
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
            if (item.kind === 'delete') {
                deleteHandler(item.data);
            } else if (item.data) {
                const layer = Math.max(0, Math.min($layers.length - 1, normalizeLayer(item.data.layer)));
                const gestureKey = item.data.gesture_id || item.data.id;
                if (!(item.data.id === $id && hasLocalGesture(layer, gestureKey))) {
                    externalMouseEvent(item.data);
                }
            }
            processed++;
        }
    }

    function findOpenRemoteTrazo(layer, gestureKey) {
        const list = otherGestures[layer]?.get(gestureKey);
        if (!list || !list.length) return null;
        for (let i = list.length - 1; i >= 0; i--) {
            if (!list[i].cerrado) return list[i];
        }
        return null;
    }

    function externalMouseBatch(events) {
        if (!Array.isArray(events)) return;
        for (let i = 0; i < events.length; i++) {
            const item = events[i];
            if (!item) continue;
            updateLastSeenSeq(item.seq);
            if (item.id === $id) continue;
            externalMouseEvent(item);
        }
    }

    function appendRemoteDragPoint(trazo, x, y, tRaw, nowMs) {
        const prev = trazo.toques[trazo.toques.length - 1];
        const tRel = Number.isFinite(tRaw) ? tRaw : Math.max(0, nowMs - trazo.tiempoComienzo);
        const toque = crearToque(
            x,
            y,
            prev ? prev.x : x,
            prev ? prev.y : y,
            tRel,
            false
        );
        trazo.agregarUnToque(toque);
    }

    function externalMouseEvent(data) {
        if (!_p5 || !data) return;
        updateLastSeenSeq(data.seq);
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
                otherGestures[layer].put(gestureKey, trazo);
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
            appendRemoteDragPoint(trazo, data.x, data.y, data.t, nowMs);
            return;
        }

        if (data.e === 'DRAGGED_BATCH') {
            const trazo = findOpenRemoteTrazo(layer, gestureKey);
            if (!trazo || !Array.isArray(data.points)) {
                debugSocketEvent('ignore missing gesture for drag batch', data);
                return;
            }
            for (let i = 0; i < data.points.length; i++) {
                const pt = data.points[i];
                if (!Array.isArray(pt) || pt.length < 2) continue;
                appendRemoteDragPoint(trazo, pt[0], pt[1], pt[2], nowMs);
            }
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
        dragBatcher.flush();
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
        if (!data) return;
        updateLastSeenSeq(data.seq);
        const layer = Math.max(0, Math.min($layers.length - 1, normalizeLayer(data.layer)));
        const deleteId = data.id;
        const gestureId = data.gesture_id;
        const nowMs = _p5 ? _p5.millis() : 0;

        replayQueue = replayQueue.filter((item) => !replayEventMatchesDelete(item.data, data));

        if (gestureId) {
            fadeGestures(otherGestures[layer] ? otherGestures[layer].get(gestureId) : [], nowMs);
            fadeGestures($layers[layer].filter((trazo) => trazo.gestureId == gestureId), nowMs);
            if ($currentGesture && $currentGesture.gestureId == gestureId) {
                $currentGesture.remover(nowMs);
                $currentGesture = null;
                canvasParams.update((params) => ({ ...params, joiningActive: false }));
            }
            return;
        }

        fadeGestures(
            otherGestures[layer]
                ? otherGestures[layer].values().filter((trazo) => trazo.ownerId == deleteId)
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
        dragBatcher.flush();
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
        if ($openModals > 0 || $boardFull) return;
        if (!isCanvasInteractionTarget(event)) return;

        dragBatcher.flush();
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
        const toque = crearToque(p5.mouseX, p5.mouseY, p5.pmouseX, p5.pmouseY, tRel, true);
        $currentGesture.agregarUnToque(toque);

        const movement = {
            e: 'PRESS',
            x: p5.mouseX,
            y: p5.mouseY,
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
        if ($openModals > 0 || $boardFull) return;
        if (!$currentGesture) return;

        const nowMs = p5.millis();
        const tRel = Math.max(0, Math.round(nowMs - $currentGesture.tiempoComienzo));
        const toque = crearToque(p5.mouseX, p5.mouseY, p5.pmouseX, p5.pmouseY, tRel, false);
        $currentGesture.agregarUnToque(toque);

        dragBatcher.push({
            x: p5.mouseX,
            y: p5.mouseY,
            t: tRel,
            layer: $currentGesture.capa,
            gestureId: $currentGesture.gestureId,
            id: $id
        });

        return false;
    }

    function gestureFinish(p5) {
        if ($openModals > 0 || $boardFull) return;
        if (!$currentGesture) return;

        dragBatcher.flush();
        const nowMs = p5.millis();
        const tRel = Math.max(0, Math.round(nowMs - $currentGesture.tiempoComienzo));
        const toque = crearToque(p5.mouseX, p5.mouseY, p5.pmouseX, p5.pmouseY, tRel, false);
        $currentGesture.agregarUnToque(toque);

        const isJoining = $canvasParams.grouping;
        const movement = {
            e: 'RELEASED',
            x: p5.mouseX,
            y: p5.mouseY,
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
