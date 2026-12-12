<script lang="ts">
  import { Printer } from '@lucide/svelte';
  import { onDestroy } from 'svelte';

  let { label }: { label: string } = $props();
  let hint = $state('');
  let timeout: ReturnType<typeof setTimeout> | undefined;

  function cancelHint() {
    clearTimeout(timeout);
    hint = '';
  }

  function print() {
    cancelHint();
    if (window.matchMedia('(display-mode: standalone)').matches) {
      timeout = setTimeout(() => { hint = 'If the print sheet did not open, open Fork It in your browser to print.'; }, 1000);
    }
    window.print();
  }

  onDestroy(() => clearTimeout(timeout));
</script>

<svelte:window onbeforeprint={cancelHint} />
<button class="secondary small" onclick={print}><Printer size={16} /> {label}</button>
{#if hint}<small role="status">{hint}</small>{/if}
