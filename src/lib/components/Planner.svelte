<script lang="ts">
  import { ChevronLeft, ChevronRight, Plus, Copy, CalendarDays } from '@lucide/svelte';
  import { addDays, displayDay, weekStart } from '$lib/domain/dates';
  import { slots, type MealSlot, type PlanEntry, type WorkspaceView } from '$lib/domain/model';

  let { view, day, today, changeDay, add, edit, copy, tools }: {
    view: WorkspaceView; day: string; today: string; changeDay: (day: string) => void;
    add: (day: string, slot: MealSlot) => void; edit: (entry: PlanEntry) => void; copy: () => void; tools: () => void;
  } = $props();
  const start = $derived(weekStart(day));
  const dates = $derived(Array.from({ length: 7 }, (_, index) => addDays(start, index)));
  const count = $derived(view.plan.filter((entry) => entry.day >= start && entry.day <= dates[6] && entry.kind === 'recipe').length);

  function itemText(entry: PlanEntry) {
    switch (entry.kind) {
      case 'leftover': return 'Leftovers';
      case 'frozen': return 'From the freezer';
      case 'ingredient': return 'Ingredient';
      case 'note': return 'Note';
      case 'recipe': return entry.servings ? `Serves ${entry.servings.numerator / entry.servings.denominator}` : 'Recipe';
    }
  }
</script>

<header class="page-heading"><div><h1>Meal plan</h1><p>{count ? `${count} planned ${count === 1 ? 'recipe' : 'recipes'} this week` : 'Choose what to cook this week.'}</p></div><button class="primary" onclick={() => add(day, 'Dinner')}><Plus size={19} /> Add to plan</button></header>
<div class="planner-bar">
  <div class="planner-date"><CalendarDays size={22} /><h2>{displayDay(start, { month: 'long', day: 'numeric' })} – {displayDay(dates[6], { month: 'short', day: 'numeric', year: 'numeric' })}</h2></div>
  <div class="controls"><button class="icon-button" aria-label="Previous week" onclick={() => changeDay(addDays(day, -7))}><ChevronLeft size={19} /></button><button class="secondary small" onclick={() => changeDay(today)}>Today</button><button class="icon-button" aria-label="Next week" onclick={() => changeDay(addDays(day, 7))}><ChevronRight size={19} /></button><button class="secondary small copy-week" onclick={copy}><Copy size={16} /> Copy week</button><button class="secondary small" onclick={tools}>Planning tools</button></div>
</div>

<div class="week-grid">
  {#each dates as date (date)}
    <section class:today={date === today} class="day-card" aria-label={displayDay(date, { weekday: 'long', month: 'long', day: 'numeric' })}>
      <div class="date-heading"><span>{displayDay(date, { weekday: 'short' })}</span><strong>{displayDay(date, { day: 'numeric' })}</strong>{#if date === today}<span class="today-marker">Today</span>{/if}</div>
      {#each slots as slot}
        <div class="meal-slot"><div class="slot-heading"><span>{slot}</span><button class="icon-button slot-add" aria-label={`Add ${slot.toLowerCase()} on ${displayDay(date, { weekday: 'long' })}`} onclick={() => add(date, slot)}><Plus size={16} /></button></div>
          {#each view.plan.filter((entry) => entry.day === date && entry.slot === slot) as entry (entry.id)}
            <button class="plan-entry" class:note={entry.kind === 'note'} onclick={() => edit(entry)}><strong>{entry.title}</strong><small>{entry.completed ? 'Done · ' : ''}{itemText(entry)}</small></button>
          {/each}
        </div>
      {/each}
    </section>
  {/each}
</div>
