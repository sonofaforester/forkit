<script lang="ts">
  import { X } from '@lucide/svelte';
  import { api } from '$lib/client/requests';
  import type { Change } from '$lib/domain/commands';
  import { slots, type MealSlot, type WorkspaceView } from '$lib/domain/model';
  import { emptyNutrients, nutritionTotal, plannedNutrition, scaleNutrition, type FoodLogDay, type Nutrients } from '$lib/domain/nutrition';

  let { view, startDay, dispatch, close, online, busy }: { view: WorkspaceView; startDay: string; dispatch: (change: Change) => Promise<boolean>; close: () => void; online: boolean; busy: boolean } = $props();
  const start = () => startDay;
  const goals = () => view.nutritionGoals ?? emptyNutrients;
  let day = $state(start());
  let label = $state('');
  let slot: MealSlot = $state('Dinner');
  let foodSource = $state('');
  let servings = $state(1);
  let input: Nutrients = $state({ ...emptyNutrients });
  let target: Nutrients = $state({ ...goals() });
  let editingGoals = $state(false);
  let response = $state<{ workspace: string; day: string; data: FoodLogDay }>();
  let loadError = $state('');
  let revision = $state(0);
  const names = [{ field: 'calories', label: 'Calories', unit: 'kcal' }, { field: 'protein', label: 'Protein', unit: 'g' }, { field: 'carbs', label: 'Carbs', unit: 'g' }, { field: 'fat', label: 'Fat', unit: 'g' }] as const;
  const workspace = $derived(view.workspaceId);
  const selectedDay = $derived(response?.workspace === workspace && response.day === day ? response.data : undefined);
  const rows = $derived(online ? selectedDay?.rows ?? [] : view.foodLog.filter((row) => row.day === day));
  const total = $derived(nutritionTotal(rows.map((row) => row.nutrients)));
  const planned = $derived(online ? selectedDay?.planned : plannedNutrition(view.plan, day));
  const meal = $derived(planned?.sources.find((entry) => `plan:${entry.id}` === foodSource));
  const recipe = $derived(view.recipes.find((entry) => entry.id === foodSource && entry.nutrition));
  const nutrition = $derived(meal?.nutrition ?? recipe?.nutrition);
  const display = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 1 });

  $effect(() => {
    const selection = { workspace, day };
    // Successful edits and manual retries reload the selected day.
    void revision;
    if (!online || !selection.day) return;
    let active = true;
    loadError = '';
    void api<FoodLogDay>(`/api/food-log?${new URLSearchParams(selection)}`).then((data) => {
      if (active) response = { ...selection, data };
    }).catch(() => {
      if (active) loadError = 'The food log could not be refreshed.';
    });
    return () => { active = false; };
  });

  function chooseSource(value: string) {
    foodSource = value;
    const entry = planned?.sources.find((item) => `plan:${item.id}` === value);
    servings = entry?.servings ?? 1;
    if (entry) slot = entry.slot;
  }

  function changeDay(event: Event) {
    const next = (event.currentTarget as HTMLInputElement).value;
    if (next === day) return;
    day = next;
    if (foodSource.startsWith('plan:')) chooseSource('');
  }

  async function addFood(event: SubmitEvent) {
    event.preventDefault();
    if (foodSource && !nutrition) return;
    const nutrients = nutrition ? scaleNutrition(nutrition, servings) : $state.snapshot(input);
    if (await dispatch({ type: 'food-log-add', id: crypto.randomUUID(), day, slot, label: meal?.title ?? recipe?.title ?? label, nutrients })) {
      label = '';
      chooseSource('');
      input = { ...emptyNutrients };
      revision++;
    }
  }
</script>

<div class="dialog-heading"><h2>Food log</h2><button class="icon-button" aria-label="Close" onclick={close}><X size={20} /></button></div>
<label>Date<input type="date" value={day} disabled={busy} oninput={changeDay} required /></label>
{#if !online}<p class="notice" role="status">Showing saved data. Reconnect to refresh totals or log food.</p>
{:else if loadError}<div class="controls"><p role="status">{loadError}</p><button class="secondary small" onclick={() => revision++}>Retry</button></div>
{:else if day && !selectedDay}<p role="status">Loading food log…</p>{/if}
{#if planned}
<h3>Daily totals</h3>
<table class="nutrition-table"><thead><tr><th scope="col">Measure</th><th scope="col">Planned</th><th scope="col">Logged</th><th scope="col">Goal</th></tr></thead><tbody>
  {#each names as { field, label: measure, unit } (field)}<tr><th scope="row">{measure}</th><td>{display(planned.nutrients[field])} {unit}</td><td>{display(total[field])} {unit}</td><td>{view.nutritionGoals ? `${display(view.nutritionGoals[field])} ${unit}` : '—'}</td></tr>{/each}
</tbody></table>
{#if planned.missing}<p><small>{planned.missing} planned {planned.missing === 1 ? 'entry has' : 'entries have'} no serving nutrition.</small></p>{/if}
{/if}
<button class="quiet" onclick={() => editingGoals = !editingGoals}>{editingGoals ? 'Close goals' : 'Set daily goals'}</button>
{#if editingGoals}<form class="stack" onsubmit={async (event) => { event.preventDefault(); if (await dispatch({ type: 'nutrition-goals', nutrients: $state.snapshot(target) })) editingGoals = false; }}><div class="form-grid">{#each names as { field, label: measure, unit } (field)}<label>{measure} goal ({unit})<input type="number" min="0" step="any" max={field === 'calories' ? 100000 : 10000} bind:value={target[field]} required /></label>{/each}</div><button class="secondary" disabled={!online || busy}>Save goals</button></form>{/if}

<h3>Log food</h3>
<form class="stack" onsubmit={addFood}>
  <div class="form-grid">
    <label>Food source<select value={foodSource} onchange={(event) => chooseSource(event.currentTarget.value)}>
      <option value="">Enter nutrition manually</option>
      {#if planned?.sources.length}
        <optgroup label="Planned meals">{#each planned.sources as entry (entry.id)}<option value={`plan:${entry.id}`}>{entry.slot} · {entry.title}</option>{/each}</optgroup>
      {/if}
      <optgroup label="Recipe library">{#each view.recipes.filter((entry) => entry.nutrition) as entry (entry.id)}<option value={entry.id}>{entry.title}</option>{/each}</optgroup>
    </select></label>
    <label>Mealtime<select bind:value={slot}>{#each view.mealSlots ?? slots as mealtime}<option>{mealtime}</option>{/each}</select></label>
  </div>
  {#if nutrition}<label>Servings eaten<input type="number" min="0.01" max="100" step="any" bind:value={servings} required /></label>
  {:else}<label>Food name<input bind:value={label} required maxlength="250" /></label><div class="form-grid">{#each names as { field, label: measure, unit } (field)}<label>{measure} ({unit})<input type="number" min="0" max={field === 'calories' ? 100000 : 10000} step="any" bind:value={input[field]} required /></label>{/each}</div>{/if}
  <button class="primary" disabled={!online || busy || !selectedDay || !!loadError}>Add to food log</button>
</form>
{#if rows.length}<h3>Logged on this date</h3>{#each rows as row (row.id)}<div class="controls"><strong>{row.label}</strong><small>{row.slot} · {display(row.nutrients.calories)} kcal</small><button class="quiet" aria-label={`Remove ${row.label}`} disabled={!online || busy || !!loadError} onclick={async () => { if (await dispatch({ type: 'food-log-remove', id: row.id })) revision++; }}>Remove</button></div>{/each}{/if}
