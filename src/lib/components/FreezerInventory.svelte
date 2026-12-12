<script lang="ts">
  import { Snowflake } from '@lucide/svelte';
  import { tick } from 'svelte';
  import type { Change } from '$lib/domain/commands';
  import { displayDay } from '$lib/domain/dates';
  import { slots, type FreezerBatch, type MealSlot, type WorkspaceView } from '$lib/domain/model';
  import { recipesForPlanning } from '$lib/domain/recipe-discovery';
  import PlannerRecipeFilters from './PlannerRecipeFilters.svelte';

  let { view, day, today, online, disabled, dispatch, scheduled, planning }: {
    view: WorkspaceView; day: string; today: string; online: boolean; disabled: boolean;
    dispatch: (change: Change) => Promise<boolean>; scheduled: (day: string) => void;
    planning?: { slot: MealSlot; back: () => void };
  } = $props();
  let mode = $state<'inventory' | 'add' | 'plan' | 'adjust'>('inventory');
  let query = $state('');
  let showUnavailable = $state(false);
  let batchId = $state('');
  let observedAvailable = $state(0);
  const initialDate = () => planning ? day : '';
  let date = $state(initialDate());
  let portions = $state<number>();
  const initialSlot = () => planning?.slot ?? 'Dinner';
  let slot = $state<MealSlot>(initialSlot());
  let recipeId = $state('');
  let addPrep = $state(false);
  let recipeQuery = $state('');
  let recipeCollection = $state('all');
  let heading = $state<HTMLHeadingElement>();
  let status = $state('');
  const readOnly = $derived(!online || disabled);
  const batch = $derived(view.freezer.find(({ id }) => id === batchId));
  const recipeOptions = $derived(recipesForPlanning(view.recipes, recipeQuery, recipeCollection, view.savedSearches ?? [], today));
  const recipe = $derived(recipeOptions.find(({ id }) => id === recipeId));
  const groups = $derived.by(() => {
    const byRecipe = new Map<string, FreezerBatch[]>();
    const candidates = planning ? view.freezer.filter((item) => item.available > 0 && date && item.frozenDay <= date) : view.freezer;
    const newestFirst = [...candidates].sort((a, b) => b.frozenDay.localeCompare(a.frozenDay) || a.id.localeCompare(b.id));
    for (const item of newestFirst) {
      const group = byRecipe.get(item.recipeId);
      if (group) group.push(item);
      else byRecipe.set(item.recipeId, [item]);
    }
    const search = query.trim().toLowerCase();
    return Array.from(byRecipe.values(), (items) => ({
      id: items[0].recipeId, name: items[0].name, available: items.reduce((sum, item) => sum + item.available, 0),
      batches: items.filter(({ available }) => showUnavailable || available > 0)
        .sort((a, b) => a.frozenDay.localeCompare(b.frozenDay) || a.id.localeCompare(b.id))
    })).filter((group) => group.batches.length && (group.name.toLowerCase().includes(search)
      || group.batches.some(({ name }) => name.toLowerCase().includes(search))))
      .sort((a, b) => a.name.localeCompare(b.name));
  });

  async function show(next: typeof mode) {
    mode = next;
    await tick();
    heading?.focus();
  }

  function startAdd() {
    status = '';
    recipeId = '';
    recipeCollection = 'all';
    recipeQuery = '';
    addPrep = false;
    date = day;
    portions = 4;
    slot = 'Dinner';
    void show('add');
  }

  function startBatch(item: FreezerBatch, next: 'plan' | 'adjust') {
    status = '';
    batchId = item.id;
    observedAvailable = item.available;
    if (!planning) date = day < item.frozenDay ? item.frozenDay : day;
    portions = next === 'adjust' ? item.available : 1;
    if (!planning) slot = 'Dinner';
    void show(next);
  }

  function changeRecipeFilters(search: string, collection: string) {
    recipeQuery = search;
    recipeCollection = collection;
    if (!recipe) { recipeId = ''; addPrep = false; }
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (readOnly || portions === undefined) return;
    if (mode === 'plan' && batch) {
      if (await dispatch({ type: 'freezer-plan', id: crypto.randomUUID(), batchId, day: date, slot, portions })) scheduled(date);
    } else if (mode === 'adjust' && batch) {
      if (await dispatch({ type: 'freezer-adjust', batchId, available: portions, expectedAvailable: observedAvailable })) {
        status = 'Freezer stock updated.';
        await show('inventory');
      }
    } else if (mode === 'add' && recipe && await dispatch({ type: 'freezer-prep', id: crypto.randomUUID(), recipeId, day: date, slot, portions, addPrepMeal: addPrep })) {
      status = 'Freezer batch added.';
      await show('inventory');
    }
  }
</script>

{#if !online}<p class="notice" role="status">Reconnect to change freezer stock or schedule a frozen meal.</p>{/if}
{#if status}<p class="notice" role="status">{status}</p>{/if}
{#if mode === 'inventory'}
  <div class="controls freezer-inventory-header">
    <h3 tabindex="-1" bind:this={heading}><Snowflake size={21} aria-hidden="true" /> {planning ? 'Choose a freezer batch' : 'Freezer inventory'}</h3>
    {#if planning}<button class="quiet" type="button" onclick={planning.back}>Back to add to plan</button>
    {:else}<button class="primary" type="button" disabled={readOnly || !view.recipes.some(({ onlyMe }) => !onlyMe)} onclick={startAdd}>New freezer batch</button>{/if}
  </div>
  {#if view.freezer.length}
    <div class="form-grid">
      <label>Find frozen recipes<input type="search" bind:value={query} maxlength="250" /></label>
      {#if planning}<label>Meal date<input type="date" bind:value={date} required /></label>
      {:else}<label class="check-label touch-check"><input type="checkbox" bind:checked={showUnavailable} /> Include batches with no portions left</label>{/if}
    </div>
    {#each groups as group (group.id)}
      <section class="freezer-recipe">
        <header><h4>{group.name}</h4><small>{group.available} available across {group.batches.length} {group.batches.length === 1 ? 'batch' : 'batches'}</small></header>
        <ul>
          {#each group.batches as item (item.id)}
            <li>
              <div>
                {#if item.name !== group.name}<strong>{item.name}</strong>{/if}
                <p>Frozen on <time datetime={item.frozenDay}>{displayDay(item.frozenDay, { dateStyle: 'medium' })}</time></p>
                <small>{item.available} available · {item.total - item.available} reserved or used</small>
              </div>
              <div class="controls">
                <button class="secondary" type="button" aria-label={`Plan meal from ${item.name} frozen on ${item.frozenDay}`} disabled={readOnly || item.available < 1}
                  onclick={() => startBatch(item, 'plan')}>Plan meal</button>
                {#if !planning}<button class="quiet" type="button" aria-label={`Adjust stock for ${item.name} frozen on ${item.frozenDay}`} disabled={readOnly}
                  onclick={() => startBatch(item, 'adjust')}>Adjust stock</button>{/if}
              </div>
            </li>
          {/each}
        </ul>
      </section>
    {:else}<p>{planning ? 'No matching batches available on this date.' : 'No matching freezer batches.'}</p>{/each}
  {:else}<p>No freezer batches yet.</p>{/if}
{:else}
  <button class="quiet" type="button" onclick={() => show('inventory')}>{planning ? 'Back to freezer batches' : 'Back to freezer inventory'}</button>
  <h3 tabindex="-1" bind:this={heading}>{mode === 'add' ? 'New freezer batch' : mode === 'plan' ? 'Plan frozen meal' : 'Adjust freezer stock'}</h3>
  {#if batch && mode !== 'add'}
    <p>{batch.name}</p>
    <p>Frozen on {batch.frozenDay}. {batch.available} available, {batch.total - batch.available} reserved or used.</p>
  {/if}
  <form class="stack" onsubmit={submit}>
    {#if mode === 'add'}
      <PlannerRecipeFilters query={recipeQuery} collection={recipeCollection} searches={view.savedSearches ?? []} change={changeRecipeFilters} />
      <label>Recipe<select bind:value={recipeId} required onchange={() => addPrep = false}>
        <option value="">Choose a recipe</option>{#each recipeOptions as item (item.id)}<option value={item.id}>{item.title}</option>{/each}
      </select></label>
      <label class="check-label touch-check"><input type="checkbox" bind:checked={addPrep} disabled={!recipe?.servings} /> Include a scaled prep meal on the plan</label>
    {/if}
    <div class="form-grid">
      {#if mode !== 'adjust'}<label>{mode === 'add' ? 'Frozen on' : 'Meal date'}<input type="date" bind:value={date} min={mode === 'plan' ? batch?.frozenDay : undefined} required /></label>{/if}
      <label>{mode === 'adjust' ? 'Available portions' : 'Portions'}<input type="number" min={mode === 'adjust' ? 0 : 1}
        max={mode === 'plan' ? Math.min(1000, batch?.available ?? 0) : 1000} bind:value={portions} required /></label>
      {#if mode === 'plan' || (mode === 'add' && addPrep)}
        <label>Mealtime<select bind:value={slot}>{#each view.mealSlots ?? slots as value (value)}<option>{value}</option>{/each}</select></label>
      {/if}
    </div>
    <button class="primary" disabled={readOnly || (mode === 'add' ? !recipe : !batch)}>
      {mode === 'add' ? 'Add batch' : mode === 'plan' ? 'Plan frozen meal' : 'Update available portions'}
    </button>
  </form>
{/if}

<style>
  .freezer-inventory-header { justify-content: space-between; }
  .freezer-inventory-header h3 { display: inline-flex; align-items: center; gap: .45rem; }
  .freezer-recipe { border: 1px solid var(--line); border-radius: 10px; padding: .8rem; }
  .freezer-recipe h4, .freezer-recipe p { margin: 0; overflow-wrap: anywhere; }
  .freezer-recipe ul { padding: 0; margin: .55rem 0 0; list-style: none; }
  .freezer-recipe li { display: flex; align-items: center; flex-wrap: wrap; justify-content: space-between; gap: .6rem; border-top: 1px solid var(--line); padding: .65rem 0; }
  .freezer-recipe li:last-child { padding-bottom: 0; }
</style>
