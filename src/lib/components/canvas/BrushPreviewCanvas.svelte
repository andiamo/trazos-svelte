<div class="preview-shell">
  <div class="preview-canvas-host" bind:this={host}>
    <P5 {sketch} />
  </div>
  {#if compileError}
    <p class="preview-error">{compileError}</p>
  {/if}
  {#if interactive}
    <div class="preview-toolbar">
      <button type="button" class="mini-btn" on:click={resetToSample}>
        {isEs ? 'Ver bucle de muestra (Unir)' : 'Show sample loop (Join)'}
      </button>
      <button type="button" class="mini-btn" on:click={clearStrokes}>
        {isEs ? 'Limpiar' : 'Clear'}
      </button>
    </div>
  {/if}
</div>

<script>
  import P5 from 'p5-svelte';
  import { onDestroy } from 'svelte';
  import { compileCustomBrushClass } from '$lib/andiamo2/customBrushes';
  import { crearToque, Toque, Trazo } from '$lib/andiamo2/trazos';
  import { languageStore } from '$lib/stores/languageStore';

  export let code = '';
  export let escala = 1.2;
  export let color = [0, 255, 110];
  export let width = 340;
  export let height = 190;
  export let interactive = true;

  let host;
  let _p5 = null;
  let _canvas = null;
  let compiledProto = null;
  let compileError = '';
  let previewTrazos = [];
  let activeTrazo = null;
  let useSample = true;

  $: isEs = $languageStore === 'es';
  $: updateCompiledBrush(code);

  function updateCompiledBrush(source) {
    if (!source || !source.trim()) {
      compiledProto = null;
      compileError = '';
      return;
    }
    const res = compileCustomBrushClass(source, {
      id: 'preview-brush',
      nombre: 'Preview'
    });
    if (res.ok) {
      compiledProto = res.proto;
      compileError = '';
      rebuildSampleTrazo();
    } else {
      compiledProto = null;
      compileError = res.error;
    }
  }

  function buildSampleTrazo(nowMs) {
    if (!compiledProto) return null;
    const trazo = new Trazo({
      capaIndex: 0,
      pincel: compiledProto.nuevoPincel(),
      tinta: color,
      factorOpacidad: 1,
      factorEscala: escala,
      repetir: true,
      duracionBorrado: 1200,
      tiempoComienzo: nowMs
    });

    // Sub-trazo 1: onda suave
    const steps = 28;
    for (let i = 0; i <= steps; i++) {
      const f = i / steps;
      const x = 36 + f * (width - 110);
      const y = height * 0.55 + Math.sin(f * Math.PI * 2.2) * (height * 0.24);
      const px = i === 0 ? x : 36 + ((i - 1) / steps) * (width - 110);
      const py = i === 0 ? y : height * 0.55 + Math.sin(((i - 1) / steps) * Math.PI * 2.2) * (height * 0.24);
      const p = Math.hypot(x - px, y - py);
      trazo.agregarUnToque(new Toque(x, y, p, i * 35, i === 0, i === steps));
    }

    // Pausa real + Sub-trazo 2 (prueba Unir)
    const baseT = 1350;
    for (let i = 0; i <= 10; i++) {
      const f = i / 10;
      const x = width - 64 + Math.cos(f * Math.PI * 1.5) * 18;
      const y = height * 0.35 + Math.sin(f * Math.PI * 1.5) * 18;
      const p = i === 0 ? 0 : 8;
      trazo.agregarUnToque(new Toque(x, y, p, baseT + i * 35, i === 0, i === 10));
    }

    trazo.cerrate(false, 1200);
    return trazo;
  }

  function rebuildSampleTrazo() {
    if (!_p5 || !useSample) return;
    const sample = buildSampleTrazo(_p5.millis());
    previewTrazos = sample ? [sample] : [];
  }

  export function resetToSample() {
    useSample = true;
    activeTrazo = null;
    rebuildSampleTrazo();
  }

  export function clearStrokes() {
    useSample = false;
    activeTrazo = null;
    previewTrazos = [];
  }

  const sketch = (p5) => {
    _p5 = p5;

    p5.setup = () => {
      _canvas = p5.createCanvas(width, height);
      if (useSample) {
        rebuildSampleTrazo();
      }
    };

    p5.draw = () => {
      p5.background(14, 16, 22);
      const nowMs = p5.millis();

      for (let i = previewTrazos.length - 1; i >= 0; i--) {
        const trazo = previewTrazos[i];
        trazo.factorEscala = escala;
        trazo.dibujate(p5, 1, nowMs);
        if (trazo.removido) {
          previewTrazos.splice(i, 1);
        }
      }

      if (activeTrazo) {
        activeTrazo.factorEscala = escala;
        activeTrazo.dibujate(p5, 1, nowMs);
      }
    };

    if (interactive) {
      p5.mousePressed = (event) => {
        if (!compiledProto || !_canvas?.elt || event?.target !== _canvas.elt) return;
        if (useSample) {
          useSample = false;
          previewTrazos = [];
        }
        const nowMs = p5.millis();
        activeTrazo = new Trazo({
          capaIndex: 0,
          pincel: compiledProto.nuevoPincel(),
          tinta: color,
          factorOpacidad: 1,
          factorEscala: escala,
          repetir: true,
          duracionBorrado: 1200,
          tiempoComienzo: nowMs
        });
        activeTrazo.agregarUnToque(crearToque(p5.mouseX, p5.mouseY, p5.mouseX, p5.mouseY, 0, true));
      };

      p5.mouseDragged = () => {
        if (!activeTrazo) return;
        const tRel = Math.max(0, Math.round(p5.millis() - activeTrazo.tiempoComienzo));
        activeTrazo.agregarUnToque(crearToque(p5.mouseX, p5.mouseY, p5.pmouseX, p5.pmouseY, tRel, false));
        return false;
      };

      p5.mouseReleased = () => {
        if (!activeTrazo) return;
        const tRel = Math.max(0, Math.round(p5.millis() - activeTrazo.tiempoComienzo));
        activeTrazo.agregarUnToque(crearToque(p5.mouseX, p5.mouseY, p5.pmouseX, p5.pmouseY, tRel, false));
        activeTrazo.cerrate(false, 1200);
        previewTrazos = [...previewTrazos, activeTrazo];
        activeTrazo = null;
      };
    }
  };

  onDestroy(() => {
    _p5?.remove();
  });
</script>

<style>
  .preview-shell {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .preview-canvas-host {
    border: 1px solid rgba(255, 255, 255, 0.16);
    border-radius: 8px;
    overflow: hidden;
    width: fit-content;
    background: #0e1016;
  }

  .preview-canvas-host :global(canvas) {
    display: block;
    cursor: crosshair;
  }

  .preview-error {
    color: #ff7b7b;
    font-family: monospace;
    font-size: 0.8rem;
    margin: 0;
  }

  .preview-toolbar {
    display: flex;
    gap: 8px;
  }

  .mini-btn {
    background: #2c313d;
    border: 1px solid rgba(255, 255, 255, 0.18);
    border-radius: 6px;
    color: #e6ebf2;
    cursor: pointer;
    font-family: monospace;
    font-size: 0.76rem;
    padding: 5px 10px;
  }

  .mini-btn:hover {
    background: #3a4050;
  }
</style>
