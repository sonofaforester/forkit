<script lang="ts">
  import { groceryItemLabel, type GroceryGroup } from '$lib/domain/grocery-output';

  let { groups, start, end, metric = false, printOnly = false, element = $bindable() }: {
    groups: GroceryGroup[]; start: string; end: string; metric?: boolean; printOnly?: boolean; element?: HTMLElement;
  } = $props();
</script>

<section class={printOnly ? 'print-document grocery-print' : 'shared-grocery-list'} data-grocery-output aria-label={printOnly ? 'Printable groceries' : 'Shared groceries'} bind:this={element}>
  <h1>Fork It — Groceries</h1>
  <p>{start} to {end}</p>
  {#each groups as store}
    <section>
      <h2>{store.name}</h2>
      {#each store.aisles as aisle}
        {#if aisle.label}<h3>{aisle.label}</h3>{/if}
        <ul>
          {#each aisle.items as item}<li>{groceryItemLabel(item, metric)}</li>{/each}
        </ul>
      {/each}
    </section>
  {:else}
    <p>Nothing left to pick up.</p>
  {/each}
</section>
