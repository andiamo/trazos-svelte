<script>
    import { onDestroy, onMount } from 'svelte';
    import { fade } from 'svelte/transition';
    import {
        boardActions,
        currentGesture,
        layers,
        otherGestures,
        viewport,
        virtualCanvas
    } from '$lib/stores/boardStore';
    import { languageStore } from '$lib/stores/languageStore';

    const MAX_MAP_W = 240;
    const MAX_MAP_H = 160;

    let mapCanvas;
    let rafId = null;
    let dragging = false;
    let grabOffsetX = 0;
    let grabOffsetY = 0;

    $: isEs = $languageStore === 'es';
    $: cw = Math.max(1, $virtualCanvas.width);
    $: ch = Math.max(1, $virtualCanvas.height);
    $: mapScale = Math.min(MAX_MAP_W / cw, MAX_MAP_H / ch);
    $: mapW = Math.max(96, Math.round(cw * mapScale));
    $: mapH = Math.max(64, Math.round(ch * mapScale));

    function getViewportRect() {
        const sx = mapW / cw;
        const sy = mapH / ch;
        return {
            vx: $viewport.panX * sx,
            vy: $viewport.panY * sy,
            vw: $viewport.viewWidth * sx,
            vh: $viewport.viewHeight * sy
        };
    }

    function drawTrazoPreview(ctx, trazo, sx, sy) {
        if (!trazo || trazo.removido || trazo.factorOpacidad <= 0 || trazo.factorEscala <= 0) return;
        const lista = trazo.atoques?.length ? trazo.atoques : trazo.toques;
        if (!lista || lista.length === 0) return;

        const [r, g, b] = Array.isArray(trazo.tinta) ? trazo.tinta : [255, 255, 255];
        const alpha = Math.max(0.18, Math.min(0.95, trazo.factorOpacidad));
        ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${alpha})`;
        ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${alpha})`;
        ctx.lineWidth = 1.5;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        let lastX = 0;
        let lastY = 0;
        let hasLast = false;
        let drawingPath = false;

        for (let i = 0; i < lista.length; i++) {
            const t = lista[i];
            const x = Math.max(1, Math.min(mapW - 1, t.x * sx));
            const y = Math.max(1, Math.min(mapH - 1, t.y * sy));

            if (t.primero || !hasLast) {
                if (drawingPath) {
                    ctx.stroke();
                    drawingPath = false;
                }
                const nextIsBreak = i === lista.length - 1 || t.ultimo || lista[i + 1]?.primero;
                if (nextIsBreak) {
                    ctx.beginPath();
                    ctx.arc(x, y, 1.4, 0, Math.PI * 2);
                    ctx.fill();
                } else {
                    ctx.beginPath();
                    ctx.moveTo(x, y);
                    drawingPath = true;
                }
                lastX = x;
                lastY = y;
                hasLast = true;
            } else {
                const isEnd = i === lista.length - 1 || t.ultimo || lista[i + 1]?.primero;
                if (isEnd || Math.abs(x - lastX) >= 1.2 || Math.abs(y - lastY) >= 1.2) {
                    if (!drawingPath) {
                        ctx.beginPath();
                        ctx.moveTo(lastX, lastY);
                        drawingPath = true;
                    }
                    ctx.lineTo(x, y);
                    lastX = x;
                    lastY = y;
                }
            }
        }

        if (drawingPath) {
            ctx.stroke();
        }
    }

    function renderMinimap() {
        if (!mapCanvas) return;
        const ctx = mapCanvas.getContext('2d');
        if (!ctx) return;

        ctx.clearRect(0, 0, mapW, mapH);
        ctx.fillStyle = '#060a0f';
        ctx.fillRect(0, 0, mapW, mapH);

        const sx = mapW / cw;
        const sy = mapH / ch;

        // Subtle screen-size reference grid
        const stepX = Math.max(120, $viewport.viewWidth);
        const stepY = Math.max(120, $viewport.viewHeight);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
        ctx.lineWidth = 1;
        for (let gx = stepX; gx < cw; gx += stepX) {
            const mx = Math.round(gx * sx) + 0.5;
            ctx.beginPath();
            ctx.moveTo(mx, 0);
            ctx.lineTo(mx, mapH);
            ctx.stroke();
        }
        for (let gy = stepY; gy < ch; gy += stepY) {
            const my = Math.round(gy * sy) + 0.5;
            ctx.beginPath();
            ctx.moveTo(0, my);
            ctx.lineTo(mapW, my);
            ctx.stroke();
        }

        // Strokes preview (back to front)
        for (let i = $layers.length - 1; i >= 0; i--) {
            const remote = $otherGestures[i]?.values?.() || [];
            for (let j = 0; j < remote.length; j++) {
                drawTrazoPreview(ctx, remote[j], sx, sy);
            }
            const localLayer = $layers[i] || [];
            for (let j = 0; j < localLayer.length; j++) {
                drawTrazoPreview(ctx, localLayer[j], sx, sy);
            }
            if ($currentGesture && $currentGesture.capa === i) {
                drawTrazoPreview(ctx, $currentGesture, sx, sy);
            }
        }

        // Viewport rectangle
        const { vx, vy, vw, vh } = getViewportRect();
        const drawX = Math.max(0.5, Math.min(mapW - 2, vx));
        const drawY = Math.max(0.5, Math.min(mapH - 2, vy));
        const drawW = Math.max(6, Math.min(mapW - drawX - 0.5, vw - Math.max(0, drawX - vx)));
        const drawH = Math.max(6, Math.min(mapH - drawY - 0.5, vh - Math.max(0, drawY - vy)));

        ctx.fillStyle = 'rgba(0, 255, 0, 0.16)';
        ctx.fillRect(drawX, drawY, drawW, drawH);

        ctx.strokeStyle = 'rgba(0, 0, 0, 0.75)';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(drawX, drawY, drawW, drawH);

        ctx.strokeStyle = '#00ff00';
        ctx.lineWidth = 1.4;
        ctx.strokeRect(drawX, drawY, drawW, drawH);
    }

    function getLocalPointerPos(event) {
        const rect = mapCanvas.getBoundingClientRect();
        return {
            x: event.clientX - rect.left,
            y: event.clientY - rect.top
        };
    }

    function updatePanFromLocalPos(localX, localY) {
        const targetVx = localX - grabOffsetX;
        const targetVy = localY - grabOffsetY;
        const targetPanX = (targetVx / mapW) * cw;
        const targetPanY = (targetVy / mapH) * ch;
        $boardActions.setPan?.(targetPanX, targetPanY);
    }

    function handlePointerDown(event) {
        if (!mapCanvas) return;
        event.stopPropagation();
        mapCanvas.setPointerCapture?.(event.pointerId);
        const pos = getLocalPointerPos(event);
        const { vx, vy, vw, vh } = getViewportRect();

        dragging = true;
        if (pos.x >= vx && pos.x <= vx + vw && pos.y >= vy && pos.y <= vy + vh) {
            grabOffsetX = pos.x - vx;
            grabOffsetY = pos.y - vy;
        } else {
            grabOffsetX = vw * 0.5;
            grabOffsetY = vh * 0.5;
            updatePanFromLocalPos(pos.x, pos.y);
        }
    }

    function handlePointerMove(event) {
        if (!dragging || !mapCanvas) return;
        event.stopPropagation();
        const pos = getLocalPointerPos(event);
        updatePanFromLocalPos(pos.x, pos.y);
    }

    function handlePointerUp(event) {
        if (!dragging) return;
        event.stopPropagation();
        const pos = getLocalPointerPos(event);
        updatePanFromLocalPos(pos.x, pos.y);
        dragging = false;
        mapCanvas?.releasePointerCapture?.(event.pointerId);
    }

    onMount(() => {
        const tick = () => {
            renderMinimap();
            rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
    });

    onDestroy(() => {
        if (rafId !== null) cancelAnimationFrame(rafId);
    });
</script>

<div
    class="minimap-selector"
    transition:fade={{ delay: 40, duration: 150 }}
>
    <div class="minimap-header">
        <span class="drawer-title">{isEs ? 'Minimapa' : 'Minimap'}</span>
        <span class="canvas-dims">{cw}×{ch}</span>
    </div>

    <canvas
        bind:this={mapCanvas}
        class="minimap-canvas"
        width={mapW}
        height={mapH}
        style={`width: ${mapW}px; height: ${mapH}px;`}
        on:pointerdown={handlePointerDown}
        on:pointermove={handlePointerMove}
        on:pointerup={handlePointerUp}
        on:pointercancel={handlePointerUp}
    ></canvas>

    <div class="minimap-footer">
        <button
            type="button"
            class="center-btn"
            on:click={() => $boardActions.centerPan?.()}
        >
            {isEs ? 'Centro' : 'Center'}
        </button>
        <span class="pan-coords">
            {Math.round($viewport.panX)}, {Math.round($viewport.panY)}
        </span>
    </div>
</div>

<style>
    .minimap-selector {
        background-color: #212125;
        border: 0.5px solid rgba(128, 128, 128, 0.634);
        border-radius: 12px;
        bottom: 70px;
        display: flex;
        flex-direction: column;
        gap: 8px;
        left: 50%;
        padding: 10px;
        position: fixed;
        transform: translateX(-50%);
        z-index: 150;
    }

    .minimap-header {
        align-items: center;
        display: flex;
        justify-content: space-between;
        gap: 10px;
    }

    .drawer-title {
        color: #9aa4b2;
        font-family: monospace;
        font-size: 0.72rem;
        letter-spacing: 0.06em;
        text-transform: uppercase;
    }

    .canvas-dims {
        color: #8f9aa8;
        font-family: monospace;
        font-size: 0.7rem;
    }

    .minimap-canvas {
        border: 1px solid rgba(255, 255, 255, 0.16);
        border-radius: 6px;
        cursor: grab;
        display: block;
        touch-action: none;
    }

    .minimap-canvas:active {
        cursor: grabbing;
    }

    .minimap-footer {
        align-items: center;
        display: flex;
        justify-content: space-between;
        gap: 8px;
    }

    .center-btn {
        background-color: #45454d91;
        border: 1px solid rgba(255, 255, 255, 0.15);
        border-radius: 6px;
        color: #f3f5f8;
        cursor: pointer;
        font-family: monospace;
        font-size: 0.76rem;
        padding: 4px 10px;
    }

    .center-btn:hover {
        background-color: #45ff4d59;
        border-color: #00ff66;
    }

    .pan-coords {
        color: #b8c2cf;
        font-family: monospace;
        font-size: 0.72rem;
    }

    @media (min-width: 768px) {
        .minimap-selector {
            bottom: auto;
            left: calc(100% + 8px);
            position: absolute;
            top: 0;
            transform: none;
            width: max-content;
        }
    }
</style>
