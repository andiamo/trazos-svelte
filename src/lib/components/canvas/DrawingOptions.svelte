<script>
    import { fade } from 'svelte/transition';
    import LoopIcon from '$lib/components/icons/LoopIcon.svelte';
    import NoloopIcon from '$lib/components/icons/NoloopIcon.svelte';
    import BrushIcon from '$lib/components/icons/BrushIcon.svelte';
    import trash from '$lib/images/icons/tacho.svg';
    import trashPressed from '$lib/images/icons/tacho_click.svg';
    import { boardActions, canvasParams } from '$lib/stores/boardStore';
    import { allBrushes } from '$lib/stores/brushStore';
    import BrushStudioDialog from '$lib/components/dialogs/BrushStudioDialog.svelte';
    import {
        MAX_ERASE_DURATION_MS,
        MAX_SCALE,
        MIN_ERASE_DURATION_MS,
        MIN_SCALE,
        STROKE_COLORS
    } from '$lib/andiamo2/parameters';
    import { languageStore } from '$lib/stores/languageStore';
    import FloatingOption from '$lib/components/canvas/FloatingOption.svelte';
    import LayersIcon from '$lib/components/icons/LayersIcon.svelte';
    import SpeedIcon from '$lib/components/icons/SpeedIcon.svelte';
    import { onDestroy, onMount } from 'svelte';

    let minSize = MIN_SCALE;
    let maxSize = MAX_SCALE;

    let maxSpeed = 8;
    let minSpeed = 0.5;
    let speedInputValue;
    let deletePressed = false;
    let deletePressedTimeout;
    let layerFloatingOption;
    let brushFloatingOption;
    let modeFloatingOption;
    let colorFloatingOption;
    let brushStudioOpen = false;

    const colors = STROKE_COLORS;
    const _layers = [0, 1, 2, 3];

    onMount(() => {
        speedInputValue = durationToSpeed($canvasParams.eraseDuration);
    });

    onDestroy(() => {
        clearTimeout(deletePressedTimeout);
    });

    function deleteSelectedLayer() {
        $boardActions.deleteLayer?.($canvasParams.layer);
    }

    function showDeletePressed() {
        clearTimeout(deletePressedTimeout);
        deletePressed = true;
    }

    function hideDeletePressed() {
        clearTimeout(deletePressedTimeout);
        deletePressedTimeout = setTimeout(() => {
            deletePressed = false;
        }, 600);
    }

    function speedToDuration(speed) {
        return Math.round(map(speed, minSpeed, maxSpeed, MAX_ERASE_DURATION_MS, MIN_ERASE_DURATION_MS));
    }

    function durationToSpeed(durationMs) {
        return map(durationMs, MAX_ERASE_DURATION_MS, MIN_ERASE_DURATION_MS, minSpeed, maxSpeed);
    }

    const map = (value, x1, y1, x2, y2) => (value - x1) * (y2 - x2) / (y1 - x1) + x2;

    function setColor(color) {
        $canvasParams.color = color;
        colorFloatingOption?.closeOptions();
    }

    function setLayer(layer) {
        if ($canvasParams.joiningActive && layer !== $canvasParams.layer) {
            $boardActions.closeJoinedStroke?.();
        }
        $canvasParams.layer = layer;
        layerFloatingOption?.closeOptions();
    }

    function setBrush(brushId) {
        if ($canvasParams.joiningActive && brushId !== $canvasParams.brushId) {
            $boardActions.closeJoinedStroke?.();
        }
        $canvasParams.brushId = brushId;
        brushFloatingOption?.closeOptions();
    }

    function openBrushStudio() {
        brushFloatingOption?.closeOptions();
        brushStudioOpen = true;
    }

    function setMode(mode) {
        if (mode === 'loop') {
            $canvasParams.looping = true;
            $canvasParams.singleShot = false;
            $canvasParams.fixed = false;
        } else if (mode === 'single') {
            $canvasParams.looping = false;
            $canvasParams.singleShot = true;
            $canvasParams.fixed = false;
        } else if (mode === 'fixed') {
            $canvasParams.looping = false;
            $canvasParams.singleShot = false;
            $canvasParams.fixed = true;
        }
    }

    function toggleJoining() {
        if ($canvasParams.grouping) {
            $canvasParams.grouping = false;
            $boardActions.closeJoinedStroke?.();
        } else {
            $canvasParams.grouping = true;
        }
    }

    $: isEs = $languageStore === 'es';
    $: currentColorObj = colors.find((c) => JSON.stringify(c.rgb) === JSON.stringify($canvasParams.color)) || colors[0];
    $: activeMode = $canvasParams.looping ? 'loop' : ($canvasParams.singleShot ? 'single' : 'fixed');
</script>

<div class="bottom-bar">
    <div class="floating-controls">
        <FloatingOption bind:this={layerFloatingOption}>
            <div slot="optionSelector">
                <div class="layers-selector">
                    {#each _layers as layer}
                        <div class="layer-line">
                            <div
                                class="layer-button"
                                style={`background-color:${$canvasParams.layer == layer ? '#45ff4d59' : '#45454d91'}`}
                                on:click={() => setLayer(layer)}
                            >
                                <svg viewBox="187.6805 115.4854 102.155 46.7506" width="40" height="19">
                                <g id="g-4" transform="matrix(1, 0, 0, 1, -302.90844726562506, -708)">
                                    <path id="path-7" style="fill: none; fill-opacity: 1; stroke: rgb(32, 32, 32); stroke-width: 4.735; stroke-linecap: butt; stroke-linejoin: bevel; stroke-miterlimit: 10; stroke-dasharray: none; stroke-opacity: 1;" d="M 592.744 847.073 L 541.666 870.236 L 490.589 847.073"></path>
                                    <path d="m 541.69918,866.34295 -45.79625,-21.42875 45.79625,-21.42875 45.795,21.42875 -45.795,21.42875 z"
                                    style={`fill:${$canvasParams.layer == layer ? '#00FF00' : '#202020'};fill-opacity:1;stroke:${$canvasParams.layer == layer ? '#00FF00' : '#696969'};stroke-width:3.75;stroke-linecap:butt;stroke-linejoin:miter;stroke-miterlimit:10;stroke-dasharray:none;stroke-opacity:1`}
                                    id="path-8"></path>
                                </g>
                                </svg>
                                <span>
                                    {isEs ? 'Capa' : 'Layer'} {layer + 1}
                                </span>
                            </div>
                        </div>
                    {/each}
                </div>
            </div>
            <div slot="selectedOption">
                <div class="selected-layer">
                    <LayersIcon active={$canvasParams.layer}></LayersIcon>
                </div>
            </div>
        </FloatingOption>

        <div class="floating-opt-wrapper delete-layer-wrapper">
            <button
                class="floating-opt delete-layer-button"
                class:active={deletePressed}
                type="button"
                aria-label="Delete selected layer"
                on:pointerdown={showDeletePressed}
                on:pointerup={hideDeletePressed}
                on:pointerleave={hideDeletePressed}
                on:click={deleteSelectedLayer}
            >
                <img src={deletePressed ? trashPressed : trash} alt="delete-layer"/>
            </button>
        </div>

        <FloatingOption bind:this={brushFloatingOption}>
            <div slot="optionSelector">
                <div class="brushes-selector" transition:fade={{ delay: 40, duration: 150 }}>
                    <div class="drawer-title">{isEs ? 'Pinceles' : 'Brushes'}</div>
                    <div class="brushes-grid">
                        {#each $allBrushes as brush}
                            <button
                                type="button"
                                class="brush-option"
                                class:active={$canvasParams.brushId === brush.id}
                                on:click={() => setBrush(brush.id)}
                                title={isEs ? brush.descripcion : brush.descripcionEn}
                            >
                                <span class="brush-name">{isEs ? brush.nombre : brush.nombreEn}</span>
                                <span class="brush-key">
                                    {#if brush.source === 'local'}
                                        Local
                                    {:else if brush.source === 'community'}
                                        ★
                                    {:else}
                                        {brush.teclas[0] || ''}
                                    {/if}
                                </span>
                            </button>
                        {/each}
                    </div>
                    <button type="button" class="create-brush-btn" on:click={openBrushStudio}>
                        {isEs ? '+ Crear / Probar pincel (IA)' : '+ Create / Test brush (AI)'}
                    </button>
                </div>
            </div>
            <div slot="selectedOption">
                <div class="selected-brush">
                    <BrushIcon />
                </div>
            </div>
        </FloatingOption>

        <FloatingOption bind:this={modeFloatingOption}>
            <div slot="optionSelector">
                <div class="mode-selector" transition:fade={{ delay: 40, duration: 150 }}>
                    <div class="drawer-title">{isEs ? 'Modo de trazo' : 'Stroke mode'}</div>
                    <button
                        type="button"
                        class="mode-btn"
                        class:active={activeMode === 'loop'}
                        on:click={() => setMode('loop')}
                    >
                        <span>{isEs ? 'Repetir (bucle)' : 'Loop'}</span>
                    </button>
                    <button
                        type="button"
                        class="mode-btn"
                        class:active={activeMode === 'single'}
                        on:click={() => setMode('single')}
                    >
                        <span>{isEs ? '1 vez (auto-borrado)' : 'One-shot'}</span>
                    </button>
                    <button
                        type="button"
                        class="mode-btn"
                        class:active={activeMode === 'fixed'}
                        on:click={() => setMode('fixed')}
                    >
                        <span>{isEs ? 'Fijo' : 'Fixed'}</span>
                    </button>
                    <div class="mode-divider"></div>
                    <button
                        type="button"
                        class="mode-btn join-btn"
                        class:active={$canvasParams.grouping}
                        on:click={toggleJoining}
                    >
                        <span>{isEs ? 'Unir trazos (Tab)' : 'Join strokes (Tab)'}</span>
                    </button>
                </div>
            </div>
            <div slot="selectedOption">
                <div class="selected-loop">
                    {#if $canvasParams.looping}
                        <LoopIcon></LoopIcon>
                    {:else}
                        <NoloopIcon></NoloopIcon>
                    {/if}
                </div>
            </div>
        </FloatingOption>

        <FloatingOption>
            <div slot="optionSelector">
                <div class="range-slider vertical">
                    <input
                        bind:value={speedInputValue}
                        on:input={() => $canvasParams.eraseDuration = speedToDuration(speedInputValue)}
                        class="input-range"
                        orient="vertical"
                        type="range"
                        step="0.1"
                        min="{minSpeed}"
                        max="{maxSpeed}"
                    >
                </div>
                <div class="range-slider horizontal">
                    <input
                        bind:value={speedInputValue}
                        on:input={() => $canvasParams.eraseDuration = speedToDuration(speedInputValue)}
                        class="input-range"
                        orient="horizontal"
                        type="range"
                        step="0.1"
                        min="{minSpeed}"
                        max="{maxSpeed}"
                    >
                </div>
            </div>
            <div slot="selectedOption">
                <div class={`selected-speed ${$canvasParams.fixed ? 'fixed' : ''}`}>
                    <SpeedIcon speed={durationToSpeed($canvasParams.eraseDuration)} minSpeed="{minSpeed}" maxSpeed="{maxSpeed}"></SpeedIcon>
                </div>
            </div>
        </FloatingOption>

        <FloatingOption>
            <div slot="optionSelector">
                <div class="range-slider vertical">
                    <input bind:value={$canvasParams.scale} class="input-range" orient="vertical" type="range" step="0.1" min="{minSize}" max="{maxSize}">
                </div>
                <div class="range-slider horizontal">
                    <input bind:value={$canvasParams.scale} class="input-range" orient="horizontal" type="range" step="0.1" min="{minSize}" max="{maxSize}">
                </div>
            </div>
            <div slot="selectedOption">
                <div class="selected-size"
                    style={`
                        width: ${map($canvasParams.scale, minSize, maxSize, 15, 95)}%;
                        height: ${map($canvasParams.scale, minSize, maxSize, 15, 95)}%;`
                    }
                />
            </div>
        </FloatingOption>

        <FloatingOption bind:this={colorFloatingOption}>
            <div slot="optionSelector">
                <div class="color-options" transition:fade={{ delay: 100, duration: 200 }}>
                    {#each colors as color}
                        <div class="floating-opt color-opt" on:click={() => setColor(color.rgb)}>
                            <div class="selected-color" style="background-color: {color.css};"></div>
                        </div>
                    {/each}
                </div>
            </div>
            <div slot="selectedOption">
                <div class="selected-color" style={`background-color: ${currentColorObj.css}`}/>
            </div>
        </FloatingOption>
    </div>
</div>

<BrushStudioDialog bind:showDialog={brushStudioOpen} />

<style lang="scss">
    .bottom-bar{
        display: flex;
        flex-direction: row;
        position: fixed;
        bottom: 0;
        width: 100%;
        justify-content: center;
        align-items: end;
    }

    .floating-controls{
        display: flex;
        flex-direction: row;
        align-items: end;
        justify-content: center;
        position: relative;
        flex-wrap: nowrap;
    }
    .selected-layer,.selected-speed,.selected-loop,.selected-brush{
        display: flex;
        margin: auto;
    }
    .delete-layer-button img{
        width: 35px;
        height: 35px;
        margin: auto;
    }
    .delete-layer-button.active img{
        transform: rotate(-8deg);
    }
    .delete-layer-button{
        appearance: none;
        box-sizing: content-box;
        justify-content: center;
        align-items: center;
    }
    .selected-color{
        width: 90%;
        margin: auto;
        height: 90%;
        border-radius: 100%;
    }
    .selected-size{
        background-color: rgb(176, 176, 176);
        margin: auto;
        align-self: center;
        width: 100%;
        height: 100%;
        border-radius: 100%;
    }

    /* Drawers */
    .drawer-title {
        color: #9aa4b2;
        font-family: monospace;
        font-size: 0.72rem;
        letter-spacing: 0.06em;
        margin-bottom: 6px;
        text-transform: uppercase;
    }

    .brushes-selector,
    .mode-selector {
        position: fixed;
        bottom: 70px;
        left: 50%;
        transform: translateX(-50%);
        background-color: #212125;
        border: 0.5px solid rgba(128, 128, 128, 0.634);
        border-radius: 12px;
        padding: 10px;
        z-index: 150;
    }

    .brushes-grid {
        display: grid;
        grid-template-columns: repeat(3, minmax(86px, 1fr));
        gap: 6px;
    }

    .brush-option,
    .mode-btn {
        align-items: center;
        background-color: #45454d91;
        border: 1px solid transparent;
        border-radius: 8px;
        color: #f3f5f8;
        cursor: pointer;
        display: flex;
        font-family: monospace;
        font-size: 0.82rem;
        justify-content: space-between;
        padding: 8px 10px;
        gap: 6px;
    }

    .brush-option.active,
    .mode-btn.active {
        background-color: #45ff4d59;
        border-color: #00ff66;
    }

    .brush-key {
        color: #9aa4b2;
        font-size: 0.72rem;
    }

    .create-brush-btn {
        background: rgba(0, 255, 102, 0.14);
        border: 1px dashed rgba(0, 255, 102, 0.55);
        border-radius: 8px;
        color: #b9ffcf;
        cursor: pointer;
        font-family: monospace;
        font-size: 0.8rem;
        margin-top: 8px;
        padding: 8px 10px;
        width: 100%;
    }

    .create-brush-btn:hover {
        background: rgba(0, 255, 102, 0.24);
    }

    .mode-selector {
        display: flex;
        flex-direction: column;
        gap: 6px;
        min-width: 195px;
    }

    .mode-divider {
        background: rgba(255, 255, 255, 0.14);
        height: 1px;
        margin: 2px 0;
    }

    .join-btn.active {
        background-color: rgba(43, 158, 179, 0.45);
        border-color: #3ec6e0;
    }

    /* Slider */
    .range-slider{
        background-color: #212125;
        border-radius: 20px;
        display: flex;
        margin:8px;
        padding: 20px 0;
        border: 0.5px solid rgba(128, 128, 128, 0.634);
    }
    .range-slider.vertical{
        display: flex;
    }
    .range-slider.horizontal{
        display: none;
    }
    .input-range {
        height: 250px;
        width: 100%;
        accent-color: #00ff00;
        -webkit-appearance: slider-vertical;
    }

    input[type="range"]::-webkit-slider-thumb {
        box-shadow: 0 0 4px 0 #00ff00;
        border-radius: 100%;
    }

    input[type="range"]::-webkit-slider-runnable-track  {
        -webkit-appearance: none;
        box-shadow: none;
        border: none;
        background: transparent;
    }

    /* Layers */
    .layers-selector{
        position: absolute;
        bottom: 75px;
        background-color: #212125;
        display: flex;
        flex-direction: column;
        padding: 8px;
        border-radius: 12px;
        margin-left: 8px;
    }
    .layer-line{
        display: flex;
        align-items: center;
        padding:4px;
    }
    .layer-button{
        display: flex;
        flex-direction: row;
        align-items: center;
        background-color: #45454d91;
        border-radius: 6px;
        padding-left: 8px;
        inline-size: max-content;
        cursor: pointer;
    }
    .layer-button span{
        font-family: monospace;
        display: block;
        padding: 14px;
    }
    :global(.fixed svg){
        fill:  rgb(176, 176, 176) !important;
    }

    .color-opt {
        margin: 4px 8px;
    }

    @media (max-width: 540px) {
        :global(.floating-opt) {
            width: 38px !important;
            height: 38px !important;
            margin: 4px !important;
        }
    }

    @media (min-width: 768px){
        .bottom-bar{
            display: flex;
            flex-direction: column-reverse;
            position: fixed;
            width: auto;
            top: 80px;
            bottom: auto;
            left: 0;
            justify-content: start;
            align-items: start;
        }
        .color-opt {
            margin: 8px 4px;
        }
        .floating-controls{
            flex-direction: column-reverse;
            align-items: start;
            justify-content: start;
        }
        .delete-layer-wrapper{
            order: -1;
        }
        .color-options{
            display: flex;
            flex-direction: row;
            width: fit-content;
            position: absolute;
            left: 70px;
        }
        .floating-opt{
            display: flex;
            flex-direction: row-reverse;
            justify-content: start;
        }
        .input-range {
            appearance:auto;
            height: 15px;
            margin: 0 16px;
        }
        .range-slider.horizontal{
            display: flex;
        }
        .range-slider.vertical{
            display: none;
        }
        .range-slider{
            position: absolute;
            left: 70px;
            height: 15px;
            width: 350px;
        }
        .layers-selector,
        .brushes-selector,
        .mode-selector{
            position: absolute;
            left: calc(100% + 8px);
            top: 50%;
            transform: translateY(-50%);
            width: max-content;
            bottom: auto;
            margin-left: 0;
        }
    }
</style>

