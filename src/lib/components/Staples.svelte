<script lang="ts">
  import type { Change } from '$lib/domain/commands';
  import { sameStaple, type Staple, type Store } from '$lib/domain/model';

  let { staples, stores, listId, online, canShop, busy, dispatch }: {
    staples: Staple[]; stores: Store[]; listId: string; online: boolean; canShop: boolean; busy: boolean; dispatch: (change: Change) => Promise<boolean>;
  } = $props();
  let editing: Staple | undefined = $state();
  let name = $state('');
  let storeId = $state('');
  let aisle = $state('');
  let nameInput: HTMLInputElement | undefined = $state();
  type BulkAction = 'copy' | 'move' | 'remove';
  let selecting = $state(false);
  let selected = $state<Staple[]>([]);
  let groupStore = $state('all');
  let groupAisle = $state('all');
  let bulkAction = $state<BulkAction>('copy');
  let destinationStore = $state('saved');
  let destinationAisle = $state('');
  let bulkStatus = $state('');
  const availableAisles = $derived(stores.find((store) => store.id === storeId)?.aisles ?? []);
  const groupAisles = $derived(stores.find((store) => store.id === groupStore)?.aisles ?? []);
  const destinationAisles = $derived(stores.find((store) => store.id === destinationStore)?.aisles ?? []);
  const group = $derived(staples.filter((item) => (groupStore === 'all' || item.storeId === groupStore) && (groupAisle === 'all' || item.aisle === groupAisle)));
  const selectedIds = $derived(new Set(selected.map(({ id }) => id)));
  const groupSelected = $derived(group.length > 0 && group.every(({ id }) => selectedIds.has(id)));
  const selectionChanged = $derived.by(() => {
    const current = new Map(staples.map((item) => [item.id, item]));
    return selected.some((item) => !sameStaple(current.get(item.id), item));
  });

  function edit(staple?: Staple) {
    editing = staple;
    name = staple?.name ?? '';
    storeId = staple?.storeId ?? '';
    aisle = staple?.aisle ?? '';
    if (staple) nameInput?.focus();
  }

  async function save(event: SubmitEvent) {
    event.preventDefault();
    const fields = { name, storeId, aisle };
    const change: Change = editing
      ? { type: 'staple-edit', id: editing.id, previous: { name: editing.name, storeId: editing.storeId, aisle: editing.aisle }, ...fields }
      : { type: 'staple-add', id: crypto.randomUUID(), ...fields };
    if (await dispatch(change)) edit();
  }

  function toggleSelection(items: Staple[]) {
    const clear = items.every(({ id }) => selectedIds.has(id));
    const next = new Map(selected.map((item) => [item.id, item]));
    for (const item of items) {
      if (clear) next.delete(item.id);
      else if (!next.has(item.id)) next.set(item.id, { ...item });
    }
    selected = [...next.values()];
  }

  function setBulkAction(action: BulkAction) {
    bulkAction = action;
    destinationStore = action === 'copy' ? 'saved' : '';
    destinationAisle = '';
  }

  async function applyBulk(event: SubmitEvent) {
    event.preventDefault();
    if (busy || selectionChanged || !selected.length || (bulkAction === 'copy' ? !canShop : !online)) return;
    if (bulkAction === 'remove' && !confirm(`Remove ${selected.length} selected staples?`)) return;
    const destination = { storeId: destinationStore === 'saved' ? '' : destinationStore, aisle: destinationAisle };
    const change: Change = bulkAction === 'copy'
      ? { type: 'staple-copy', listId, items: selected.map((item) => ({ ...item, copyId: crypto.randomUUID() })), destination: destinationStore === 'saved' ? null : destination }
      : { type: 'staple-bulk', items: selected, action: bulkAction === 'move' ? { type: 'move', destination } : { type: 'remove' } };
    if (await dispatch(change)) {
      const result = bulkAction === 'copy' ? 'added to the grocery list' : bulkAction === 'move' ? 'moved' : 'removed';
      bulkStatus = online || bulkAction === 'copy' ? `${selected.length} ${selected.length === 1 ? 'staple' : 'staples'} ${result}.` : 'Staple changes will sync when you reconnect.';
      if (bulkAction === 'remove' && editing && selectedIds.has(editing.id)) edit();
      selected = [];
      selecting = false;
    }
  }
</script>

<section class="stack" aria-labelledby="staples-heading">
  <h3 id="staples-heading">Staples</h3>
  {#if !selecting}<form class="stack" onsubmit={save}>
    <label>Staple<input bind:this={nameInput} bind:value={name} required maxlength="250" placeholder="Save a frequent purchase" /></label>
    {#if stores.length}
      <div class="form-grid">
        <label>Staple store<select bind:value={storeId} onchange={() => aisle = ''}>
          <option value="">Unassigned</option>{#each stores as store (store.id)}<option value={store.id}>{store.name}</option>{/each}
        </select></label>
        {#if availableAisles.length}<label>Staple aisle<select bind:value={aisle}>
          <option value="">Unassigned</option>{#each availableAisles as value}<option>{value}</option>{/each}
        </select></label>{/if}
      </div>
    {/if}
    <div class="controls"><button class="primary" disabled={!online || busy}>{editing ? 'Save changes' : 'Save staple'}</button>
      {#if editing}<button class="quiet" type="button" onclick={() => edit()}>Cancel edit</button>{/if}
    </div>
  </form>{/if}
  {#if staples.length || selecting}
    <div class="controls">
      <button class="secondary small" aria-expanded={selecting} disabled={busy || (!selecting && !canShop)} onclick={() => {
        selecting = !selecting;
        selected = [];
        if (selecting) { bulkStatus = ''; setBulkAction('copy'); }
      }}>{selecting ? 'Done selecting' : 'Select staples'}</button>
      {#if bulkStatus}<small role="status">{bulkStatus}</small>{/if}
    </div>
  {/if}
  {#if selecting}
    <form class="recipe-filters stack" aria-label="Bulk edit staples" onsubmit={applyBulk}>
      {#if selectionChanged}
        <p role="status">The selected staples changed. Review them and select the items again.</p>
        <button type="button" class="secondary small" onclick={() => selected = []}>Select staples again</button>
      {:else}
        <div class="form-grid">
          <label>Store to select<select bind:value={groupStore} onchange={() => groupAisle = 'all'}>
            <option value="all">All stores</option><option value="">Unassigned</option>{#each stores as store (store.id)}<option value={store.id}>{store.name}</option>{/each}
          </select></label>
          {#if groupAisles.length}<label>Aisle to select<select bind:value={groupAisle}>
            <option value="all">All aisles</option><option value="">Unassigned</option>{#each groupAisles as aisle}<option>{aisle}</option>{/each}
          </select></label>{/if}
        </div>
        <div class="controls">
          <button type="button" class="secondary small" disabled={busy || !group.length} aria-pressed={groupSelected}
            onclick={() => toggleSelection(group)}>{groupSelected ? 'Clear matching selection' : 'Select matching staples'}</button>
          <small role="status">{selected.length} selected</small>
        </div>
        <label>Staple action<select value={bulkAction} onchange={(event) => setBulkAction(event.currentTarget.value as BulkAction)}>
          <option value="copy">Add to grocery list</option><option value="move" disabled={!online}>Move saved staples</option><option value="remove" disabled={!online}>Remove saved staples</option>
        </select></label>
        {#if bulkAction !== 'remove'}<div class="form-grid">
          <label>Destination store<select bind:value={destinationStore} onchange={() => destinationAisle = ''}>
            {#if bulkAction === 'copy'}<option value="saved">Use saved stores and aisles</option>{/if}
            <option value="">Unassigned</option>{#each stores as store (store.id)}<option value={store.id}>{store.name}</option>{/each}
          </select></label>
          {#if destinationAisles.length}<label>Destination aisle<select bind:value={destinationAisle}>
            <option value="">Unassigned</option>{#each destinationAisles as aisle}<option>{aisle}</option>{/each}
          </select></label>{/if}
        </div>{/if}
        <button class="primary" disabled={!selected.length || busy || (bulkAction === 'copy' ? !canShop : !online)}>Apply to selected staples</button>
      {/if}
    </form>
  {/if}
  {#if staples.length}
    <ul class="stack" aria-label="Saved staples">
      {#each staples as staple (staple.id)}
        {@const store = stores.find((item) => item.id === staple.storeId)}
        <li class="controls">
          {#if selecting}<label class="check-label touch-check"><input type="checkbox" aria-label={`Select ${staple.name}`} checked={selectedIds.has(staple.id)} disabled={busy || selectionChanged} onchange={() => toggleSelection([staple])} /></label>{/if}
          <strong>{staple.name}</strong>{#if store}<small>{store.name}{staple.aisle ? ` · ${staple.aisle}` : ''}</small>{/if}
          {#if !selecting}
          <button class="secondary small" disabled={!canShop || busy} onclick={() => dispatch({ type: 'manual-add', listId, id: crypto.randomUUID(), input: staple.name, storeId: staple.storeId, aisle: staple.aisle })}>Add to list</button>
          <button class="quiet" disabled={!online || busy} onclick={() => edit(staple)}>Edit</button>
          <button class="quiet" disabled={!online || busy} onclick={async () => { if (await dispatch({ type: 'staple-remove', id: staple.id }) && editing?.id === staple.id) edit(); }}>Remove</button>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</section>
