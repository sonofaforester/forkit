<script lang="ts">
  import { CalendarPlus, Snowflake, X } from '@lucide/svelte';
  import { tick } from 'svelte';
  import ShareContent from './ShareContent.svelte';
  import MealSlotLabel from './MealSlotLabel.svelte';
  import { api } from '$lib/client/requests';
  import type { Change } from '$lib/domain/commands';
  import { addDays, displayDay, weekStart } from '$lib/domain/dates';
  import { slots, type MealSlot, type MenuPreview, type WorkspaceView } from '$lib/domain/model';

  let { view, day, dispatch, close, jump }: { view: WorkspaceView; day: string; dispatch: (change: Change) => Promise<boolean>; close: () => void; jump: (day: string) => void } = $props();
  const initial = () => day;
  let menuName = $state('');
  const initialWeek = () => weekStart(day, view.weekStartsOn);
  let target = $state(addDays(initialWeek(), 7));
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
  let preview: MenuPreview | undefined = $state();
  let previewHeading: HTMLHeadingElement | undefined = $state();
  let previewButton: HTMLButtonElement | undefined;
  let loadingPreview = $state(false);
  let applyingMenu = $state(false);
  let previewIssue = $state('');
  const start = $derived(weekStart(day, view.weekStartsOn));

  async function previewMenu(id: string, button: HTMLButtonElement) {
    const date = target;
    preview = undefined;
    previewIssue = '';
    previewButton = button;
    loadingPreview = true;
    try {
      const params = new URLSearchParams({ workspace: view.workspaceId, menu: id, start: date });
      const result = await api<MenuPreview>(`/api/menu-preview?${params}`);
      if (target === date && tool === 'menus') { preview = result; await tick(); previewHeading?.focus(); }
    } catch (cause) {
      if (target === date) previewIssue = cause instanceof Error ? cause.message : 'The menu preview could not be loaded.';
    } finally { loadingPreview = false; }
  }

  async function applyMenu() {
    if (!preview?.additions.length || preview.start !== target || applyingMenu) return;
    const { id, start, fingerprint } = preview;
    applyingMenu = true;
    try {
      if (await dispatch({ type: 'menu-apply', id, start, previewFingerprint: fingerprint })) { jump(start); close(); }
      else { preview = undefined; previewButton?.focus(); }
    } finally { applyingMenu = false; }
  }
</script>

<div class="dialog-heading"><h2>Planning tools</h2><button class="icon-button" aria-label="Close" onclick={close}><X size={20} /></button></div>
<div class="controls"><button class="secondary small" aria-pressed={tool === 'menus'} onclick={() => tool = 'menus'}><CalendarPlus size={16} /> Menus</button><button class="secondary small" aria-pressed={tool === 'freezer'} onclick={() => tool = 'freezer'}><Snowflake size={16} /> Freezer</button><button class="secondary small" aria-pressed={tool === 'bulk'} onclick={() => tool = 'bulk'}>Move or swap weeks</button></div>

{#if tool === 'menus'}
  <form class="stack" onsubmit={async (event) => { event.preventDefault(); if (await dispatch({ type: 'menu-save', id: crypto.randomUUID(), name: menuName, start })) menuName = ''; }}><label>Save this week as a menu<input bind:value={menuName} placeholder="Weeknight favorites" required maxlength="250" /></label><button class="primary">Save menu</button></form>
  <h3>Saved menus</h3>
  {#if view.menus.length}<label>Apply to starting date<input type="date" bind:value={target} required oninput={() => { preview = undefined; previewIssue = ''; }} /></label>{:else}<p>Save a week to use it again.</p>{/if}
  {#each view.menus as menu (menu.id)}<div class="controls"><strong>{menu.name}</strong><small>{menu.entries} entries</small><button class="secondary small" aria-label={`Preview ${menu.name}`} disabled={!target || !menu.entries || loadingPreview || applyingMenu} onclick={(event) => previewMenu(menu.id, event.currentTarget)}>Preview</button><button class="quiet" onclick={() => dispatch({ type: 'menu-remove', id: menu.id })}>Remove</button>{#if menu.entries}<ShareContent workspace={view.workspaceId} kind="menu" id={menu.id} />{/if}</div>{/each}
  {#if loadingPreview}<p role="status">Loading menu preview…</p>{/if}
  {#if previewIssue}<p class="notice" role="alert">{previewIssue}</p>{/if}
  {#if preview && preview.start === target}
    <section class="recipe-filters stack" aria-labelledby="menu-preview-title">
      <h3 id="menu-preview-title" tabindex="-1" bind:this={previewHeading}>Preview {preview.name}</h3>
      <p>{displayDay(preview.start, { dateStyle: 'medium' })} to {displayDay(addDays(preview.start, 6), { dateStyle: 'medium' })}</p>
      {#if preview.additions.length}
        <h4>Menu entries to add</h4>
        <ul>{#each preview.additions as entry (entry.id)}<li>{displayDay(entry.day, { weekday: 'short', month: 'short', day: 'numeric' })} · <MealSlotLabel slot={entry.slot} color={view.mealSlotColors?.[entry.slot]} /> · {entry.title}</li>{/each}</ul>
        {#if preview.overlaps.length}
          <h4>Already in these meal slots</h4>
          <ul>{#each preview.overlaps as entry (entry.id)}<li>{displayDay(entry.day, { weekday: 'short', month: 'short', day: 'numeric' })} · <MealSlotLabel slot={entry.slot} color={view.mealSlotColors?.[entry.slot]} /> · {entry.title}</li>{/each}</ul>
          <p>Menu entries will be added alongside the existing plan.</p>
        {:else}<p>No existing entries in these meal slots.</p>{/if}
      {:else}<p>This menu has no entries to apply.</p>{/if}
      <div class="controls"><button class="primary" disabled={applyingMenu || !preview.additions.length} onclick={applyMenu}>Apply menu</button><button class="quiet" disabled={applyingMenu} onclick={() => { preview = undefined; previewButton?.focus(); }}>Cancel preview</button></div>
    </section>
  {/if}
{:else if tool === 'freezer'}
  {@const batch = view.freezer.find((item) => item.id === batchId)}
  <form class="stack" onsubmit={async (event) => {
    event.preventDefault(); if (!portions) return;
    if (batchId ? await dispatch({ type: 'freezer-plan', id: crypto.randomUUID(), batchId, day: freezerDay, slot, portions }) : await dispatch({ type: 'freezer-prep', id: crypto.randomUUID(), recipeId: source, day: freezerDay, slot, portions, addPrepMeal: addPrep })) { jump(freezerDay); if (batchId) close(); }
  }}>
    <label>Batch<select bind:value={batchId}><option value="">Add a new freezer batch</option>{#each view.freezer as batch (batch.id)}<option value={batch.id} disabled={batch.available < 1}>{batch.name} — {batch.available} of {batch.total} portions available</option>{/each}</select></label>
    {#if batch}<small>Frozen on {batch.frozenDay}. {batch.available} available, {batch.total - batch.available} reserved or used.</small>{/if}
    {#if !batchId}<label>Recipe<select bind:value={source} required><option value="">Choose a recipe</option>{#each view.recipes.filter((recipe) => !recipe.onlyMe) as recipe (recipe.id)}<option value={recipe.id}>{recipe.title}</option>{/each}</select></label><label class="check-label"><input type="checkbox" bind:checked={addPrep} /> Include a scaled prep meal on the plan</label>{/if}
    <div class="form-grid"><label>{batchId ? 'Meal date' : 'Frozen on'}<input type="date" bind:value={freezerDay} min={batch?.frozenDay} required /></label><label>Portions<input type="number" min="1" max={Math.min(1000, batch?.available ?? 1000)} bind:value={portions} required /></label><label>Mealtime<select bind:value={slot}>{#each view.mealSlots ?? slots as value}<option>{value}</option>{/each}</select></label></div>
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
