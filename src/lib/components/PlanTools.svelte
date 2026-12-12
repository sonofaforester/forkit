<script lang="ts">
  import { CalendarPlus, Snowflake, X } from '@lucide/svelte';
  import ShareContent from './ShareContent.svelte';
  import type { Change } from '$lib/domain/commands';
  import { addDays, weekStart } from '$lib/domain/dates';
  import { slots, type MealSlot, type WorkspaceView } from '$lib/domain/model';

  let { view, day, dispatch, close, jump }: { view: WorkspaceView; day: string; dispatch: (change: Change) => Promise<boolean>; close: () => void; jump: (day: string) => void } = $props();
  const initial = () => day;
  let menuName = $state('');
  let target = $state(addDays(weekStart(initial()), 7));
  let tool: 'menus' | 'freezer' | 'bulk' = $state('menus');
  let source = $state('');
  let batchId = $state('');
  let freezerDay = $state(initial());
  let slot: MealSlot = $state('Dinner');
  let portions: number | undefined = $state(4);
  let addPrep = $state(false);
  let newSlot = $state('');
  let adjustBatch = $state('');
  let adjusted: number | undefined = $state(undefined);
  const start = $derived(weekStart(day));
</script>

<div class="dialog-heading"><h2>Planning tools</h2><button class="icon-button" aria-label="Close" onclick={close}><X size={20} /></button></div>
<div class="controls"><button class="secondary small" aria-pressed={tool === 'menus'} onclick={() => tool = 'menus'}><CalendarPlus size={16} /> Menus</button><button class="secondary small" aria-pressed={tool === 'freezer'} onclick={() => tool = 'freezer'}><Snowflake size={16} /> Freezer</button><button class="secondary small" aria-pressed={tool === 'bulk'} onclick={() => tool = 'bulk'}>Move or swap weeks</button></div>

{#if tool === 'menus'}
  <form class="stack" onsubmit={async (event) => { event.preventDefault(); if (await dispatch({ type: 'menu-save', id: crypto.randomUUID(), name: menuName, start })) menuName = ''; }}><label>Save this week as a menu<input bind:value={menuName} placeholder="Weeknight favorites" required maxlength="250" /></label><button class="primary">Save menu</button></form>
  <h3>Saved menus</h3>
  {#if view.menus.length}<label>Apply to starting date<input type="date" bind:value={target} required /></label>{:else}<p>Save a week to use it again.</p>{/if}
  {#each view.menus as menu (menu.id)}<div class="controls"><strong>{menu.name}</strong><small>{menu.entries} entries</small><button class="secondary small" disabled={!target || !menu.entries} onclick={async () => { if (await dispatch({ type: 'menu-apply', id: menu.id, start: target })) { jump(target); close(); } }}>Apply</button><button class="quiet" onclick={() => dispatch({ type: 'menu-remove', id: menu.id })}>Remove</button>{#if menu.entries}<ShareContent workspace={view.workspaceId} kind="menu" id={menu.id} />{/if}</div>{/each}
{:else if tool === 'freezer'}
  <form class="stack" onsubmit={async (event) => {
    event.preventDefault(); if (!portions) return;
    if (batchId ? await dispatch({ type: 'freezer-plan', id: crypto.randomUUID(), batchId, day: freezerDay, slot, portions }) : await dispatch({ type: 'freezer-prep', id: crypto.randomUUID(), recipeId: source, day: freezerDay, slot, portions, addPrepMeal: addPrep })) { jump(freezerDay); if (batchId) close(); }
  }}>
    <label>Batch<select bind:value={batchId}><option value="">Add a new freezer batch</option>{#each view.freezer as batch (batch.id)}<option value={batch.id} disabled={batch.available < 1}>{batch.name} — {batch.available} of {batch.total} portions available</option>{/each}</select></label>
    {#if !batchId}<label>Recipe<select bind:value={source} required><option value="">Choose a recipe</option>{#each view.recipes.filter((recipe) => !recipe.onlyMe) as recipe (recipe.id)}<option value={recipe.id}>{recipe.title}</option>{/each}</select></label><label class="check-label"><input type="checkbox" bind:checked={addPrep} /> Include a scaled prep meal on the plan</label>{/if}
    <div class="form-grid"><label>{batchId ? 'Meal date' : 'Frozen on'}<input type="date" bind:value={freezerDay} required /></label><label>Portions<input type="number" min="1" max="1000" bind:value={portions} required /></label><label>Mealtime<select bind:value={slot}>{#each view.mealSlots ?? slots as value}<option>{value}</option>{/each}</select></label></div>
    <button class="primary">{batchId ? 'Plan frozen meal' : 'Add batch'}</button>
  </form>
  {#if view.freezer.length}
    <form class="stack" onsubmit={async (event) => { event.preventDefault(); if (adjusted !== undefined && await dispatch({ type: 'freezer-adjust', batchId: adjustBatch, available: adjusted })) { adjustBatch = ''; adjusted = undefined; } }}>
      <h3>Adjust freezer stock</h3><label>Batch to adjust<select bind:value={adjustBatch} onchange={() => adjusted = view.freezer.find((batch) => batch.id === adjustBatch)?.available} required><option value="">Choose batch</option>{#each view.freezer as batch (batch.id)}<option value={batch.id}>{batch.name} · {batch.frozenDay}</option>{/each}</select></label><label>Available portions<input type="number" min="0" max="1000" bind:value={adjusted} required /></label><button class="secondary">Update available portions</button>
    </form>
  {/if}
{:else}
  <div class="stack"><label>Destination start date<input type="date" bind:value={target} required /></label><p>Move this week to the destination, or exchange the two nonoverlapping weeks.</p><div class="controls"><button class="primary" disabled={!target} onclick={async () => { if (await dispatch({ type: 'plan-bulk', sourceStart: start, targetStart: target, action: 'move' })) { jump(target); close(); } }}>Move week</button><button class="secondary" disabled={!target} onclick={async () => { if (await dispatch({ type: 'plan-bulk', sourceStart: start, targetStart: target, action: 'swap' })) { jump(target); close(); } }}>Swap weeks</button></div></div>
{/if}

<form class="stack" onsubmit={async (event) => { event.preventDefault(); if (await dispatch({ type: 'meal-slot-add', name: newSlot })) newSlot = ''; }}><h3>Custom mealtimes</h3><label>Mealtime name<input bind:value={newSlot} required maxlength="40" placeholder="Brunch" /></label><button class="secondary">Add mealtime</button></form>
