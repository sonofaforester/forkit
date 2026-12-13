<script lang="ts">
  import { CalendarPlus, Snowflake } from '@lucide/svelte';
  import { tick } from 'svelte';
  import BulkPlanEdit from './BulkPlanEdit.svelte';
  import FreezerInventory from './FreezerInventory.svelte';
  import ShareContent from './ShareContent.svelte';
  import PlanEntryFilters from './PlanEntryFilters.svelte';
  import MealSlotLabel from './MealSlotLabel.svelte';
  import { api } from '$lib/client/requests';
  import type { Change } from '$lib/domain/commands';
  import { addDays, dateRangeLength, displayDay, matchingDateRange, weekStart } from '$lib/domain/dates';
  import type { MenuPreview, PlanEntrySelection, WorkspaceView } from '$lib/domain/model';

  let { view, day, today, online, disabled, dispatch, close, jump }: { view: WorkspaceView; day: string; today: string; online: boolean; disabled: boolean; dispatch: (change: Change) => Promise<boolean>; close: () => void; jump: (day: string) => void } = $props();
  let menuName = $state('');
  const initialWeek = () => weekStart(day, view.weekStartsOn);
  let target = $state(addDays(initialWeek(), 7));
  let menuStart = $state(initialWeek());
  let menuEnd = $state(addDays(initialWeek(), 6));
  let menuSlots = $state<PlanEntrySelection['slotNames']>([]);
  let menuKinds = $state<PlanEntrySelection['entryKinds']>([]);
  const menuDays = $derived(dateRangeLength(menuStart, menuEnd));
  let sourceStart = $state(initialWeek());
  let sourceEnd = $state(addDays(initialWeek(), 6));
  let targetStart = $state(addDays(initialWeek(), 7));
  let moveSlots = $state<PlanEntrySelection['slotNames']>([]);
  let moveKinds = $state<PlanEntrySelection['entryKinds']>([]);
  const moveRange = $derived(matchingDateRange(sourceStart, sourceEnd, targetStart));
  let tool: 'menus' | 'freezer' | 'bulk' | 'servings' | 'remove' = $state('menus');
  let newSlot = $state('');
  let preview: MenuPreview | undefined = $state();
  let previewHeading: HTMLHeadingElement | undefined = $state();
  let previewButton: HTMLButtonElement | undefined;
  let loadingPreview = $state(false);
  let applyingMenu = $state(false);
  let previewIssue = $state('');

  async function reschedule(action: 'move' | 'swap') {
    if (!online || disabled || !moveRange || moveRange.overlaps) return;
    const destination = targetStart;
    if (await dispatch({ type: 'plan-bulk', sourceStart, sourceEnd, targetStart: destination, slotNames: moveSlots, entryKinds: moveKinds, action })) {
      jump(destination);
      close();
    }
  }

  async function saveMenu(event: SubmitEvent) {
    event.preventDefault();
    if (!online || disabled || !menuDays) return;
    if (await dispatch({ type: 'menu-save', id: crypto.randomUUID(), name: menuName, start: menuStart, end: menuEnd, slotNames: menuSlots, entryKinds: menuKinds })) menuName = '';
  }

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

<div class="controls">
  <button class="secondary small" aria-pressed={tool === 'menus'} onclick={() => tool = 'menus'}><CalendarPlus size={16} /> Menus</button>
  <button class="secondary small" aria-pressed={tool === 'freezer'} onclick={() => tool = 'freezer'}><Snowflake size={16} /> Freezer</button>
  <button class="secondary small" aria-pressed={tool === 'bulk'} onclick={() => tool = 'bulk'}>Move or swap dates</button>
  <button class="secondary small" aria-pressed={tool === 'servings'} onclick={() => tool = 'servings'}>Change servings</button>
  <button class="secondary small" aria-pressed={tool === 'remove'} onclick={() => tool = 'remove'}>Remove entries</button>
</div>

{#if tool === 'menus'}
  <form class="stack" onsubmit={saveMenu}>
    <label>Menu name<input bind:value={menuName} placeholder="Weeknight favorites" required maxlength="250" /></label>
    <details class="planning-filters">
      <summary>Change menu dates</summary>
      <div class="form-grid">
        <label>Menu start date<input type="date" bind:value={menuStart} required /></label>
        <label>Menu end date<input type="date" bind:value={menuEnd} min={menuStart} required /></label>
      </div>
    </details>
    <PlanEntryFilters mealSlots={view.mealSlots} bind:slotNames={menuSlots} bind:entryKinds={menuKinds} />
    {#if menuDays}<small>{displayDay(menuStart, { dateStyle: 'medium' })} to {displayDay(menuEnd, { dateStyle: 'medium' })} · {menuDays} {menuDays === 1 ? 'day' : 'days'}</small>{/if}
    {#if !online}<p>Reconnect to save a menu.</p>{/if}
    <button class="primary" disabled={!online || disabled || !menuDays}>Save menu</button>
  </form>
  <h3>Saved menus</h3>
  {#if view.menus.length}<label>Apply to starting date<input type="date" bind:value={target} required oninput={() => { preview = undefined; previewIssue = ''; }} /></label>{:else}<p>Save a plan to use it again.</p>{/if}
  {#each view.menus as menu (menu.id)}
    {@const days = menu.days ?? 7}
    <div class="controls">
      <strong>{menu.name}</strong><small>{days} {days === 1 ? 'day' : 'days'} · {menu.entries} {menu.entries === 1 ? 'entry' : 'entries'}</small>
      <button class="secondary small" aria-label={`Preview ${menu.name}`} disabled={!online || !target || !menu.entries || loadingPreview || applyingMenu}
        onclick={(event) => previewMenu(menu.id, event.currentTarget)}>Preview</button>
      <button class="quiet" onclick={() => dispatch({ type: 'menu-remove', id: menu.id })}>Remove</button>
      {#if menu.entries}<ShareContent workspace={view.workspaceId} kind="menu" id={menu.id} />{/if}
    </div>
  {/each}
  {#if loadingPreview}<p role="status">Loading menu preview…</p>{/if}
  {#if previewIssue}<p class="notice" role="alert">{previewIssue}</p>{/if}
  {#if preview && preview.start === target}
    <section class="recipe-filters stack" aria-labelledby="menu-preview-title">
      <h3 id="menu-preview-title" tabindex="-1" bind:this={previewHeading}>Preview {preview.name}</h3>
      <p>{displayDay(preview.start, { dateStyle: 'medium' })} to {displayDay(preview.end ?? addDays(preview.start, 6), { dateStyle: 'medium' })}</p>
      {#if preview.additions.length}
        <h4>Menu entries to add</h4>
        <ul>{#each preview.additions as entry (entry.id)}<li>{displayDay(entry.day, { weekday: 'short', month: 'short', day: 'numeric' })} · <MealSlotLabel slot={entry.slot} color={view.mealSlotColors?.[entry.slot]} /> · {entry.title}</li>{/each}</ul>
        {#if preview.overlaps.length}
          <h4>Already in these meal slots</h4>
          <ul>{#each preview.overlaps as entry (entry.id)}<li>{displayDay(entry.day, { weekday: 'short', month: 'short', day: 'numeric' })} · <MealSlotLabel slot={entry.slot} color={view.mealSlotColors?.[entry.slot]} /> · {entry.title}</li>{/each}</ul>
          <p>Menu entries will be added alongside the existing plan.</p>
        {:else}<p>No existing entries in these meal slots.</p>{/if}
      {:else}<p>This menu has no entries to apply.</p>{/if}
      <div class="controls"><button class="primary" disabled={!online || applyingMenu || !preview.additions.length} onclick={applyMenu}>Apply menu</button><button class="quiet" disabled={applyingMenu} onclick={() => { preview = undefined; previewButton?.focus(); }}>Cancel preview</button></div>
    </section>
  {/if}
{:else if tool === 'freezer'}
  <FreezerInventory {view} {day} {today} {online} {disabled} {dispatch} scheduled={(date) => { jump(date); close(); }} />
{:else if tool === 'servings' || tool === 'remove'}
  {#key tool}
    <BulkPlanEdit mode={tool} workspaceId={view.workspaceId} startDay={initialWeek()} mealSlots={view.mealSlots} colors={view.mealSlotColors} {online} {disabled} {dispatch}
      applied={(date) => { jump(date); close(); }} />
  {/key}
{:else}
  <div class="stack">
    <div class="form-grid">
      <label>Source start date<input type="date" bind:value={sourceStart} required /></label>
      <label>Source end date<input type="date" bind:value={sourceEnd} min={sourceStart} required /></label>
    </div>
    <label>Destination start date<input type="date" bind:value={targetStart} required /></label>
    <PlanEntryFilters mealSlots={view.mealSlots} bind:slotNames={moveSlots} bind:entryKinds={moveKinds} includeFrozen />
    {#if moveRange}
      <p role="status">Destination ends {displayDay(moveRange.targetEnd, { dateStyle: 'medium' })}.
        {#if moveRange.overlaps}Choose two date ranges that do not overlap.{/if}
      </p>
    {:else if sourceStart && sourceEnd && targetStart}
      <p role="status">Choose a valid source range and destination date.</p>
    {/if}
    {#if online}
      <small>Moving keeps existing entries at the destination. Swapping exchanges matching entries in both ranges.</small>
    {:else}
      <p>Reconnect to move or swap dates.</p>
    {/if}
    <div class="controls">
      <button class="primary" disabled={!online || disabled || !moveRange || moveRange.overlaps} onclick={() => reschedule('move')}>Move meals</button>
      <button class="secondary" disabled={!online || disabled || !moveRange || moveRange.overlaps} onclick={() => reschedule('swap')}>Swap meals</button>
    </div>
  </div>
{/if}

<form class="stack" onsubmit={async (event) => { event.preventDefault(); if (await dispatch({ type: 'meal-slot-add', name: newSlot })) newSlot = ''; }}><h3>Custom mealtimes</h3><label>Mealtime name<input bind:value={newSlot} required maxlength="40" placeholder="Brunch" /></label><button class="secondary">Add mealtime</button></form>
