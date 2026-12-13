<script lang="ts">
  import GroceryOutput from '$lib/components/GroceryOutput.svelte';
  import PrintButton from '$lib/components/PrintButton.svelte';
  import type { PageProps } from './$types';
  import '../../fork-it.css';

  let { data }: PageProps = $props();
  let list: HTMLElement | undefined = $state();
</script>

<svelte:head><title>Shared groceries · Fork It</title></svelte:head>

<main class="shared-groceries standalone-card stack">
  <GroceryOutput groups={data.groups} start={data.start} end={data.end} metric={data.metric} bind:element={list} />
  <div class="controls shared-actions">
    <PrintButton label="Print" getSource={() => list} filename="fork-it-groceries.pdf" disabled={!list} />
  </div>
</main>

<style>
  .shared-groceries { width: min(calc(100% - 1.8rem), 42rem); margin: clamp(1rem, 6vw, 4rem) auto; }
  .shared-groceries :global(h1) { font-size: clamp(2rem, 8vw, 3rem); margin-bottom: .5rem; }
  .shared-groceries :global(h2) { margin-block: 1.3rem .55rem; }
  .shared-groceries :global(ul) { padding-inline-start: 1.4rem; }
  .shared-groceries :global(li) { margin-bottom: .3rem; overflow-wrap: anywhere; }
  @media print {
    .shared-groceries { width: 100%; margin: 0; }
    .shared-actions { display: none; }
    .shared-groceries :global(li) { break-inside: avoid; }
  }
</style>
