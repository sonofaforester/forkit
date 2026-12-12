<script lang="ts">
  import { Check, ChevronDown, Download, ListPlus, Plus, Share2, ShoppingBasket, Undo2 } from '@lucide/svelte';
  import { flushSync } from 'svelte';
  import { downloadCsv } from '$lib/client/csv';
  import { exportGroceries } from '$lib/client/grocery-csv';
  import { api } from '$lib/client/requests';
  import PrintButton from '$lib/components/PrintButton.svelte';
  import { type Change } from '$lib/domain/commands';
  import { displayGroceryAmount, groceryStatus, unchecked, type GroceryRow } from '$lib/domain/groceries';
  import { groceryRows, type ManualItem, type PlanEntry, type WorkspaceView } from '$lib/domain/model';
  import { formatExactQuantity } from '$lib/domain/quantities';

  let { view, dispatch, editRange, manage, openMeal, online, canShop, busy, syncedAt, deliveryAvailable }: { view: WorkspaceView; dispatch: (change: Change) => Promise<boolean>; editRange: () => void; manage: () => void; openMeal: (entry: PlanEntry) => void; online: boolean; canShop: boolean; busy: boolean; syncedAt?: number; deliveryAvailable: boolean } = $props();
  let itemText = $state('');
  let expanded = $state<string[]>([]);
  let shareStatus = $state('');
  let printDocument: HTMLElement | undefined = $state();
  let printing = $state(false);
  let deliveryUrl = $state('');
  let deliveryBusy = $state(false);
  let lastRemoved: ManualItem | undefined = $state(undefined);
  let editItem: ManualItem | undefined = $state(undefined);
  let moveRow: GroceryRow | undefined = $state(undefined);
  let editText = $state('');
  let editStore = $state('');
  let editAisle = $state('');
  const list = $derived(view.groceries);
  const syncDate = $derived(syncedAt ? new Date(syncedAt) : undefined);
  const syncLabel = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  const generated = $derived(groceryRows(view));
  const meals = $derived(new Map(view.plan.map((entry) => [entry.id, entry])));
  const stores = $derived([{ id: '', name: 'Unassigned', aisles: [] }, ...view.stores]);
  const needed = $derived([
    ...generated.flatMap((row) => {
      const status = groceryStatus(row, list.generatedState[row.key]);
      return status.status === 'needed' || status.status === 'partial' ? [{ ...row, amount: status.remaining }] : [];
    }),
    ...list.manual.filter((row) => row.status === 'needed')
  ]);
  const count = $derived(needed.length);
  const shareGroups = $derived(stores.map((store) => {
    const rows = needed.filter((row) => row.storeId === store.id);
    const aisles = [...store.aisles, ''].map((aisle) => ({
      name: aisle,
      label: aisle || (store.aisles.length ? 'No aisle assigned' : ''),
      items: rows.filter((row) => (store.aisles.includes(row.aisle) ? row.aisle : '') === aisle)
    })).filter((aisle) => aisle.items.length);
    return { name: store.name, aisles };
  }).filter((store) => store.aisles.length));

  function generatedAction(row: GroceryRow, action: 'check' | 'skip' | 'uncheck') {
    const state = list.generatedState[row.key] ?? unchecked;
    return dispatch({ type: 'grocery-intent', listId: list.id, rangeRevision: list.rangeRevision, rowKey: row.key,
      intent: { action, version: state.version, sourceSignature: row.sourceSignature, demandSignature: row.demandSignature, amount: row.amount } });
  }

  async function manualAction(row: ManualItem, status: 'needed' | 'checked' | 'skipped' | 'removed') {
    if (await dispatch({ type: 'manual-state', listId: list.id, id: row.id, expectedVersion: row.version, status }) && status === 'removed') lastRemoved = row;
  }

  function manualInput(row: ManualItem) {
    return [row.amount ? formatExactQuantity(row.amount) : '', row.unit, row.name].filter(Boolean).join(' ');
  }

  function edit(row: ManualItem) {
    moveRow = undefined;
    editItem = row;
    editText = manualInput(row);
    editStore = row.storeId;
    editAisle = row.aisle;
  }

  async function saveManual(event: SubmitEvent) {
    event.preventDefault();
    if (!editItem) return;
    const input = editText.trim();
    if (await dispatch({ type: 'manual-edit', listId: list.id, id: editItem.id, expectedVersion: editItem.version,
      input: input === manualInput(editItem) ? undefined : input, storeId: editStore, aisle: editAisle })) editItem = undefined;
  }

  function move(row: GroceryRow) {
    editItem = undefined;
    moveRow = row;
    editStore = row.storeId;
    editAisle = row.aisle;
  }

  async function savePlacement(destination: { storeId: string; aisle: string } | null) {
    if (!moveRow) return;
    const { key, sourceSignature } = moveRow;
    if (await dispatch({ type: 'grocery-place', listId: list.id, rangeRevision: list.rangeRevision, rowKey: key, sourceSignature, destination })) moveRow = undefined;
  }

  async function add(event: SubmitEvent) {
    event.preventDefault();
    const submitted = itemText;
    if (!submitted.trim()) return;
    const added = await dispatch({ type: 'manual-add', listId: list.id, id: crypto.randomUUID(), input: submitted.trim(), storeId: '', aisle: '' });
    if (added && itemText === submitted) itemText = '';
  }

  function itemLabel(row: Pick<ManualItem, 'amount' | 'unit' | 'name'>) {
    return [displayGroceryAmount(row.amount, row.unit), row.name].filter(Boolean).join(' ');
  }

  async function shareList() {
    const lines = ['Fork It — Groceries', `${list.start} to ${list.end}`];
    for (const store of shareGroups) {
      lines.push('', store.name);
      for (const aisle of store.aisles) {
        if (aisle.label) lines.push(aisle.label);
        lines.push(...aisle.items.map((item) => `- ${itemLabel(item)}`));
      }
    }
    if (!shareGroups.length) lines.push('', 'Nothing left to pick up.');
    shareStatus = '';
    try {
      if (navigator.share) await navigator.share({ title: 'Fork It groceries', text: lines.join('\n') });
      else { await navigator.clipboard.writeText(lines.join('\n')); shareStatus = 'Shopping list copied.'; }
    } catch (cause) {
      if (!(cause instanceof DOMException) || cause.name !== 'AbortError') shareStatus = 'Sharing is unavailable in this browser. Use Print to save a copy.';
    }
  }

  function downloadList() {
    downloadCsv(`fork-it-groceries-${list.start}-to-${list.end}.csv`, exportGroceries(shareGroups, list.start, list.end));
  }

  function groceryPdfSource() {
    flushSync(() => { printing = true; });
    const source = printDocument?.cloneNode(true) as HTMLElement | undefined;
    flushSync(() => { printing = false; });
    return source;
  }

  async function delivery() {
    deliveryBusy = true;
    deliveryUrl = '';
    try { deliveryUrl = (await api<{ url: string }>('/api/grocery-delivery', 'POST', { workspace: view.workspaceId, revision: list.revision })).url; }
    catch (cause) { shareStatus = cause instanceof Error ? cause.message : 'The delivery link could not be created.'; }
    finally { deliveryBusy = false; }
  }
</script>

<svelte:window onbeforeprint={() => flushSync(() => { printing = true; })} onafterprint={() => { printing = false; }} />

<div class="grocery-screen">
<header class="page-heading"><div><h1>Groceries</h1><p>{count ? `${count} ${count === 1 ? 'item' : 'items'} to pick up` : 'Your shopping list, built from the plan.'}</p></div><button class="secondary" disabled={!online} onclick={manage}><ListPlus size={19} /> Stores & staples</button></header>
<section class="grocery-controls">
  <div><strong>Shopping dates</strong> <span>{list.start} to {list.end}</span>
    {#if !online && syncDate}<small class="grocery-sync">Last synced <time datetime={syncDate.toISOString()}>{syncLabel.format(syncDate)}</time></small>{/if}
  </div>
  <button class="secondary small" onclick={editRange} disabled={!online}>Change dates</button>
</section>
<div class="grocery-share controls"><button class="secondary small" onclick={shareList}><Share2 size={16} /> Share list</button><button class="secondary small" disabled={!count} onclick={downloadList}><Download size={16} /> Download CSV</button><PrintButton label="Print" getSource={groceryPdfSource} filename="fork-it-groceries.pdf" />{#if shareStatus}<small role="status">{shareStatus}</small>{/if}</div>
{#if deliveryAvailable}<div class="grocery-share controls"><button class="secondary small" disabled={!online || deliveryBusy || !count} onclick={delivery}>{deliveryBusy ? 'Preparing link…' : 'Send unchecked items to Instacart'}</button>{#if deliveryUrl}<a href={deliveryUrl} target="_blank" rel="noreferrer">Review items on Instacart</a>{/if}</div>{/if}
<form class="quick-add" onsubmit={add}><label class="sr-only" for="quick-add-item">Add grocery item</label><input id="quick-add-item" bind:value={itemText} maxlength="250" placeholder="Add an item, e.g. 2 lemons" required disabled={!canShop} /><button class="primary" type="submit" disabled={!canShop || busy}><Plus size={18} /> Add item</button></form>
{#if lastRemoved}<div class="notice app-message"><span>Removed {lastRemoved.name}.</span><button class="secondary small" disabled={!online} onclick={async () => { if (lastRemoved && await dispatch({ type: 'manual-restore', listId: list.id, id: lastRemoved.id, expectedVersion: lastRemoved.version + 1 })) lastRemoved = undefined; }}>Undo removal</button></div>{/if}
{#if editItem}<form class="recipe-filters stack" onsubmit={saveManual}>
  <label>Edit grocery item<input bind:value={editText} maxlength="250" required /></label><div class="form-grid"><label>Store<select bind:value={editStore} onchange={() => editAisle = ''}>{#each stores as store (store.id)}<option value={store.id}>{store.name}</option>{/each}</select></label><label>Aisle<select bind:value={editAisle}><option value="">Unassigned</option>{#each stores.find((store) => store.id === editStore)?.aisles ?? [] as aisle}<option>{aisle}</option>{/each}</select></label></div><div class="controls"><button class="primary" disabled={!online || busy}>Save item</button><button type="button" class="quiet" onclick={() => editItem = undefined}>Cancel</button></div>
</form>{/if}
{#if moveRow}
  <form class="recipe-filters stack" onsubmit={(event) => { event.preventDefault(); void savePlacement({ storeId: editStore, aisle: editAisle }); }}>
    <h3>Move {moveRow.name}</h3>
    <div class="form-grid">
      <div class="stack"><label for="placement-store">Store</label><select id="placement-store" bind:value={editStore} onchange={() => editAisle = ''}>{#each stores as store (store.id)}<option value={store.id}>{store.name}</option>{/each}</select></div>
      <div class="stack"><label for="placement-aisle">Aisle</label><select id="placement-aisle" bind:value={editAisle}><option value="">Unassigned</option>{#each stores.find((store) => store.id === editStore)?.aisles ?? [] as aisle}<option>{aisle}</option>{/each}</select></div>
    </div>
    <div class="controls">
      <button class="primary" disabled={!online}>Move item</button>
      <button type="button" class="secondary" disabled={!online} onclick={() => savePlacement(null)}>Use ingredient default</button>
      <button type="button" class="quiet" onclick={() => moveRow = undefined}>Cancel</button>
    </div>
  </form>
{/if}

{#if !generated.length && !list.manual.length}
  <div class="empty"><ShoppingBasket size={32} /><h2>Nothing on the list yet</h2><p>Add an item above or plan a meal in this date range.</p></div>
{:else}
  {#each stores as store (store.id)}
    {@const regular = generated.filter((row) => row.storeId === store.id)}
    {@const manual = list.manual.filter((row) => row.storeId === store.id)}
    {#if regular.length || manual.length}
      <section class="store-list"><h2>{store.name}</h2>
        {#each [...store.aisles, ''] as aisle (aisle)}
          {@const generatedHere = regular.filter((row) => (store.aisles.includes(row.aisle) ? row.aisle : '') === aisle)}
          {@const manualHere = manual.filter((row) => (store.aisles.includes(row.aisle) ? row.aisle : '') === aisle)}
          {#if aisle && (generatedHere.length || manualHere.length)}<h3 class="aisle">{aisle}</h3>{/if}
          {#each generatedHere as row (row.key)}
            {@const state = groceryStatus(row, list.generatedState[row.key])}
            <div class="grocery-row" class:done={state.status === 'checked' || state.status === 'skipped'}>
              <button class="grocery-check" aria-label={`${state.status === 'checked' ? 'Uncheck' : 'Check off'} ${row.name}`} aria-pressed={state.status === 'checked'} disabled={!canShop || busy} onclick={() => generatedAction(row, state.status === 'checked' || state.status === 'skipped' ? 'uncheck' : 'check')}>{#if state.status === 'checked'}<Check size={17} />{:else if state.status === 'skipped'}<Undo2 size={15} />{/if}</button>
              <div class="grocery-detail"><button class="row-label" aria-label={`Sources for ${row.name}`} aria-expanded={expanded.includes(row.key)} onclick={() => expanded = expanded.includes(row.key) ? expanded.filter((key) => key !== row.key) : [...expanded, row.key]}><strong>{row.name}</strong><ChevronDown size={15} /></button>
                {#if expanded.includes(row.key)}<ul class="sources">{#each row.sources as source (source.id)}
                  {@const meal = meals.get(source.id.split('/', 1)[0])}
                  <li>{#if meal}<button class="quiet source-meal" aria-label={`Open meal ${source.source}, ${meal.slot}`} onclick={() => openMeal(meal)}>{displayGroceryAmount(source.amount, source.unit)} {source.source}</button>
                  {:else}{displayGroceryAmount(source.amount, source.unit)} {source.source}{/if}</li>
                {/each}</ul>{/if}
                {#if expanded.includes(row.key)}<button class="quiet" disabled={!online || busy} onclick={() => move(row)}>Change placement</button>{/if}
                {#if state.status === 'partial'}<small>Still needed</small>{/if}
              </div>
              <span class="grocery-amount">{displayGroceryAmount(state.status === 'partial' ? state.remaining : row.amount, row.unit)}</span>
              <button class="quiet" disabled={!canShop || busy} onclick={() => generatedAction(row, state.status === 'skipped' ? 'uncheck' : 'skip')}>{state.status === 'skipped' ? 'Restore' : 'Skip'}</button>
            </div>
          {/each}
          {#each manualHere as row (row.id)}
            <div class="grocery-row" class:done={row.status !== 'needed'}>
              <button class="grocery-check" aria-label={`${row.status === 'checked' ? 'Uncheck' : 'Check off'} ${row.name}`} aria-pressed={row.status === 'checked'} disabled={!canShop || busy} onclick={() => manualAction(row, row.status === 'checked' ? 'needed' : 'checked')}>{#if row.status === 'checked'}<Check size={17} />{/if}</button>
              <div class="grocery-detail"><strong>{row.name}</strong><small>{row.status === 'skipped' ? 'Skipped' : 'Added item'}</small></div><span class="grocery-amount">{displayGroceryAmount(row.amount, row.unit)}</span><div class="controls manual-tools"><button class="quiet" disabled={!online || busy} onclick={() => edit(row)}>Edit</button><button class="quiet" disabled={!canShop || busy} onclick={() => manualAction(row, row.status === 'skipped' ? 'needed' : 'skipped')}>{row.status === 'skipped' ? 'Restore' : 'Skip'}</button><button class="quiet" disabled={!online || !canShop || busy} onclick={() => manualAction(row, 'removed')}>Remove</button></div>
            </div>
          {/each}
        {/each}
      </section>
    {/if}
  {/each}
{/if}
</div>

{#if printing}
<section class="print-document grocery-print" aria-label="Printable groceries" bind:this={printDocument}>
  <h1>Fork It — Groceries</h1>
  <p>{list.start} to {list.end}</p>
  {#each shareGroups as store}
    <section>
      <h2>{store.name}</h2>
      {#each store.aisles as aisle}
        {#if aisle.label}<h3>{aisle.label}</h3>{/if}
        <ul>
          {#each aisle.items as item}<li>{itemLabel(item)}</li>{/each}
        </ul>
      {/each}
    </section>
  {:else}
    <p>Nothing left to pick up.</p>
  {/each}
</section>
{/if}
