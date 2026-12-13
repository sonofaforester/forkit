<script lang="ts">
  import { Check, ChevronDown, Download, Link, ListPlus, Plus, Share2, ShoppingBasket, Undo2 } from '@lucide/svelte';
  import { flushSync, onMount, tick } from 'svelte';
  import { downloadCsv } from '$lib/client/csv';
  import { exportGroceries } from '$lib/client/grocery-csv';
  import { api } from '$lib/client/requests';
  import { keepScreenAwake } from '$lib/client/screen-wake';
  import type { GroceryBatchDraft } from '$lib/client/storage';
  import PrintButton from '$lib/components/PrintButton.svelte';
  import GroceryOutput from '$lib/components/GroceryOutput.svelte';
  import GrocerySharing from '$lib/components/GrocerySharing.svelte';
  import MetricToggle from '$lib/components/MetricToggle.svelte';
  import { type Change } from '$lib/domain/commands';
  import { displayGroceryAmount, groceryMeasurement, groceryStatus, normalizeIngredient, unchecked, type GroceryRow } from '$lib/domain/groceries';
  import { formatExactQuantity, parseQuantity } from '$lib/domain/quantities';
  import { mergeManualItems } from '$lib/domain/manual-grocery-merge';
  import { parseIngredient } from '$lib/domain/ingredients';
  import { groceryItemLabel, groupGroceryItems, remainingGroceries } from '$lib/domain/grocery-output';
  import { groceryItemInput, groceryRows, manualBatchLimit, shoppingStores, type ManualItem, type PlanEntry, type Store, type WorkspaceView } from '$lib/domain/model';

  let { view, dispatch, editRange, resetList, manage, openMeal, online, canShop, busy, syncedAt, deliveryAvailable, wakeAllowed, groceryBatchDrafts, discardGroceryBatch }: {
    view: WorkspaceView; dispatch: (change: Change, operationId?: string, recoveredBatchId?: string) => Promise<boolean>;
    editRange: () => void; resetList: () => void; manage: () => void; openMeal: (entry: PlanEntry) => void;
    online: boolean; canShop: boolean; busy: boolean; syncedAt?: number; deliveryAvailable: boolean; wakeAllowed: boolean;
    groceryBatchDrafts: GroceryBatchDraft[]; discardGroceryBatch: (id: string) => Promise<void>;
  } = $props();
  const wakePreference = 'fork-it-shopping-keep-awake';
  const purchasedPreference = 'fork-it-shopping-purchased';
  type PurchasedView = 'aisles' | 'bottom' | 'hidden';
  type ShoppingRow = { kind: 'generated'; row: GroceryRow; state: ReturnType<typeof groceryStatus> } | { kind: 'manual'; row: ManualItem };
  let itemText = $state('');
  let batchOpen = $state(false);
  let batchText = $state('');
  let batchStore = $state('saved');
  let batchAisle = $state('');
  let batchError = $state('');
  let recoveredBatchId = $state<string>();
  let batchInput = $state<HTMLTextAreaElement>();
  let batchButton = $state<HTMLButtonElement>();
  let expanded = $state<string[]>([]);
  let shareStatus = $state('');
  let showLink = $state(false);
  let printDocument: HTMLElement | undefined = $state();
  let printing = $state(false);
  let deliveryUrl = $state('');
  let deliveryStore = $state<string | undefined>(undefined);
  let deliveryBusy = $state(false);
  let undoRemovalButton: HTMLButtonElement | undefined = $state();
  let editItem: ManualItem | undefined = $state(undefined);
  let moveRow: GroceryRow | undefined = $state(undefined);
  let generatedEdit = $state<{ row: GroceryRow; listId: string; rangeRevision: number; name: string; amount: string; unit: string }>();
  let generatedEditName = $state<HTMLInputElement>();
  let grocerySearch = $state<HTMLInputElement>();
  let generatedEditError = $state('');
  let editText = $state('');
  let editStore = $state('');
  let editAisle = $state('');
  let selectedStore = $state('all');
  let search = $state('');
  let purchasedView = $state<PurchasedView>('aisles');
  let purchasedControl: HTMLSelectElement | undefined = $state();
  let wakeSupported = $state(false);
  let wakeEnabled = $state(false);
  let awake = $state<boolean | undefined>();
  let bulkOpen = $state(false);
  let bulkRevision = $state(0);
  let selection = $state<string[]>([]);
  let bulkAction = $state<'move' | 'remove' | 'staples' | 'merge'>('move');
  let selectionButton = $state<HTMLButtonElement>();
  let bulkStore = $state('');
  let bulkAisle = $state('');
  let bulkStatus = $state('');
  const list = $derived(view.groceries);
  const metric = $derived(view.metricUnits ?? false);
  const syncDate = $derived(syncedAt ? new Date(syncedAt) : undefined);
  const syncLabel = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  const generated = $derived(groceryRows(view));
  const meals = $derived(new Map(view.plan.map((entry) => [entry.id, entry])));
  const stores = $derived(shoppingStores(view.stores, list.defaultStoreId));
  const storeFilter = $derived(stores.find(({ id }) => id === selectedStore)?.id);
  const visibleStores = $derived(storeFilter === undefined ? stores : stores.filter(({ id }) => id === storeFilter));
  const query = $derived(normalizeIngredient(search));
  const visibleRows = $derived<ShoppingRow[]>([
    ...generated.filter(visible).map((row) => ({ kind: 'generated' as const, row, state: groceryStatus(row, list.generatedState[row.key]) })),
    ...list.manual.filter(visible).map((row) => ({ kind: 'manual' as const, row }))
  ]);
  const storeViews = $derived(visibleStores.map((store) => ({ store, groups: groupRows(store, visibleRows, purchasedView) }))
    .filter(({ groups }) => groups.length));
  const visibleBulkRows = $derived(selectableRows(storeViews.flatMap(({ groups }) => groups.flatMap(({ items }) => items))));
  const selectedKeys = $derived(new Set(selection));
  const selectedRows = $derived(visibleBulkRows.filter((item) => selectedKeys.has(selectionKey(item))));
  const bulkChanged = $derived(bulkRevision !== list.revision);
  const canSelect = $derived(canShop && !busy && !bulkChanged);
  const manualSelection = $derived(selectedRows.flatMap((item) => item.kind === 'manual' ? [item.row] : []));
  const manualMerge = $derived(manualSelection.length === selectedRows.length ? mergeManualItems(manualSelection) : undefined);
  const needed = $derived(remainingGroceries(generated, list));
  const storeCounts = $derived.by(() => {
    const counts = new Map<string, number>();
    for (const item of needed) counts.set(item.storeId, (counts.get(item.storeId) ?? 0) + 1);
    return counts;
  });
  const selectedItems = $derived(storeFilter === undefined ? needed : needed.filter(({ storeId }) => storeId === storeFilter));
  const count = $derived(selectedItems.length);
  const shareGroups = $derived(groupGroceryItems(selectedItems, view.stores, list.defaultStoreId));

  onMount(() => {
    wakeSupported = typeof navigator.wakeLock?.request === 'function';
    try {
      wakeEnabled = localStorage.getItem(wakePreference) === 'true';
      const saved = localStorage.getItem(purchasedPreference);
      if (saved === 'bottom' || saved === 'hidden') purchasedView = saved;
    } catch { /* Shopping preferences still work for this visit. */ }
  });

  $effect(() => {
    awake = undefined;
    if (wakeEnabled && wakeSupported && wakeAllowed) return keepScreenAwake((active) => awake = active);
  });

  function setWake(enabled: boolean) {
    wakeEnabled = enabled;
    try { localStorage.setItem(wakePreference, String(enabled)); } catch { /* The option still works for this visit. */ }
  }

  function savePurchasedView(value: PurchasedView) {
    purchasedView = value;
    selection = [];
    try { localStorage.setItem(purchasedPreference, value); } catch { /* The option still works for this visit. */ }
  }

  function visible(row: { storeId: string; name: string }) {
    return (storeFilter === undefined || row.storeId === storeFilter) && normalizeIngredient(row.name).includes(query);
  }

  function selectionKey(item: ShoppingRow) {
    return item.kind === 'generated' ? `generated:${item.row.key}` : `manual:${item.row.id}`;
  }

  function selectableRows(items: ShoppingRow[]) {
    return online ? items : items.filter((item) => item.kind === 'manual');
  }

  function allSelected(items: ShoppingRow[]) {
    const selectable = selectableRows(items);
    return selectable.length > 0 && selectable.every((item) => selectedKeys.has(selectionKey(item)));
  }

  function toggleSelected(items: ShoppingRow[]) {
    const isSelected = allSelected(items);
    const next = new Set(selection);
    for (const item of selectableRows(items)) {
      if (isSelected) next.delete(selectionKey(item));
      else next.add(selectionKey(item));
    }
    selection = [...next];
  }

  function startSelection() {
    bulkOpen = true;
    bulkRevision = list.revision;
    selection = [];
    bulkAction = online ? 'move' : 'merge';
    bulkStore = storeFilter ?? '';
    bulkAisle = '';
    bulkStatus = '';
    editItem = undefined;
    moveRow = undefined;
    generatedEdit = undefined;
  }

  async function applySelection(event: SubmitEvent) {
    event.preventDefault();
    if (!canSelect || !selectedRows.length) return;
    if (bulkAction === 'merge') {
      if (!manualMerge) return;
      const items = manualSelection.map(({ id, version }) => ({ id, expectedVersion: version }));
      if (await dispatch({ type: 'manual-merge', listId: list.id, items })) {
        bulkOpen = false;
        selection = [];
        bulkStatus = online ? `${items.length} items combined.` : 'Combined items will sync when you reconnect.';
        await tick();
        selectionButton?.focus();
      }
      return;
    }
    if (!online) return;
    if (bulkAction === 'remove' && !confirm(`Remove ${selectedRows.length} selected items? Planned ingredients can be restored individually.`)) return;
    const items = selectedRows.map((item) => item.kind === 'generated' ? { kind: 'generated' as const, key: item.row.key } : { kind: 'manual' as const, id: item.row.id });
    const action = bulkAction === 'move' ? { type: 'move' as const, destination: { storeId: bulkStore, aisle: bulkAisle } } : { type: bulkAction };
    if (await dispatch({ type: 'grocery-bulk', listId: list.id, revision: bulkRevision, items, action })) {
      bulkOpen = false;
      selection = [];
      const result = action.type === 'move' ? 'moved' : action.type === 'staples' ? 'copied to Staples' : 'removed';
      bulkStatus = online ? `${items.length} ${items.length === 1 ? 'item' : 'items'} ${result}.` : 'Bulk edit will sync when you reconnect.';
    }
  }

  function groupRows(store: Store, rows: ShoppingRow[], mode: PurchasedView) {
    const aisles = new Map([...store.aisles, ''].map((aisle) => [aisle, { key: `aisle:${aisle}`, label: aisle, items: [] as ShoppingRow[] }]));
    const purchased = { key: 'purchased', label: 'Purchased', items: [] as ShoppingRow[] };
    for (const item of rows) {
      if (item.row.storeId !== store.id) continue;
      const checked = (item.kind === 'generated' ? item.state.status : item.row.status) === 'checked';
      if (checked && mode !== 'aisles') {
        if (mode === 'bottom') purchased.items.push(item);
      } else {
        const group = aisles.get(item.row.aisle) ?? aisles.get('')!;
        group.items.push(item);
      }
    }
    return [...aisles.values(), purchased].filter(({ items }) => items.length);
  }

  async function togglePurchase(button: HTMLButtonElement, action: () => Promise<unknown>) {
    if (purchasedView === 'aisles' || document.activeElement !== button) {
      await action();
      return;
    }
    const peers = Array.from(button.closest('.store-list')?.querySelectorAll<HTMLButtonElement>('.grocery-check') ?? [])
      .filter((peer) => peer.getAttribute('aria-pressed') === button.getAttribute('aria-pressed'));
    const index = peers.indexOf(button);
    const neighbors = [...peers.slice(index + 1), ...peers.slice(0, index).reverse()];
    await action();
    await tick();
    if (button.isConnected || document.activeElement !== document.body) return;
    const next = neighbors.find((peer) => peer.isConnected && !peer.disabled) ?? purchasedControl;
    next?.focus();
  }

  function generatedAction(row: GroceryRow, action: 'check' | 'skip' | 'uncheck') {
    const state = list.generatedState[row.key] ?? unchecked;
    return dispatch({ type: 'grocery-intent', listId: list.id, rangeRevision: list.rangeRevision, rowKey: row.key,
      intent: { action, version: state.version, sourceSignature: row.sourceSignature, demandSignature: row.demandSignature, amount: row.amount } });
  }

  function manualAction(row: ManualItem, status: 'needed' | 'checked' | 'skipped' | 'removed') {
    return dispatch({ type: 'manual-state', listId: list.id, id: row.id, expectedVersion: row.version, status });
  }

  async function removeManual(row: ManualItem, trigger: HTMLButtonElement) {
    const focused = document.activeElement === trigger;
    if (!await manualAction(row, 'removed') || !focused) return;
    await tick();
    if (document.activeElement === document.body) undoRemovalButton?.focus();
  }

  async function undoRemoval() {
    const removed = list.lastRemovedManual;
    const trigger = undoRemovalButton;
    const focused = document.activeElement === trigger;
    if (!removed || !await dispatch({ type: 'manual-restore', listId: list.id, id: removed.id, expectedVersion: removed.version }) || !focused) return;
    await tick();
    if (document.activeElement !== document.body && document.activeElement !== trigger) return;
    const restored = document.getElementById(`manual-check-${removed.id}`);
    (restored ?? purchasedControl)?.focus();
  }

  function edit(row: ManualItem) {
    generatedEdit = undefined;
    moveRow = undefined;
    editItem = row;
    editText = groceryItemInput(row);
    editStore = row.storeId;
    editAisle = row.aisle;
  }

  async function saveManual(event: SubmitEvent) {
    event.preventDefault();
    if (!editItem) return;
    const input = editText.trim();
    if (!input) return;
    if (await dispatch({ type: 'manual-edit', listId: list.id, id: editItem.id, expectedVersion: editItem.version,
      input: input === groceryItemInput(editItem) ? undefined : input, storeId: editStore, aisle: editAisle })) editItem = undefined;
  }

  async function editGenerated(row: GroceryRow) {
    const measurement = row.amount ? groceryMeasurement(row.amount, row.unit) : null;
    editItem = undefined;
    moveRow = undefined;
    generatedEditError = '';
    generatedEdit = { row, listId: list.id, rangeRevision: list.rangeRevision, name: row.name,
      amount: measurement ? formatExactQuantity(measurement.amount) : '', unit: measurement?.unit ?? '' };
    await tick();
    generatedEditName?.focus();
  }

  async function saveGeneratedEdit(reset = false) {
    if (!generatedEdit || !canShop || busy) return;
    const { row, listId, rangeRevision, name, amount: amountInput, unit } = generatedEdit;
    const originalAmount = row.amount ? groceryMeasurement(row.amount, row.unit).amount : null;
    const amount = originalAmount && amountInput === formatExactQuantity(originalAmount) ? originalAmount : parseQuantity(amountInput);
    generatedEditError = '';
    if (!reset && (!name.trim() || (amountInput.trim() && (!amount || amount.numerator <= 0)))) {
      generatedEditError = 'Enter an item name and a positive quantity, or leave the quantity blank.';
      return;
    }
    if (await dispatch({ type: 'grocery-item-edit', listId, rangeRevision, rowKey: row.key,
      sourceSignature: row.sourceSignature, demandSignature: row.demandSignature, edit: reset ? null : { name: name.trim(), amount, unit } })) {
      generatedEdit = undefined;
      await tick();
      grocerySearch?.focus();
    }
  }

  function move(row: GroceryRow) {
    generatedEdit = undefined;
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
    const id = crypto.randomUUID();
    const input = submitted.trim();
    const destination = storeFilter !== undefined ? { storeId: storeFilter, aisle: '' } : savedPlacement(input, id);
    const added = await dispatch({ type: 'manual-add', listId: list.id, id, input, storeId: destination.storeId, aisle: destination.aisle });
    if (added && itemText === submitted) itemText = '';
  }

  function savedPlacement(input: string, id: string) {
    const ingredient = normalizeIngredient(parseIngredient(input, '', id).name);
    const saved = view.preferences.find(({ ingredientId }) => ingredientId === ingredient);
    return { storeId: saved?.storeId ?? list.defaultStoreId ?? '', aisle: saved?.aisle ?? '' };
  }

  async function openBatch(draft?: GroceryBatchDraft) {
    if (draft && draft.id !== recoveredBatchId) {
      if (batchText.trim() && !confirm('Replace the items in the batch editor with this saved batch?')) return;
      recoveredBatchId = draft.id;
      batchText = draft.inputs.join('\n');
    }
    batchStore = storeFilter ?? 'saved';
    batchAisle = '';
    batchError = '';
    batchOpen = true;
    await tick();
    batchInput?.focus();
  }

  async function closeBatch() {
    batchOpen = false;
    await tick();
    batchButton?.focus();
  }

  async function addBatch(event: SubmitEvent) {
    event.preventDefault();
    const lines = batchText.split(/\r\n|\n|\r/).map((line) => line.trim()).filter(Boolean);
    if (!lines.length) { batchError = 'Enter at least one grocery item.'; return; }
    if (lines.length > manualBatchLimit) { batchError = `Add up to ${manualBatchLimit} items at a time.`; return; }
    const longLine = lines.findIndex((line) => line.length > 250);
    if (longLine !== -1) { batchError = `Shorten item ${longLine + 1} to 250 characters or fewer.`; return; }
    batchError = '';
    const items = lines.map((input) => {
      const id = crypto.randomUUID();
      const destination = batchStore === 'saved' ? savedPlacement(input, id) : { storeId: batchStore, aisle: batchAisle };
      return { id, input, ...destination };
    });
    if (await dispatch({ type: 'manual-add-batch', listId: list.id, items }, undefined, recoveredBatchId)) {
      batchText = '';
      recoveredBatchId = undefined;
      await closeBatch();
    } else if (recoveredBatchId && !groceryBatchDrafts.some(({ id }) => id === recoveredBatchId)) {
      await closeBatch();
      batchText = '';
      recoveredBatchId = undefined;
    }
  }

  async function shareList() {
    const lines = ['Fork It — Groceries', `${list.start} to ${list.end}`];
    for (const store of shareGroups) {
      lines.push('', store.name);
      for (const aisle of store.aisles) {
        if (aisle.label) lines.push(aisle.label);
        lines.push(...aisle.items.map((item) => `- ${groceryItemLabel(item, metric)}`));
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
    downloadCsv(`fork-it-groceries-${list.start}-to-${list.end}.csv`, exportGroceries(shareGroups, list.start, list.end, metric));
  }

  function groceryPdfSource() {
    flushSync(() => { printing = true; });
    const source = printDocument?.cloneNode(true) as HTMLElement | undefined;
    flushSync(() => { printing = false; });
    return source;
  }

  async function delivery() {
    const storeId = storeFilter;
    deliveryBusy = true;
    deliveryUrl = '';
    try {
      const result = await api<{ url: string }>('/api/grocery-delivery', 'POST', { workspace: view.workspaceId, revision: list.revision, storeId });
      if (storeId === storeFilter) {
        deliveryStore = storeId;
        deliveryUrl = result.url;
      }
    }
    catch (cause) { shareStatus = cause instanceof Error ? cause.message : 'The delivery link could not be created.'; }
    finally { deliveryBusy = false; }
  }
</script>

<svelte:window onbeforeprint={() => flushSync(() => { printing = true; })} onafterprint={() => { printing = false; }} />

{#snippet selectRow(item: ShoppingRow)}
  <label class="check-label touch-check row-selection">
    <input type="checkbox" aria-label={`Select ${item.row.name}`} checked={selectedKeys.has(selectionKey(item))} disabled={!canSelect || (!online && item.kind === 'generated')}
      onchange={() => toggleSelected([item])} />
  </label>
{/snippet}

<div class="grocery-screen">
<header class="page-heading"><div><h1>Groceries</h1><p>{count ? `${count} ${count === 1 ? 'item' : 'items'} to pick up` : 'Your shopping list, built from the plan.'}</p></div><button class="secondary" onclick={manage}><ListPlus size={19} /> Stores & staples</button></header>
<section class="grocery-controls">
  <div><strong>Shopping dates</strong> <span>{list.start} to {list.end}</span>
    {#if !online && syncDate}<small class="grocery-sync">Last synced <time datetime={syncDate.toISOString()}>{syncLabel.format(syncDate)}</time></small>{/if}
  </div>
  <div class="controls">
    <button class="secondary small" onclick={editRange} disabled={!online || busy}>Change dates</button>
    <button class="secondary small" onclick={resetList} disabled={!online || busy}>Reset list</button>
  </div>
</section>
<div class="grocery-layout">
<div class="shopping-tools">
<div class="grocery-entry">
  <form class="quick-add" onsubmit={add}><label class="sr-only" for="quick-add-item">Add grocery item</label><input id="quick-add-item" bind:value={itemText} maxlength="250" placeholder="e.g. 2 lemons" required disabled={!canShop} /><button class="primary" type="submit" disabled={!canShop || busy}><Plus size={18} /> Add item</button></form>
  <button class="quiet" type="button" bind:this={batchButton} aria-expanded={batchOpen} disabled={!canShop || busy}
    onclick={() => batchOpen ? closeBatch() : openBatch()}>Add multiple items</button>
</div>
<div class="form-grid">
  <label>Find grocery items<input type="search" bind:this={grocerySearch} bind:value={search} oninput={() => selection = []} /></label>
  <label>Shop by store<select value={storeFilter ?? 'all'} onchange={(event) => { selectedStore = event.currentTarget.value; deliveryUrl = ''; selection = []; }}>
    <option value="all">All stores ({needed.length} left)</option>
    {#each stores as store (store.id)}<option value={store.id}>{store.name} ({storeCounts.get(store.id) ?? 0} left)</option>{/each}
  </select></label>
</div>
<div class="controls">
  <MetricToggle {metric} disabled={!canShop || busy} change={(value) => dispatch({ type: 'unit-display', metric: value })} />
  {#if wakeSupported}
    <label class="check-label touch-check"><input type="checkbox" checked={wakeEnabled} onchange={(event) => setWake(event.currentTarget.checked)} /> Keep screen awake</label>
    {#if wakeEnabled && awake !== undefined}<small role="status">{awake ? 'Screen awake while shopping.' : 'This device could not keep the screen awake.'}</small>{/if}
  {/if}
</div>
<div class="purchased-view">
  <label for="purchased-view">Purchased items</label>
  <select id="purchased-view" bind:this={purchasedControl} value={purchasedView} onchange={(event) => savePurchasedView(event.currentTarget.value as PurchasedView)}>
    <option value="aisles">Show in their aisles</option>
    <option value="bottom">Group at the bottom</option>
    <option value="hidden">Hide purchased</option>
  </select>
</div>
<div class="controls">
  <button class="secondary small" bind:this={selectionButton} aria-expanded={bulkOpen} disabled={!bulkOpen && (!canShop || busy || !visibleBulkRows.length)}
    onclick={() => { if (bulkOpen) bulkOpen = false; else startSelection(); }}>{bulkOpen ? 'Done selecting' : 'Select items'}</button>
  {#if bulkStatus}<small role="status">{bulkStatus}</small>{/if}
</div>
{#if bulkOpen}
  <form class="recipe-filters stack" aria-label="Bulk edit groceries" onsubmit={applySelection}>
    {#if bulkChanged}
      <p role="status">The grocery list changed. Review it and select the items again.</p>
      <button type="button" class="secondary small" disabled={!canShop || busy} onclick={startSelection}>Select again</button>
    {:else}
      <div class="controls">
        <button type="button" class="secondary small" disabled={!canSelect || !visibleBulkRows.length}
          onclick={() => toggleSelected(visibleBulkRows)}>{allSelected(visibleBulkRows) ? 'Clear visible selection' : 'Select all visible'}</button>
        <small role="status">{selectedRows.length} selected</small>
      </div>
      <label>Action<select bind:value={bulkAction}>
        <option value="move" disabled={!online}>Move to a store or aisle</option><option value="remove" disabled={!online}>Remove from list</option>
        <option value="staples" disabled={!online}>Copy to Staples</option><option value="merge">Combine manual items</option>
      </select></label>
      {#if bulkAction === 'move'}
        <div class="form-grid">
          <label>Destination store<select bind:value={bulkStore} onchange={() => bulkAisle = ''}>{#each stores as store (store.id)}<option value={store.id}>{store.name}</option>{/each}</select></label>
          <label>Destination aisle<select bind:value={bulkAisle}><option value="">Unassigned</option>{#each stores.find((store) => store.id === bulkStore)?.aisles ?? [] as aisle}<option>{aisle}</option>{/each}</select></label>
        </div>
      {/if}
      {#if bulkAction === 'merge'}
        {#if manualMerge}
          <p>Combined item <strong>{displayGroceryAmount(manualMerge.amount, manualMerge.unit, metric)} {manualMerge.name}</strong></p>
        {:else}<p>Select two to {manualBatchLimit} manual items with the same name, compatible quantities, shopping status, store, and aisle.</p>{/if}
      {/if}
      <button class="primary" disabled={!canSelect || (bulkAction === 'merge' ? !manualMerge : !online || !selectedRows.length)}>Apply to selected</button>
    {/if}
  </form>
{/if}
<div class="grocery-share controls"><button class="secondary small" onclick={shareList}><Share2 size={16} /> Share list</button><button class="secondary small" disabled={!online} aria-expanded={showLink} onclick={() => showLink = !showLink}><Link size={16} /> View-only link</button><button class="secondary small" disabled={!count} onclick={downloadList}><Download size={16} /> Download CSV</button><PrintButton label="Print" getSource={groceryPdfSource} filename="fork-it-groceries.pdf" />{#if shareStatus}<small role="status">{shareStatus}</small>{/if}</div>
{#if showLink}{#key view.workspaceId}<GrocerySharing workspace={view.workspaceId} {online} />{/key}{/if}
{#if deliveryAvailable}<div class="grocery-share controls"><button class="secondary small" disabled={!online || deliveryBusy || !count} onclick={delivery}>{deliveryBusy ? 'Preparing link…' : 'Send unchecked items to Instacart'}</button>{#if deliveryUrl && deliveryStore === storeFilter}<a href={deliveryUrl} target="_blank" rel="noreferrer">Review items on Instacart</a>{/if}</div>{/if}
{#if groceryBatchDrafts.length}
  <section class="recipe-filters stack" aria-label="Saved grocery batches">
    <h3>Saved grocery batches</h3>
    {#each groceryBatchDrafts as draft (draft.id)}
      <div class="controls">
        <span>{draft.inputs[0]}{draft.inputs.length > 1 ? ` and ${draft.inputs.length - 1} more` : ''}</span>
        <button class="secondary" type="button" disabled={!canShop || busy} onclick={() => openBatch(draft)}>Review batch</button>
        <button class="quiet" type="button" disabled={busy} onclick={() => {
          if (confirm('Discard this saved grocery batch?')) {
            if (recoveredBatchId === draft.id) { batchText = ''; recoveredBatchId = undefined; }
            void discardGroceryBatch(draft.id);
          }
        }}>Discard</button>
      </div>
    {/each}
  </section>
{/if}
{#if batchOpen}
  <form class="recipe-filters stack" aria-label="Add multiple grocery items" onsubmit={addBatch}>
    <label>Grocery items<textarea bind:this={batchInput} bind:value={batchText} rows="5" aria-describedby="batch-format" required disabled={busy}></textarea></label>
    <small id="batch-format">Enter one item per line, up to {manualBatchLimit} items.</small>
    <div class="form-grid">
      <label>Batch store<select bind:value={batchStore} onchange={() => batchAisle = ''} disabled={busy}>
        <option value="saved">Use saved placements</option>
        {#each stores as store (store.id)}<option value={store.id}>{store.name}</option>{/each}
      </select></label>
      {#if batchStore && batchStore !== 'saved'}
        <label>Batch aisle<select bind:value={batchAisle} disabled={busy}>
          <option value="">No aisle assigned</option>
          {#each stores.find(({ id }) => id === batchStore)?.aisles ?? [] as aisle}<option>{aisle}</option>{/each}
        </select></label>
      {/if}
    </div>
    {#if batchError}<p role="alert">{batchError}</p>{/if}
    <div class="controls">
      <button class="primary" disabled={!canShop || busy}>Add items</button>
      <button class="quiet" type="button" disabled={busy} onclick={closeBatch}>Close editor</button>
    </div>
  </form>
{/if}
{#if list.lastRemovedManual}
  <div class="notice app-message"><span>Removed {list.lastRemovedManual.name}.</span><button class="secondary small" bind:this={undoRemovalButton} disabled={!canShop || busy} onclick={undoRemoval}>Undo removal</button></div>
{/if}
{#if editItem}<form class="recipe-filters stack" onsubmit={saveManual}>
  <label>Edit grocery item<input bind:value={editText} maxlength="250" required /></label><div class="form-grid"><label>Store<select bind:value={editStore} onchange={() => editAisle = ''}>{#each stores as store (store.id)}<option value={store.id}>{store.name}</option>{/each}</select></label><label>Aisle<select bind:value={editAisle}><option value="">Unassigned</option>{#each stores.find((store) => store.id === editStore)?.aisles ?? [] as aisle}<option>{aisle}</option>{/each}</select></label></div><div class="controls"><button class="primary" disabled={!canShop || busy || !editText.trim()}>Save item</button><button type="button" class="quiet" onclick={() => editItem = undefined}>Cancel</button></div>
</form>{/if}
{#if generatedEdit}
  <form class="recipe-filters stack" aria-label="Edit planned grocery item" onsubmit={(event) => { event.preventDefault(); void saveGeneratedEdit(); }}>
    <h3>Edit planned grocery item</h3>
    <p>Changes apply to this shopping list. The recipe keeps its ingredients and quantities.</p>
    <label>Item name<input bind:this={generatedEditName} bind:value={generatedEdit.name} maxlength="250" required /></label>
    <div class="form-grid">
      <label>Shopping quantity<input bind:value={generatedEdit.amount} maxlength="40" /></label>
      <label>Shopping unit<input bind:value={generatedEdit.unit} maxlength="60" /></label>
    </div>
    {#if generatedEditError}<p role="alert">{generatedEditError}</p>{/if}
    <div class="controls">
      <button class="primary" disabled={!canShop || busy}>Save list item</button>
      {#if generatedEdit.row.sources.some(({ id }) => list.itemOverrides?.[id])}
        <button type="button" class="secondary" disabled={!canShop || busy} onclick={() => saveGeneratedEdit(true)}>Use plan details</button>
      {/if}
      <button type="button" class="quiet" onclick={() => generatedEdit = undefined}>Cancel</button>
    </div>
  </form>
{/if}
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

</div>
<div class="shopping-list">
{#if !generated.length && !list.manual.length}
  <div class="empty"><ShoppingBasket size={32} /><h2>Nothing on the list yet</h2><p>Add an item above or plan a meal in this date range.</p></div>
{:else if !storeViews.length}
  <div class="empty" role="status"><h2>{visibleRows.length ? 'Nothing left to pick up in this view' : query ? 'No matching grocery items' : 'Nothing listed for this store'}</h2></div>
{:else}
  {#each storeViews as { store, groups } (store.id)}
    <section class="store-list"><h2>{store.name}</h2>
      {#if bulkOpen}
        {@const storeItems = groups.flatMap(({ items }) => items)}
        <button class="quiet bulk-group" aria-label={`Select store ${store.name}`} aria-pressed={allSelected(storeItems)}
          disabled={!canSelect || !selectableRows(storeItems).length} onclick={() => toggleSelected(storeItems)}>{allSelected(storeItems) ? 'Clear store selection' : 'Select store'}</button>
      {/if}
      {#each groups as group (group.key)}
        {#if group.label}<h3 class="aisle">{group.label}</h3>{/if}
        {#if bulkOpen}
          <button class="quiet bulk-group" aria-label={`Select ${group.label || 'Unassigned'} group at ${store.name}`} aria-pressed={allSelected(group.items)}
            disabled={!canSelect || !selectableRows(group.items).length} onclick={() => toggleSelected(group.items)}>{allSelected(group.items) ? 'Clear group selection' : 'Select group'}</button>
        {/if}
        {#each group.items as item (selectionKey(item))}
          {#if item.kind === 'generated'}
            {@const { row, state } = item}
            <div class="grocery-row" class:done={state.status === 'checked' || state.status === 'skipped'}>
              {#if bulkOpen}{@render selectRow(item)}{:else}<button class="grocery-check" aria-label={`${state.status === 'checked' ? 'Uncheck' : 'Check off'} ${row.name}`} aria-pressed={state.status === 'checked'} disabled={!canShop || busy} onclick={(event) => togglePurchase(event.currentTarget, () => generatedAction(row, state.status === 'checked' || state.status === 'skipped' ? 'uncheck' : 'check'))}>{#if state.status === 'checked'}<Check size={17} />{:else if state.status === 'skipped'}<Undo2 size={15} />{/if}</button>{/if}
              <div class="grocery-detail"><button class="row-label" aria-label={`Sources for ${row.name}`} aria-expanded={expanded.includes(row.key)} onclick={() => expanded = expanded.includes(row.key) ? expanded.filter((key) => key !== row.key) : [...expanded, row.key]}><strong>{row.name}</strong><ChevronDown size={15} /></button>
                {#if expanded.includes(row.key)}<ul class="sources">{#each row.sources as source (source.id)}
                  {@const meal = meals.get(source.id.split('/', 1)[0])}
                  <li>{#if meal}<button class="quiet source-meal" aria-label={`Open meal ${source.source}, ${meal.slot}`} onclick={() => openMeal(meal)}>{displayGroceryAmount(source.amount, source.unit, metric)} {source.source}</button>
                  {:else}{displayGroceryAmount(source.amount, source.unit, metric)} {source.source}{/if}</li>
                {/each}</ul>{/if}
                {#if expanded.includes(row.key) && !bulkOpen}
                  <div class="controls">
                    <button class="quiet" disabled={!canShop || busy} onclick={() => editGenerated(row)}>Edit list item</button>
                    <button class="quiet" disabled={!online || busy} onclick={() => move(row)}>Change placement</button>
                  </div>
                {/if}
                {#if state.status === 'partial'}<small>Still needed</small>{/if}
              </div>
              <span class="grocery-amount">{displayGroceryAmount(state.status === 'partial' ? state.remaining : row.amount, row.unit, metric)}</span>
              {#if !bulkOpen}<button class="quiet" disabled={!canShop || busy} onclick={() => generatedAction(row, state.status === 'skipped' ? 'uncheck' : 'skip')}>{state.status === 'skipped' ? 'Restore' : 'Skip'}</button>{/if}
            </div>
          {:else}
            {@const { row } = item}
            <div class="grocery-row" class:done={row.status !== 'needed'}>
              {#if bulkOpen}{@render selectRow(item)}{:else}<button id={`manual-check-${row.id}`} class="grocery-check" aria-label={`${row.status === 'checked' ? 'Uncheck' : 'Check off'} ${row.name}`} aria-pressed={row.status === 'checked'} disabled={!canShop || busy} onclick={(event) => togglePurchase(event.currentTarget, () => manualAction(row, row.status === 'checked' ? 'needed' : 'checked'))}>{#if row.status === 'checked'}<Check size={17} />{/if}</button>{/if}
              <div class="grocery-detail"><strong>{row.name}</strong><small>{row.status === 'skipped' ? 'Skipped' : 'Added item'}</small></div><span class="grocery-amount">{displayGroceryAmount(row.amount, row.unit, metric)}</span>
              {#if !bulkOpen}<div class="controls manual-tools"><button class="quiet" disabled={!canShop || busy} onclick={() => edit(row)}>Edit</button><button class="quiet" disabled={!canShop || busy} onclick={() => manualAction(row, row.status === 'skipped' ? 'needed' : 'skipped')}>{row.status === 'skipped' ? 'Restore' : 'Skip'}</button><button class="quiet" disabled={!canShop || busy} onclick={(event) => removeManual(row, event.currentTarget)}>Remove</button></div>{/if}
            </div>
          {/if}
        {/each}
      {/each}
    </section>
  {/each}
{/if}
</div>
</div>

<style>
  .purchased-view { display: grid; gap: .36rem; }
  .row-selection { justify-content: center; }
  .bulk-group { margin-inline: .75rem; }
</style>
</div>

{#if printing}
  <GroceryOutput groups={shareGroups} start={list.start} end={list.end} {metric} printOnly bind:element={printDocument} />
{/if}
