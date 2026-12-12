<script lang="ts">
  import type { Change } from '$lib/domain/commands';
  import type { Staple, Store } from '$lib/domain/model';

  let { staples, stores, listId, online, canShop, busy, dispatch }: {
    staples: Staple[]; stores: Store[]; listId: string; online: boolean; canShop: boolean; busy: boolean; dispatch: (change: Change) => Promise<boolean>;
  } = $props();
  let editing: Staple | undefined = $state();
  let name = $state('');
  let storeId = $state('');
  let aisle = $state('');
  let nameInput: HTMLInputElement;
  const availableAisles = $derived(stores.find((store) => store.id === storeId)?.aisles ?? []);

  function edit(staple?: Staple) {
    editing = staple;
    name = staple?.name ?? '';
    storeId = staple?.storeId ?? '';
    aisle = staple?.aisle ?? '';
    if (staple) nameInput.focus();
  }

  async function save(event: SubmitEvent) {
    event.preventDefault();
    const fields = { name, storeId, aisle };
    const change: Change = editing
      ? { type: 'staple-edit', id: editing.id, previous: { name: editing.name, storeId: editing.storeId, aisle: editing.aisle }, ...fields }
      : { type: 'staple-add', id: crypto.randomUUID(), ...fields };
    if (await dispatch(change)) edit();
  }
</script>

<section class="stack" aria-labelledby="staples-heading">
  <h3 id="staples-heading">Staples</h3>
  <form class="stack" onsubmit={save}>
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
  </form>
  {#if staples.length}
    <ul class="stack" aria-label="Saved staples">
      {#each staples as staple (staple.id)}
        {@const store = stores.find((item) => item.id === staple.storeId)}
        <li class="controls">
          <strong>{staple.name}</strong>{#if store}<small>{store.name}{staple.aisle ? ` · ${staple.aisle}` : ''}</small>{/if}
          <button class="secondary small" disabled={!canShop || busy} onclick={() => dispatch({ type: 'manual-add', listId, id: crypto.randomUUID(), input: staple.name, storeId: staple.storeId, aisle: staple.aisle })}>Add to list</button>
          <button class="quiet" disabled={!online || busy} onclick={() => edit(staple)}>Edit</button>
          <button class="quiet" disabled={!online || busy} onclick={async () => { if (await dispatch({ type: 'staple-remove', id: staple.id }) && editing?.id === staple.id) edit(); }}>Remove</button>
        </li>
      {/each}
    </ul>
  {/if}
</section>
