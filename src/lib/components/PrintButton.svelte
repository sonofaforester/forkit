<script lang="ts">
  import { FileDown, Printer } from '@lucide/svelte';
  import { onDestroy } from 'svelte';
  import { downloadFile } from '$lib/client/download';

  let { label, getSource, filename, disabled = false }: { label: string; getSource: () => HTMLElement | undefined; filename: string; disabled?: boolean } = $props();
  let hint = $state('');
  let issue = $state('');
  let preparing = $state(false);
  let prepared = $state<{ file: File; contents: string }>();
  let closed = false;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const shareAvailable = $derived(Boolean(prepared && typeof navigator.share === 'function' && navigator.canShare?.({ files: [prepared.file] })));

  function cancelHint() {
    clearTimeout(timeout);
    hint = '';
  }

  function print() {
    cancelHint();
    if (window.matchMedia('(display-mode: standalone)').matches) {
      timeout = setTimeout(() => { hint = 'If the print sheet did not open, prepare a PDF to share or save.'; }, 1000);
    }
    window.print();
  }

  async function prepare(source: HTMLElement | undefined) {
    if (!source || preparing) return;
    const snapshot = source.cloneNode(true) as HTMLElement;
    prepared = undefined;
    issue = '';
    preparing = true;
    try {
      const { createPrintablePdf } = await import('$lib/client/print-pdf');
      const file = await createPrintablePdf(snapshot, filename);
      if (!closed) prepared = { file, contents: snapshot.innerHTML };
    } catch {
      issue = 'The PDF could not be prepared. Try again or use Print.';
    } finally {
      preparing = false;
    }
  }

  async function usePdf(share: boolean) {
    const source = getSource();
    if (!prepared || prepared.contents !== source?.innerHTML) {
      await prepare(source);
      return;
    }
    issue = '';
    const { file } = prepared;
    if (!share) { downloadFile(file.name, file); return; }
    try { await navigator.share({ files: [file] }); }
    catch (cause) {
      if (!(cause instanceof DOMException) || cause.name !== 'AbortError') issue = 'Sharing is unavailable. Use Download PDF to save the file.';
    }
  }

  onDestroy(() => { closed = true; clearTimeout(timeout); });
</script>

<svelte:window onbeforeprint={cancelHint} />
<button class="secondary small" disabled={disabled} onclick={print}><Printer size={16} /> {label}</button>
<button class="secondary small" disabled={disabled || preparing} onclick={() => usePdf(shareAvailable)}>
  <FileDown size={16} />{preparing ? 'Preparing PDF…' : prepared ? shareAvailable ? 'Share PDF' : 'Download PDF' : 'Prepare PDF'}
</button>
{#if prepared && shareAvailable}<button class="secondary small" disabled={disabled} onclick={() => usePdf(false)}>Download PDF</button>{/if}
{#if hint}<small role="status">{hint}</small>{/if}
{#if issue}<small role="alert">{issue}</small>{/if}
