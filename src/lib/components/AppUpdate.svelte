<script lang="ts">
  import { onMount } from 'svelte';

  let { disabled = false }: { disabled?: boolean } = $props();
  let waiting = $state<ServiceWorker | null>(null);
  let applying = $state(false);
  let issue = $state('');
  let port: MessagePort | undefined;
  let timer: number | undefined;

  function clearReply() {
    port?.close();
    window.clearTimeout(timer);
  }

  function applyUpdate() {
    if (!waiting || applying || disabled) return;
    applying = true;
    issue = '';
    const channel = new MessageChannel();
    port = channel.port1;
    const retry = () => { applying = false; issue = 'The update could not start. Try again or reopen Fork It.'; clearReply(); };
    port.onmessage = ({ data }) => {
      if (data === 'applying') return;
      if (data === 'other-tabs') {
        applying = false;
        issue = 'Close the other Fork It tabs, then try again.';
        clearReply();
      } else retry();
    };
    timer = window.setTimeout(retry, 8000);
    try { waiting.postMessage({ type: 'fork-it-apply-update' }, [channel.port2]); }
    catch { channel.port2.close(); retry(); }
  }

  onMount(() => {
    const workers = navigator.serviceWorker;
    if (!workers) return;
    let mounted = true;
    let registration: ServiceWorkerRegistration | undefined;
    let candidate: ServiceWorker | null = null;

    const check = () => {
      waiting = registration?.waiting?.state === 'installed' ? registration.waiting : null;
    };
    const watch = () => {
      candidate?.removeEventListener('statechange', check);
      candidate = registration?.installing ?? registration?.waiting ?? null;
      candidate?.addEventListener('statechange', check);
      check();
    };
    const changed = () => {
      if (applying && workers.controller) {
        clearReply();
        window.location.reload();
      } else watch();
    };
    // The registration may finish after the page mounts on the first visit.
    void workers.ready.then((ready) => {
      if (!mounted) return;
      registration = ready;
      registration.addEventListener('updatefound', watch);
      watch();
    });
    workers.addEventListener('controllerchange', changed);
    return () => {
      mounted = false;
      candidate?.removeEventListener('statechange', check);
      registration?.removeEventListener('updatefound', watch);
      workers.removeEventListener('controllerchange', changed);
      clearReply();
    };
  });
</script>

{#if waiting || applying || issue}
  <div class="controls">
    {#if waiting || applying}
      <button class="secondary" disabled={disabled || applying} onclick={applyUpdate}>{applying ? 'Opening the update…' : 'Apply app update'}</button>
    {/if}
    {#if issue}<small role="status">{issue}</small>{/if}
  </div>
{/if}
