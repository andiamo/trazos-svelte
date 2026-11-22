<Dialog bind:open={showDialog} surface$style="width: min(92vw, 860px); max-width: 860px;">
  <Title>{isEs ? 'Estudio de Pinceles (Andiamo 2)' : 'Brush Studio (Andiamo 2)'}</Title>
  <Content>
    <div class="studio-tabs">
      <button
        type="button"
        class="tab-btn"
        class:active={activeTab === 'prompt'}
        on:click={() => (activeTab = 'prompt')}
      >
        {isEs ? '1. Asistente IA (Prompt)' : '1. AI Prompt Builder'}
      </button>
      <button
        type="button"
        class="tab-btn"
        class:active={activeTab === 'code'}
        on:click={() => (activeTab = 'code')}
      >
        {isEs ? '2. Código y Prueba en Vivo' : '2. Code & Live Test'}
      </button>
    </div>

    <div class="meta-row">
      <label class="field">
        <span>{isEs ? 'Nombre (máx. 24)' : 'Name (max 24)'}</span>
        <input bind:value={nombre} maxlength="24" placeholder={isEs ? 'Ej: Burbujas' : 'e.g. Bubbles'} />
      </label>
      <label class="field field-wide">
        <span>{isEs ? 'Descripción corta' : 'Short description'}</span>
        <input
          bind:value={descripcion}
          maxlength="120"
          placeholder={isEs ? 'Ej: Círculos que tiemblan suavemente' : 'e.g. Softly wobbling circles'}
        />
      </label>
      <label class="field">
        <span>{isEs ? 'Autor (opcional)' : 'Author (optional)'}</span>
        <input bind:value={author} maxlength="40" placeholder={isEs ? 'Tu nombre' : 'Your name'} />
      </label>
    </div>

    {#if activeTab === 'prompt'}
      <div class="prompt-grid">
        <div class="prompt-controls">
          <label class="field">
            <span>{isEs ? '¿Qué deja en el lienzo?' : 'What does it draw?'}</span>
            <select bind:value={trailMode}>
              <option value="trail">
                {isEs ? 'Toda la estela del trazo' : 'Full stroke trail'}
              </option>
              <option value="tip">
                {isEs ? 'Solo la punta en movimiento' : 'Moving tip/head only'}
              </option>
            </select>
          </label>

          <label class="field">
            <span>{isEs ? 'Reacción a la velocidad' : 'Speed reaction'}</span>
            <select bind:value={speedReaction}>
              <option value="none">{isEs ? 'Grosor uniforme' : 'Uniform size'}</option>
              <option value="thicker">{isEs ? 'Más rápido = más grande' : 'Faster = larger'}</option>
              <option value="thinner">{isEs ? 'Más rápido = más fino' : 'Faster = thinner'}</option>
            </select>
          </label>

          <label class="field">
            <span>{isEs ? 'Comportamiento del bucle' : 'Loop behavior'}</span>
            <select bind:value={afterRelease}>
              <option value="fade">{isEs ? 'Repite y se desvanece normal' : 'Loops & fades normally'}</option>
              <option value="continuous">{isEs ? 'Animación continua / orgánica' : 'Continuous / organic animation'}</option>
            </select>
          </label>

          <label class="field">
            <span>{isEs ? 'Describí tu idea visual' : 'Describe your visual idea'}</span>
            <textarea
              rows="4"
              bind:value={ideaDescription}
              placeholder={isEs
                ? 'Ej: quiero que parezca tiza granulada o chispas que giran suavemente...'
                : 'e.g. looks like grainy chalk or gently rotating sparks...'}
            />
          </label>
        </div>

        <div class="prompt-output">
          <div class="prompt-header">
            <span>{isEs ? 'Prompt listo para copiar a tu IA favorita' : 'Ready-to-copy prompt for any AI assistant'}</span>
            <button type="button" class="action-btn primary" on:click={copyPrompt}>
              {isEs ? 'Copiar prompt' : 'Copy prompt'}
            </button>
          </div>
          <textarea class="code-box" rows="12" readonly value={generatedPrompt}></textarea>
          <p class="hint">
            {isEs
              ? 'Pegá este prompt en ChatGPT, Claude o Copilot, copiá la clase resultante y probala en la pestaña "2. Código y Prueba en Vivo".'
              : 'Paste this prompt into ChatGPT, Claude, or Copilot, then paste the returned class in the "2. Code & Live Test" tab.'}
          </p>
        </div>
      </div>
    {:else}
      <div class="code-layout">
        <div class="code-column">
          {#if localDrafts.length > 0}
            <div class="drafts-bar">
              <span>{isEs ? 'Borradores locales:' : 'Local drafts:'}</span>
              {#each localDrafts as draft}
                <span class="draft-chip">
                  <button type="button" class="chip-load" on:click={() => loadDraft(draft)}>
                    {draft.nombre}
                  </button>
                  <button
                    type="button"
                    class="chip-del"
                    aria-label="Delete draft"
                    on:click={() => removeDraft(draft.id)}
                  >×</button>
                </span>
              {/each}
            </div>
          {/if}

          <textarea
            class="code-box"
            rows="14"
            bind:value={code}
            spellcheck="false"
          ></textarea>

          <div class="code-actions">
            <button type="button" class="action-btn" on:click={runValidation}>
              {isEs ? 'Validar (5 pruebas)' : 'Validate (5 checks)'}
            </button>
            <button type="button" class="action-btn" on:click={loadDefaultTemplate}>
              {isEs ? 'Cargar ejemplo' : 'Load example'}
            </button>
          </div>

          {#if validationResult}
            <div class={`checks-box ${validationResult.ok ? 'ok' : 'err'}`}>
              <strong>
                {validationResult.ok
                  ? (isEs ? '✓ Contrato válido (5/5 pruebas)' : '✓ Contract valid (5/5 checks)')
                  : `✗ ${validationResult.error}`}
              </strong>
              <ul>
                {#each validationResult.checks as check}
                  <li class:ok={check.ok} class:err={!check.ok}>
                    {check.ok ? '✓' : '✗'} {check.message}
                  </li>
                {/each}
              </ul>
            </div>
          {/if}
        </div>

        <div class="preview-column">
          <span class="preview-label">
            {isEs ? 'Vista previa en vivo (podés dibujar encima)' : 'Live preview (draw directly on canvas)'}
          </span>
          <BrushPreviewCanvas
            {code}
            escala={previewScale}
            color={$canvasParams.color}
            width={340}
            height={190}
            interactive={true}
          />
          <label class="scale-row">
            <span>{isEs ? 'Escala' : 'Scale'}: {Number(previewScale).toFixed(1)}x</span>
            <input type="range" min="0.2" max="4" step="0.1" bind:value={previewScale} />
          </label>
          {#if statusMessage}
            <p class="status-msg">{statusMessage}</p>
          {/if}
          {#if !$communityBrushesEnabled}
            <p class="hint">
              {isEs
                ? 'Modo sin base de datos (memory-off): podés usar tu pincel localmente; el envío a la comunidad requiere MongoDB.'
                : 'Database-off mode (memory-off): local brushes work, while community submission requires MongoDB.'}
            </p>
          {/if}
        </div>
      </div>
    {/if}
  </Content>

  <Actions>
    {#if activeTab === 'code'}
      <Button on:click={handleUseLocally}>
        <Label>{isEs ? 'Usar en mi tablero' : 'Use on my board'}</Label>
      </Button>
      <Button
        on:click={handleSubmitCommunity}
        disabled={!$communityBrushesEnabled || submitting}
      >
        <Label>
          {submitting
            ? (isEs ? 'Enviando...' : 'Submitting...')
            : (isEs ? 'Enviar a la comunidad' : 'Submit to community')}
        </Label>
      </Button>
    {/if}
    <Button on:click={() => (showDialog = false)}>
      <Label>{isEs ? 'Cerrar' : 'Close'}</Label>
    </Button>
  </Actions>
</Dialog>

<Snackbar bind:this={snackbar}>
  <Label>{snackbarText}</Label>
</Snackbar>

<script>
  import Dialog, { Actions, Content, Title } from '@smui/dialog';
  import Button, { Label } from '@smui/button';
  import Snackbar from '@smui/snackbar';
  import { onDestroy, onMount } from 'svelte';
  import BrushPreviewCanvas from '$lib/components/canvas/BrushPreviewCanvas.svelte';
  import { buildBrushPrompt } from '$lib/andiamo2/brushPrompt';
  import { DEFAULT_BRUSH_TEMPLATE, validateBrushContract } from '$lib/andiamo2/customBrushes';
  import {
    allBrushes,
    communityBrushesEnabled,
    deleteLocalBrush,
    saveLocalBrush,
    submitCommunityBrush
  } from '$lib/stores/brushStore';
  import { canvasParams, openModals } from '$lib/stores/boardStore';
  import { languageStore } from '$lib/stores/languageStore';
  import { canvasUsername } from '$lib/stores/usernameStore';

  export let showDialog = false;

  let activeTab = 'prompt';
  let nombre = 'Burbujas';
  let descripcion = 'Círculos orgánicos que acompañan el trazo';
  let author = '';
  let trailMode = 'trail';
  let speedReaction = 'none';
  let afterRelease = 'fade';
  let ideaDescription = '';
  let code = DEFAULT_BRUSH_TEMPLATE;
  let previewScale = 1.2;
  let editingLocalId = '';
  let validationResult = null;
  let statusMessage = '';
  let submitting = false;
  let snackbar;
  let snackbarText = '';
  let modalTracked = false;

  onMount(() => {
    if ($canvasUsername && !author) {
      author = $canvasUsername;
    }
  });

  $: if (showDialog && !modalTracked) {
    modalTracked = true;
    $openModals = $openModals + 1;
  } else if (!showDialog && modalTracked) {
    modalTracked = false;
    $openModals = Math.max(0, $openModals - 1);
  }

  onDestroy(() => {
    if (modalTracked) {
      modalTracked = false;
      $openModals = Math.max(0, $openModals - 1);
    }
  });

  $: isEs = $languageStore === 'es';
  $: localDrafts = $allBrushes.filter((b) => b.source === 'local');
  $: generatedPrompt = buildBrushPrompt({
    lang: $languageStore,
    nombre,
    trailMode,
    speedReaction,
    afterRelease,
    description: ideaDescription || descripcion
  });

  function showToast(msg) {
    snackbarText = msg;
    snackbar?.open();
  }

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(generatedPrompt);
      showToast(isEs ? 'Prompt copiado al portapapeles' : 'Prompt copied to clipboard');
    } catch {
      showToast(isEs ? 'No se pudo copiar automáticamente' : 'Could not copy automatically');
    }
  }

  function loadDefaultTemplate() {
    editingLocalId = '';
    code = DEFAULT_BRUSH_TEMPLATE;
    validationResult = null;
    statusMessage = '';
  }

  function loadDraft(draft) {
    editingLocalId = draft.id;
    nombre = draft.nombre;
    descripcion = draft.descripcion;
    author = draft.author || author;
    code = draft.code;
    validationResult = null;
    statusMessage = '';
  }

  function removeDraft(id) {
    deleteLocalBrush(id);
    if (editingLocalId === id) editingLocalId = '';
    if ($canvasParams.brushId === id) {
      canvasParams.update((p) => ({ ...p, brushId: 'andiamo' }));
    }
  }

  function runValidation() {
    statusMessage = '';
    validationResult = validateBrushContract(code, {
      id: editingLocalId || 'preview-check',
      nombre,
      descripcion
    });
  }

  function handleUseLocally() {
    statusMessage = '';
    const res = saveLocalBrush({
      id: editingLocalId,
      nombre,
      descripcion,
      author,
      code
    });
    validationResult = { ok: res.ok, error: res.error, checks: res.checks || [] };
    if (res.ok && res.brush) {
      editingLocalId = res.brush.id;
      canvasParams.update((p) => ({ ...p, brushId: res.brush.id }));
      statusMessage = isEs
        ? `Pincel "${res.brush.nombre}" guardado y seleccionado localmente.`
        : `Brush "${res.brush.nombre}" saved and selected locally.`;
      showToast(statusMessage);
    }
  }

  async function handleSubmitCommunity() {
    if (!$communityBrushesEnabled || submitting) return;
    submitting = true;
    statusMessage = '';
    try {
      const res = await submitCommunityBrush({ nombre, descripcion, author, code });
      if (res.checks) {
        validationResult = { ok: res.ok, error: res.error, checks: res.checks };
      }
      if (res.ok) {
        statusMessage = isEs
          ? '¡Enviado! Quedó pendiente de aprobación en /admin.'
          : 'Submitted! Pending moderator approval in /admin.';
        showToast(statusMessage);
      } else {
        statusMessage = res.error || (isEs ? 'Error al enviar' : 'Submission failed');
      }
    } finally {
      submitting = false;
    }
  }
</script>

<style>
  .studio-tabs {
    display: flex;
    gap: 8px;
    margin-bottom: 12px;
  }

  .tab-btn {
    background: #272b36;
    border: 1px solid rgba(255, 255, 255, 0.14);
    border-radius: 8px;
    color: #cfd6e2;
    cursor: pointer;
    font-size: 0.85rem;
    padding: 8px 14px;
  }

  .tab-btn.active {
    background: #1f4f38;
    border-color: #00ff66;
    color: #ffffff;
  }

  .meta-row {
    display: grid;
    grid-template-columns: 1fr 1.6fr 1fr;
    gap: 10px;
    margin-bottom: 12px;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 0.8rem;
  }

  .field input,
  .field select,
  .field textarea,
  .code-box {
    background: #141720;
    border: 1px solid rgba(255, 255, 255, 0.18);
    border-radius: 6px;
    color: #eef2f7;
    font-family: inherit;
    font-size: 0.84rem;
    padding: 7px 9px;
  }

  .code-box {
    font-family: monospace;
    font-size: 0.78rem;
    line-height: 1.4;
    width: 100%;
    box-sizing: border-box;
    resize: vertical;
  }

  .prompt-grid {
    display: grid;
    grid-template-columns: 1fr 1.3fr;
    gap: 14px;
  }

  .prompt-controls {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .prompt-output {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .prompt-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 0.82rem;
    gap: 8px;
  }

  .code-layout {
    display: grid;
    grid-template-columns: 1.25fr 350px;
    gap: 14px;
  }

  .code-column,
  .preview-column {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .drafts-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    font-size: 0.78rem;
  }

  .draft-chip {
    display: inline-flex;
    align-items: center;
    background: #282d3a;
    border-radius: 6px;
    overflow: hidden;
  }

  .chip-load,
  .chip-del {
    background: transparent;
    border: 0;
    color: #e5ebf3;
    cursor: pointer;
    font-size: 0.76rem;
    padding: 4px 7px;
  }

  .chip-del {
    color: #ff9c9c;
  }

  .code-actions {
    display: flex;
    gap: 8px;
  }

  .action-btn {
    background: #2b3140;
    border: 1px solid rgba(255, 255, 255, 0.2);
    border-radius: 6px;
    color: #f0f4f8;
    cursor: pointer;
    font-size: 0.8rem;
    padding: 6px 12px;
  }

  .action-btn.primary {
    background: #1f5c3f;
    border-color: #00ff66;
  }

  .checks-box {
    border-radius: 8px;
    font-size: 0.78rem;
    padding: 8px 10px;
  }

  .checks-box.ok {
    background: rgba(0, 255, 102, 0.1);
    border: 1px solid rgba(0, 255, 102, 0.4);
  }

  .checks-box.err {
    background: rgba(255, 90, 90, 0.12);
    border: 1px solid rgba(255, 90, 90, 0.45);
  }

  .checks-box ul {
    margin: 6px 0 0;
    padding-left: 16px;
  }

  .checks-box li.ok {
    color: #9ff7bd;
  }

  .checks-box li.err {
    color: #ffb2b2;
  }

  .preview-label {
    font-size: 0.8rem;
    color: #b7c0ce;
  }

  .scale-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 0.8rem;
    gap: 10px;
  }

  .scale-row input {
    accent-color: #00ff66;
    flex: 1;
  }

  .status-msg {
    color: #8df5b5;
    font-size: 0.8rem;
    margin: 0;
  }

  .hint {
    color: #9ba4b4;
    font-size: 0.76rem;
    margin: 0;
    line-height: 1.35;
  }

  @media (max-width: 780px) {
    .meta-row,
    .prompt-grid,
    .code-layout {
      grid-template-columns: 1fr;
    }
  }
</style>
