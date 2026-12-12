<script lang="ts">
  import { onMount } from 'svelte';

  let { kitchenSaved, storageAvailable }: { kitchenSaved: boolean; storageAvailable: boolean } = $props();
  let shell = $state<'waiting' | 'ready' | 'missing'>('waiting');

  onMount(() => {
    const worker = navigator.serviceWorker;
    if (!worker) { shell = 'missing'; return; }
    let port: MessagePort | undefined;
    let timeout: number | undefined;
    const clear = () => { port?.close(); window.clearTimeout(timeout); };
    const check = () => {
      clear();
      const controller = worker.controller;
      shell = 'waiting';
      if (!controller) return;
      const channel = new MessageChannel();
      port = channel.port1;
      port.onmessage = ({ data }) => {
        shell = data === true ? 'ready' : 'missing';
        clear();
      };
      timeout = window.setTimeout(() => { shell = 'missing'; clear(); }, 2500);
      controller.postMessage({ type: 'fork-it-offline-shell' }, [channel.port2]);
    };
    worker.addEventListener('controllerchange', check);
    window.addEventListener('online', check);
    check();
    return () => { worker.removeEventListener('controllerchange', check); window.removeEventListener('online', check); clear(); };
  });
</script>

<div>
  <h3>Offline shopping</h3>
  <p role="status">
    {#if !storageAvailable}This browser could not save your kitchen for offline shopping.
    {:else if shell === 'ready' && kitchenSaved}This device is ready for offline shopping.
    {:else if shell === 'missing'}Reconnect and reopen Fork It to download the offline app.
    {:else if shell === 'ready'}Load your kitchen while online to prepare for offline shopping.
    {:else}Keep Fork It open while it prepares offline access.
    {/if}
  </p>
</div>
