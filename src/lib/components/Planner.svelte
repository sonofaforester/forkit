<script lang="ts">
  import { ChevronLeft, ChevronRight, Plus, Copy, CalendarDays } from '@lucide/svelte';
  import { canPlanOffline } from '$lib/client/optimistic';
  import type { CachedRecipePhoto } from '$lib/client/recipe-photo-cache';
  import { api } from '$lib/client/requests';
  import PrintButton from '$lib/components/PrintButton.svelte';
  import MealSlotLabel from '$lib/components/MealSlotLabel.svelte';
  import RecipePhoto from '$lib/components/RecipePhoto.svelte';
  import RecipeSections from '$lib/components/RecipeSections.svelte';
  import { addDays, defaultWeekStartsOn, displayDay, weekOffset, weekStart, weekdays } from '$lib/domain/dates';
  import { slots, type MealSlot, type PlanEntry, type WorkspaceView } from '$lib/domain/model';
  import { mealNutrition, plannedNutrition } from '$lib/domain/nutrition';
  import { plannerNutrients, plannerNutritionText } from '$lib/domain/planner-display';
  import { formatQuantity } from '$lib/domain/quantities';
  import { scheduledPrepReminders, type ScheduledPrepReminder } from '$lib/domain/prep-reminders';

  let { view, day, today, changeDay, add, edit, editPrep, move, copy, tools, nutrition, online, canMove, photos = [] }: {
    view: WorkspaceView; day: string; today: string; changeDay: (day: string) => void;
    add: (day: string, slot: MealSlot) => void; edit: (entry: PlanEntry) => void; move: (entry: PlanEntry, day: string, slot: MealSlot) => Promise<void>;
    editPrep: (reminder: ScheduledPrepReminder) => void;
    copy: () => void; tools: () => void; nutrition: () => void; online: boolean; canMove: boolean; photos?: CachedRecipePhoto[];
  } = $props();
  const firstWeekday = $derived(view.weekStartsOn ?? defaultWeekStartsOn);
  const start = $derived(weekStart(day, firstWeekday));
  const dates = $derived(Array.from({ length: 7 }, (_, index) => addDays(start, index)));
  const count = $derived(view.plan.filter((entry) => entry.day >= start && entry.day <= dates[6] && entry.kind === 'recipe').length);
  const showServings = $derived(view.plannerDisplay?.servings ?? true);
  const nutrients = $derived(plannerNutrients.filter((name) => view.plannerDisplay?.[name]));
  const photoBytes = $derived(new Map(photos.map(({ source, bytes }) => [source, bytes])));
  let mode: 'week' | 'month' | 'history' = $state('week');
  let query = $state('');
  let printDocument: HTMLElement | undefined = $state();
  let printRecipes: 'none' | 'unique' | 'by-meal' = $state('none');
  let remoteRows: PlanEntry[] | null = $state(null);
  let searchStatus = $state('');
  let dragged = $state.raw<{ entry: PlanEntry; workspace: string }>();
  let dropTarget = $state<{ day: string; slot: MealSlot }>();
  const dragType = 'application/x-fork-it-plan-entry';
  const monthStart = $derived(`${day.slice(0, 7)}-01`);
  const monthEnd = $derived(new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 0)).getUTCDate());
  const monthDates = $derived(Array.from({ length: monthEnd }, (_, index) => addDays(monthStart, index)));
  const monthOffset = $derived(weekOffset(monthStart, firstWeekday));
  const monthWeekdays = $derived([...weekdays.slice(firstWeekday), ...weekdays.slice(0, firstWeekday)]);
  const prepByDay = $derived.by(() => {
    const groups = new Map<string, ScheduledPrepReminder[]>();
    for (const item of scheduledPrepReminders(view.plan, view.hiddenPrepReminders)) {
      const reminders = groups.get(item.day) ?? [];
      reminders.push(item);
      groups.set(item.day, reminders);
    }
    return groups;
  });
  const dateHeading = $derived.by(() => {
    if (mode === 'month') return displayDay(day, { month: 'long', year: 'numeric' });
    if (mode === 'history') return 'Planner history';
    return `${displayDay(start, { month: 'long', day: 'numeric' })} – ${displayDay(dates[6], { month: 'short', day: 'numeric', year: 'numeric' })}`;
  });
  const printableDays = $derived.by(() => {
    const printDates = mode === 'month' ? monthDates : dates;
    const mealSlots = view.mealSlots ?? slots;
    return printDates.map((date) => ({
      date, entries: mealSlots.flatMap((slot) => view.plan.filter((entry) => entry.day === date && entry.slot === slot)), reminders: prepByDay.get(date) ?? []
    })).filter(({ entries, reminders }) => mode === 'week' || entries.length || reminders.length);
  });
  const plannedRecipes = $derived(printableDays.flatMap(({ entries }) => entries.flatMap((entry) => entry.kind === 'recipe' ? [entry] : [])));
  const recipePages = $derived(printRecipes === 'none' ? [] : printRecipes === 'by-meal' ? plannedRecipes
    : [...new Map(plannedRecipes.map((entry) => [entry.revisionId, entry])).values()]);
  const historyRows = $derived(remoteRows ?? (query.trim() ? view.plan.filter((entry) => entry.title.toLowerCase().includes(query.trim().toLowerCase())).slice().reverse() : []));

  $effect(() => {
    const q = query.trim();
    const workspace = view.workspaceId;
    const enabled = online && mode === 'history' && !!q;
    remoteRows = null;
    searchStatus = '';
    if (!enabled) return;
    let stale = false;
    const timer = setTimeout(() => {
      void api<PlanEntry[]>(`/api/planner-history?${new URLSearchParams({ workspace, q })}`).then((rows) => {
        if (!stale) remoteRows = rows;
      }).catch(() => { if (!stale) searchStatus = 'Showing loaded calendar entries. Full-history search could not connect.'; });
    }, 250);
    return () => { stale = true; clearTimeout(timer); };
  });

  function stepDate(direction: -1 | 1) {
    if (mode !== 'month') changeDay(addDays(day, 7 * direction));
    else changeDay(new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1 + direction, 1)).toISOString().slice(0, 10));
  }

  function movable(entry: PlanEntry) {
    return canMove && (canPlanOffline(entry) || (entry.kind === 'frozen' && online && !entry.completed));
  }

  function startDrag(event: DragEvent, entry: PlanEntry) {
    if (!event.dataTransfer || !movable(entry)) { event.preventDefault(); return; }
    dragged = { entry, workspace: view.workspaceId };
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData(dragType, entry.id);
  }

  function endDrag() {
    dragged = undefined;
    dropTarget = undefined;
  }

  function acceptsDrop(event: DragEvent, date: string, slot: MealSlot) {
    return dragged && dragged.workspace === view.workspaceId && movable(dragged.entry) && event.dataTransfer?.types.includes(dragType)
      && (dragged.entry.day !== date || dragged.entry.slot !== slot);
  }

  function considerDrop(event: DragEvent, date: string, slot: MealSlot) {
    if (!acceptsDrop(event, date, slot) || !event.dataTransfer) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    if (dropTarget?.day !== date || dropTarget.slot !== slot) dropTarget = { day: date, slot };
  }

  function leaveDrop(event: DragEvent, date: string, slot: MealSlot) {
    if (dropTarget?.day !== date || dropTarget.slot !== slot) return;
    if (event.currentTarget instanceof HTMLElement && event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
    dropTarget = undefined;
  }

  async function dropMeal(event: DragEvent, date: string, slot: MealSlot) {
    const original = dragged?.entry;
    if (!original || !acceptsDrop(event, date, slot) || event.dataTransfer?.getData(dragType) !== original.id) return;
    event.preventDefault();
    endDrag();
    await move(original, date, slot);
  }

  function itemText(entry: PlanEntry, includeServings = true) {
    switch (entry.kind) {
      case 'leftover': return 'Leftovers';
      case 'frozen': return includeServings && entry.servings ? `From the freezer · Serves ${formatQuantity(entry.servings)}` : 'From the freezer';
      case 'ingredient': return 'Ingredient';
      case 'note': return 'Note';
      case 'recipe': return includeServings && entry.servings ? `Serves ${formatQuantity(entry.servings)}` : 'Recipe';
    }
  }
</script>

<header class="page-heading"><div><h1>Meal plan</h1><p>{count ? `${count} planned ${count === 1 ? 'recipe' : 'recipes'} this week` : 'Choose what to cook this week.'}</p></div><button class="primary" onclick={() => add(day, 'Dinner')}><Plus size={19} /> Add to plan</button></header>
<div class="planner-toolbar">
<div class="planner-bar">
  <div class="planner-date"><CalendarDays size={22} /><h2>{dateHeading}</h2></div>
  <div class="controls"><button class="icon-button" aria-label={`Previous ${mode === 'month' ? 'month' : 'week'}`} onclick={() => stepDate(-1)}><ChevronLeft size={19} /></button><button class="secondary small" onclick={() => changeDay(today)}>Today</button><button class="icon-button" aria-label={`Next ${mode === 'month' ? 'month' : 'week'}`} onclick={() => stepDate(1)}><ChevronRight size={19} /></button><button class="secondary small copy-week" onclick={copy}><Copy size={16} /> Copy week</button><button class="secondary small" onclick={tools}>Planning tools</button></div>
</div>

<div class="planner-modes controls" aria-label="Calendar view">
  <div class="planner-switch">
    <button class="quiet small" aria-pressed={mode === 'week'} onclick={() => mode = 'week'}>Week</button>
    <button class="quiet small" aria-pressed={mode === 'month'} onclick={() => mode = 'month'}>Month</button>
    <button class="quiet small" aria-pressed={mode === 'history'} onclick={() => mode = 'history'}>History</button>
  </div>
  <div class="controls">
    <button class="secondary small" onclick={nutrition}>Food log</button>
    {#if mode !== 'history'}<PrintButton label="Print plan" getSource={() => printDocument} filename="fork-it-meal-plan.pdf" />{/if}
  </div>
</div>
</div>
{#if mode !== 'history' && plannedRecipes.length}
  <label class="recipe-print-option">Recipes in printout
    <select bind:value={printRecipes}>
      <option value="none">Meal plan only</option>
      <option value="unique">Unique recipes</option>
      <option value="by-meal">Recipes by date</option>
    </select>
  </label>
{/if}

{#if mode === 'week'}
<div class="week-grid">
  {#each dates as date (date)}
    <section class:today={date === today} class="day-card" aria-label={displayDay(date, { weekday: 'long', month: 'long', day: 'numeric' })}>
      <div class="date-heading"><span>{displayDay(date, { weekday: 'short' })}</span><strong>{displayDay(date, { day: 'numeric' })}</strong>{#if date === today}<span class="today-marker">Today</span>{/if}</div>
      {#if view.plannerDisplay?.dailyTotals && nutrients.length}
        {@const total = plannedNutrition(view.plan, date)}
        {#if total.sources.some(({ servings }) => servings !== null) || total.missing}
          <div class="planner-daily-nutrition" role="group" aria-label="Planned daily nutrition">
            {#if total.sources.some(({ servings }) => servings !== null)}<small>{plannerNutritionText(total.nutrients, nutrients)}</small>{/if}
            {#if total.missing}<small>{total.missing === 1 ? '1 meal lacks nutrition totals' : `${total.missing} meals lack nutrition totals`}</small>{/if}
          </div>
        {/if}
      {/if}
      {#if prepByDay.has(date)}
        <div class="prep-reminder-list" role="group" aria-label="Prep reminders">
          {#each prepByDay.get(date) ?? [] as prep (prep.key)}
            <button class="plan-entry note" onclick={() => editPrep(prep)}>
              <strong>{prep.reminder.text}</strong><small>{prep.mealTitle} · {displayDay(prep.mealDay, { month: 'short', day: 'numeric' })}</small>
            </button>
          {/each}
        </div>
      {/if}
      {#each view.mealSlots ?? slots as slot}
        <div class="meal-slot" role="group" aria-label={slot} class:drop-target={dropTarget?.day === date && dropTarget.slot === slot}
          ondragover={(event) => considerDrop(event, date, slot)} ondragleave={(event) => leaveDrop(event, date, slot)} ondrop={(event) => dropMeal(event, date, slot)}>
          <div class="slot-heading"><MealSlotLabel {slot} color={view.mealSlotColors?.[slot]} /><button class="icon-button slot-add" aria-label={`Add ${slot.toLowerCase()} on ${displayDay(date, { weekday: 'long' })}`} onclick={() => add(date, slot)}><Plus size={16} /></button></div>
          {#each view.plan.filter((entry) => entry.day === date && entry.slot === slot) as entry (entry.id)}
            {@const facts = nutrients.length ? mealNutrition(entry) : undefined}
            {@const photo = view.plannerDisplay?.photos && 'recipe' in entry ? entry.recipe?.imageUrl : ''}
            {@const cachedPhoto = photo ? photoBytes.get(photo) : undefined}
            <button class="plan-entry" class:note={entry.kind === 'note'} class:dragging={dragged?.entry.id === entry.id}
              style:--meal-color={view.mealSlotColors?.[slot]}
              draggable={movable(entry)} ondragstart={(event) => startDrag(event, entry)} ondragend={endDrag} onclick={() => edit(entry)}>
              {#if photo}<RecipePhoto source={photo} cached={cachedPhoto} {online} thumbnail />{/if}
              <strong>{entry.title}</strong><small>{entry.completed ? 'Done · ' : ''}{itemText(entry, showServings)}</small>
              {#if facts}<small class="planner-meal-nutrition">{plannerNutritionText(facts, nutrients)}</small>{/if}
            </button>
          {/each}
        </div>
      {/each}
    </section>
  {/each}
</div>
{:else if mode === 'month'}
  <div class="month-grid" aria-label="Month overview">
    {#each monthWeekdays as weekday (weekday)}<small>{weekday.slice(0, 3)}</small>{/each}
    {#each Array(monthOffset) as _}<span aria-hidden="true"></span>{/each}
    {#each monthDates as date (date)}
      {@const entries = view.plan.filter((entry) => entry.day === date)}
      {@const reminders = prepByDay.get(date)?.length ?? 0}
      <button class="month-day" class:today={date === today} aria-label={displayDay(date, { weekday: 'long', month: 'long', day: 'numeric' }) + `, ${entries.length} entries${reminders ? `, ${reminders} prep` : ''}`} onclick={() => { changeDay(date); mode = 'week'; }}>
        <strong>{Number(date.slice(-2))}</strong>{#if entries.length}<span>{entries.length} <span class="month-caption">planned</span></span>{/if}
        {#if reminders}<small>{reminders} prep</small>{/if}
      </button>
    {/each}
  </div>
{:else}
  <label>Search planned recipes, notes and ingredients<input bind:value={query} maxlength="250" placeholder="Search the meal plan" /></label>
  {#if searchStatus}<p role="status">{searchStatus}</p>{:else if !online}<p>Showing cached calendar entries while offline.</p>{/if}
  <div class="history-list">{#each historyRows as entry (entry.id)}<button class="secondary" onclick={() => { changeDay(entry.day); edit(entry); }}><strong>{entry.title}</strong><span>{displayDay(entry.day, { month: 'short', day: 'numeric', year: 'numeric' })} · {entry.slot}</span></button>{:else}<p>{query.trim() && remoteRows ? 'No matching plan entries.' : 'Enter a name or phrase to find a planned entry.'}</p>{/each}</div>
{/if}

{#if mode !== 'history'}
  <section class="print-document planner-print" aria-label="Printable meal plan" bind:this={printDocument}>
    <h1>Fork It — Meal plan</h1>
    <p>{dateHeading}</p>
    {#each printableDays as { date, entries, reminders } (date)}
      <section>
        <h2>{displayDay(date, { weekday: 'long', month: 'long', day: 'numeric' })}</h2>
        {#if entries.length || reminders.length}
          <ul>
            {#each reminders as prep (prep.key)}<li><strong>Prep · {prep.reminder.text}</strong> <small>For {prep.mealTitle}</small></li>{/each}
            {#each entries as entry (entry.id)}
              <li><strong><MealSlotLabel slot={entry.slot} color={view.mealSlotColors?.[entry.slot]} /> · {entry.title}</strong> <small>{entry.completed ? 'Done · ' : ''}{itemText(entry)}</small></li>
            {/each}
          </ul>
        {:else}<p>No meals planned.</p>{/if}
      </section>
    {:else}<p>No meals planned.</p>{/each}
    {#each recipePages as entry (entry.id)}
      <article class="plan-recipe-page">
        <h2 data-print-page>{entry.recipe.title}</h2>
        {#if printRecipes === 'by-meal'}<p>{displayDay(entry.day, { weekday: 'long', month: 'long', day: 'numeric' })} · {entry.slot}</p>{/if}
        <RecipeSections recipe={entry.recipe} servings={printRecipes === 'by-meal' ? entry.servings ?? entry.recipe.servings : entry.recipe.servings}
          metric={view.metricUnits ?? false} printed />
      </article>
    {/each}
  </section>
{/if}

<style>
  .recipe-print-option { max-inline-size: 16rem; margin-block-end: .85rem; }
</style>
