<script lang="ts">
  import { Camera, Images, X } from '@lucide/svelte';
  import { onDestroy } from 'svelte';
  import { api } from '$lib/client/requests';
  import { encodeRecipeScanPhotos, validateRecipePhotos } from '$lib/client/recipe-scan-image';
  import { recipeFromText } from '$lib/domain/recipe-text';
  import type { RecipeContent } from '$lib/domain/model';

  let { gemini, review }: { gemini: boolean; review: (recipe: RecipeContent, unreadable?: boolean) => void } = $props();
  let camera: HTMLInputElement;
  let library: HTMLInputElement;
  let files = $state<File[]>([]);
  let approved = $state(false);
  let scannedText = $state('');
  let status = $state('');
  let issue = $state('');
  let operation = $state<AbortController>();
  onDestroy(() => operation?.abort());

  function select(event: Event, append: boolean) {
    const input = event.currentTarget as HTMLInputElement;
    const selected = Array.from(input.files ?? []);
    input.value = '';
    if (!selected.length) return;
    const next = append ? [...files, ...selected] : selected;
    try {
      validateRecipePhotos(next);
      files = next;
      issue = ''; scannedText = ''; approved = false;
    } catch (cause) { issue = (cause as Error).message; }
  }

  function remove(index: number) {
    files = files.filter((_, position) => position !== index);
    issue = ''; scannedText = ''; approved = false;
  }

  async function read(remote: boolean) {
    if (!files.length || operation || (remote && (!gemini || !approved))) return;
    const controller = new AbortController();
    operation = controller;
    issue = ''; scannedText = '';
    try {
      if (remote) {
        status = 'Preparing your photos…';
        const photos = await encodeRecipeScanPhotos(files, controller.signal);
        status = 'Gemini is reading the recipe…';
        const result = await api<{ recipe: RecipeContent; unreadable: boolean }>('/api/recipe-scan', 'POST', { photos, consent: true }, controller.signal);
        if (!controller.signal.aborted) review(result.recipe, result.unreadable);
      } else {
        const { recognizePhotos } = await import('$lib/client/recipe-ocr');
        const text = await recognizePhotos(files, (progress) => { status = progress; }, controller.signal);
        if (!controller.signal.aborted) scannedText = text;
      }
    } catch (cause) {
      if (!controller.signal.aborted) issue = cause instanceof Error ? cause.message : 'The photos could not be read.';
    } finally { status = ''; operation = undefined; }
  }
</script>

<div class="stack">
  <p>Take or choose up to three photos of the same recipe. Keep the pages in order.</p>
  <div class="controls">
    <input hidden bind:this={camera} type="file" accept="image/*" capture="environment" onchange={(event) => select(event, true)} />
    <input hidden bind:this={library} type="file" accept="image/*" multiple onchange={(event) => select(event, false)} />
    <button class="primary" disabled={!!operation || files.length === 3} onclick={() => camera.click()}><Camera size={18} /> Take photo</button>
    <button class="secondary" disabled={!!operation} onclick={() => library.click()}><Images size={18} /> Choose photos</button>
  </div>
  {#if files.length}
    <ol class="scan-photos" aria-label="Recipe photo order">
      {#each files as file, index}
        <li><span>{file.name}</span><button class="icon-button" disabled={!!operation} aria-label={`Remove photo ${index + 1}`} onclick={() => remove(index)}><X size={17} /></button></li>
      {/each}
    </ol>
    {#if gemini}
      <div class="editor-options stack">
        <p class="scan-consent">Gemini sends the selected photos to Google. Google may review them and use them to improve its services. Leave out personal or sensitive information. <a href="https://aistudio.google.com/docs/terms#data-use-unpaid" target="_blank" rel="noreferrer">Google’s data terms</a></p>
        <label class="check-label touch-check"><input type="checkbox" bind:checked={approved} disabled={!!operation} /> I’m 18 or older and can share these photos with Google.</label>
        <button class="primary" disabled={!approved || !!operation} onclick={() => read(true)}>Read with Gemini</button>
      </div>
    {/if}
    <button class="secondary" disabled={!!operation} onclick={() => read(false)}>Read on this device</button>
  {/if}
  {#if status}<p role="status">{status}</p>{/if}
  {#if issue}<p class="notice" role="alert">{issue}</p>{/if}
  {#if scannedText}
    <label>Scanned recipe text<textarea rows="6" bind:value={scannedText}></textarea></label>
    <button class="primary" disabled={!!operation || !scannedText.trim()} onclick={() => review(recipeFromText(scannedText))}>Review recipe draft</button>
  {/if}
</div>

<style>
  .scan-photos { margin: 0; padding-inline-start: 1.35rem; }
  .scan-photos li { padding-inline-start: .3rem; }
  .scan-photos li > span { display: inline-block; max-width: calc(100% - 3.5rem); vertical-align: middle; overflow-wrap: anywhere; }
  .scan-photos li > button { margin-inline-start: .4rem; }
  .scan-consent { font-size: .9rem; }
</style>
