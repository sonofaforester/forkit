<script lang="ts">
  import { Check, ChevronDown, ListPlus, Plus, ShoppingBasket, Undo2 } from '@lucide/svelte';
  import { type Change } from '$lib/domain/commands';
  import { displayGroceryAmount, groceryStatus, normalizeIngredient, unchecked, type GroceryRow } from '$lib/domain/groceries';
  import { groceryRows, type ManualItem, type WorkspaceView } from '$lib/domain/model';

  let { view, dispatch, editRange, manage, online }: { view: WorkspaceView; dispatch: (change: Change) => Promise<boolean>; editRange: () => void; manage: () => void; online: boolean } = $props();
  let itemText = $state('');
  let expanded = $state<string[]>([]);
  const list = $derived(view.groceries);
  const generated = $derived(groceryRows(view));
  const stores = $derived([{ id: '', name: 'Unassigned', aisles: [] }, ...view.stores]);
  const count = $derived(generated.filter((row) => !['checked', 'skipped'].includes(groceryStatus(row, list.generatedState[row.key]).status)).length + list.manual.filter((row) => row.status === 'needed').length);

  function generatedAction(row: GroceryRow, action: 'check' | 'skip' | 'uncheck') {
    const state = list.generatedState[row.key] ?? unchecked;
    return dispatch({ type: 'grocery-intent', listId: list.id, rangeRevision: list.rangeRevision, rowKey: row.key,
      intent: { action, version: state.version, sourceSignature: row.sourceSignature, demandSignature: row.demandSignature, amount: row.amount } });
  }

  function manualAction(row: ManualItem, status: 'needed' | 'checked' | 'skipped' | 'removed') {
    return dispatch({ type: 'manual-state', listId: list.id, id: row.id, expectedVersion: row.version, status });
  }

  async function add(event: SubmitEvent) {
    event.preventDefault();
    if (!itemText.trim()) return;
    if (await dispatch({ type: 'manual-add', listId: list.id, id: crypto.randomUUID(), input: itemText.trim(), storeId: '', aisle: '' })) itemText = '';
  }
</script>

<header class="page-heading"><div><h1>Groceries</h1><p>{count ? `${count} ${count === 1 ? 'item' : 'items'} to pick up` : 'Your shopping list, built from the plan.'}</p></div><button class="secondary" disabled={!online} onclick={manage}><ListPlus size={19} /> Stores & staples</button></header>
<section class="grocery-controls"><div><strong>Shopping dates</strong> <span>{list.start} to {list.end}</span></div><button class="secondary small" onclick={editRange} disabled={!online}>Change dates</button></section>
<form class="quick-add" onsubmit={add}><label class="sr-only" for="quick-add-item">Add grocery item</label><input id="quick-add-item" bind:value={itemText} maxlength="250" placeholder="Add an item, e.g. 2 lemons" required /><button class="primary" type="submit"><Plus size={18} /> Add item</button></form>

{#if !generated.length && !list.manual.length}
  <div class="empty"><ShoppingBasket size={32} /><h2>Nothing on the list yet</h2><p>Add an item above or plan a meal in this date range.</p></div>
{:else}
  {#each stores as store (store.id)}
    {@const regular = generated.filter((row) => row.storeId === store.id)}
    {@const manual = list.manual.filter((row) => row.storeId === store.id)}
    {#if regular.length || manual.length}
      <section class="store-list"><h2>{store.name}</h2>
        {#each [...store.aisles, ''] as aisle (aisle)}
          {@const aisleFor = (row: GroceryRow) => view.preferences.find((preference) => preference.ingredientId === normalizeIngredient(row.name) && preference.storeId === row.storeId)?.aisle ?? ''}
          {@const generatedHere = regular.filter((row) => (store.aisles.includes(aisleFor(row)) ? aisleFor(row) : '') === aisle)}
          {@const manualHere = manual.filter((row) => (store.aisles.includes(row.aisle) ? row.aisle : '') === aisle)}
          {#if aisle && (generatedHere.length || manualHere.length)}<h3 class="aisle">{aisle}</h3>{/if}
          {#each generatedHere as row (row.key)}
            {@const state = groceryStatus(row, list.generatedState[row.key])}
            <div class="grocery-row" class:done={state.status === 'checked' || state.status === 'skipped'}>
              <button class="grocery-check" aria-label={`${state.status === 'checked' ? 'Uncheck' : 'Check off'} ${row.name}`} aria-pressed={state.status === 'checked'} onclick={() => generatedAction(row, state.status === 'checked' || state.status === 'skipped' ? 'uncheck' : 'check')}>{#if state.status === 'checked'}<Check size={17} />{:else if state.status === 'skipped'}<Undo2 size={15} />{/if}</button>
              <div class="grocery-detail"><button class="row-label" aria-expanded={expanded.includes(row.key)} onclick={() => expanded = expanded.includes(row.key) ? expanded.filter((key) => key !== row.key) : [...expanded, row.key]}><strong>{row.name}</strong><ChevronDown size={15} /></button>
                {#if expanded.includes(row.key)}<ul class="sources">{#each row.sources as source (source.id)}<li>{displayGroceryAmount(source.amount, source.unit)} {source.source}</li>{/each}</ul>{/if}
                {#if state.status === 'partial'}<small>Still needed</small>{/if}
              </div>
              <span class="grocery-amount">{displayGroceryAmount(state.status === 'partial' ? state.remaining : row.amount, row.unit)}</span>
              <button class="quiet" onclick={() => generatedAction(row, state.status === 'skipped' ? 'uncheck' : 'skip')}>{state.status === 'skipped' ? 'Restore' : 'Skip'}</button>
            </div>
          {/each}
          {#each manualHere as row (row.id)}
            <div class="grocery-row" class:done={row.status !== 'needed'}>
              <button class="grocery-check" aria-label={`${row.status === 'checked' ? 'Uncheck' : 'Check off'} ${row.name}`} aria-pressed={row.status === 'checked'} onclick={() => manualAction(row, row.status === 'checked' ? 'needed' : 'checked')}>{#if row.status === 'checked'}<Check size={17} />{/if}</button>
              <div class="grocery-detail"><strong>{row.name}</strong><small>Added item</small></div><span class="grocery-amount">{displayGroceryAmount(row.amount, row.unit)}</span><button class="quiet" onclick={() => manualAction(row, 'removed')}>Remove</button>
            </div>
          {/each}
        {/each}
      </section>
    {/if}
  {/each}
{/if}
