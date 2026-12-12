<script lang="ts">
  import { X } from '@lucide/svelte';
  import type { Change } from '$lib/domain/commands';
  import { slots, type MealSlot, type WorkspaceView } from '$lib/domain/model';
  import { emptyNutrients, nutritionTotal, plannedNutrition, scaleNutrition, type Nutrients } from '$lib/domain/nutrition';

  let { view, startDay, dispatch, close }: { view: WorkspaceView; startDay: string; dispatch: (change: Change) => Promise<boolean>; close: () => void } = $props();
  const start = () => startDay;
  const goals = () => view.nutritionGoals ?? emptyNutrients;
  let day = $state(start());
  let label = $state('');
  let slot: MealSlot = $state('Dinner');
  let recipeId = $state('');
  let servings = $state(1);
  let input: Nutrients = $state({ ...emptyNutrients });
  let target: Nutrients = $state({ ...goals() });
  let editingGoals = $state(false);
  const names = [{ field: 'calories', label: 'Calories', unit: 'kcal' }, { field: 'protein', label: 'Protein', unit: 'g' }, { field: 'carbs', label: 'Carbs', unit: 'g' }, { field: 'fat', label: 'Fat', unit: 'g' }] as const;
  const rows = $derived(view.foodLog.filter((row) => row.day === day));
  const total = $derived(nutritionTotal(rows.map((row) => row.nutrients)));
  const planned = $derived(plannedNutrition(view.plan, day));
  const linked = $derived(view.recipes.find((recipe) => recipe.id === recipeId && recipe.nutrition));
  const display = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 1 });
</script>

<div class="dialog-heading"><h2>Food log</h2><button class="icon-button" aria-label="Close" onclick={close}><X size={20} /></button></div>
<label>Date<input type="date" bind:value={day} required /></label>
<h3>Daily totals</h3>
<table class="nutrition-table"><thead><tr><th scope="col">Measure</th><th scope="col">Planned</th><th scope="col">Logged</th><th scope="col">Goal</th></tr></thead><tbody>
  {#each names as { field, label: measure, unit } (field)}<tr><th scope="row">{measure}</th><td>{display(planned.nutrients[field])} {unit}</td><td>{display(total[field])} {unit}</td><td>{view.nutritionGoals ? `${display(view.nutritionGoals[field])} ${unit}` : '—'}</td></tr>{/each}
</tbody></table>
{#if planned.missing}<p><small>{planned.missing} planned {planned.missing === 1 ? 'entry has' : 'entries have'} no serving nutrition.</small></p>{/if}
<button class="quiet" onclick={() => editingGoals = !editingGoals}>{editingGoals ? 'Close goals' : 'Set daily goals'}</button>
{#if editingGoals}<form class="stack" onsubmit={async (event) => { event.preventDefault(); if (await dispatch({ type: 'nutrition-goals', nutrients: $state.snapshot(target) })) editingGoals = false; }}><div class="form-grid">{#each names as { field, label: measure, unit } (field)}<label>{measure} goal ({unit})<input type="number" min="0" step="any" max={field === 'calories' ? 100000 : 10000} bind:value={target[field]} required /></label>{/each}</div><button class="secondary">Save goals</button></form>{/if}

<h3>Log food</h3>
<form class="stack" onsubmit={async (event) => {
  event.preventDefault();
  const nutrients = linked?.nutrition ? scaleNutrition(linked.nutrition, servings) : $state.snapshot(input);
  if (await dispatch({ type: 'food-log-add', id: crypto.randomUUID(), day, slot, label: linked?.title ?? label, nutrients })) { label = ''; recipeId = ''; input = { ...emptyNutrients }; }
}}>
  <div class="form-grid"><label>Food source<select bind:value={recipeId}><option value="">Enter nutrition manually</option>{#each view.recipes.filter((recipe) => recipe.nutrition) as recipe (recipe.id)}<option value={recipe.id}>{recipe.title}</option>{/each}</select></label><label>Mealtime<select bind:value={slot}>{#each slots as meal}<option>{meal}</option>{/each}</select></label></div>
  {#if linked}<label>Servings eaten<input type="number" min="0.01" max="100" step="any" bind:value={servings} required /></label>
  {:else}<label>Food name<input bind:value={label} required maxlength="250" /></label><div class="form-grid">{#each names as { field, label: measure, unit } (field)}<label>{measure} ({unit})<input type="number" min="0" max={field === 'calories' ? 100000 : 10000} step="any" bind:value={input[field]} required /></label>{/each}</div>{/if}
  <button class="primary">Add to food log</button>
</form>
{#if rows.length}<h3>Logged today</h3>{#each rows as row (row.id)}<div class="controls"><strong>{row.label}</strong><small>{row.slot} · {display(row.nutrients.calories)} kcal</small><button class="quiet" onclick={() => dispatch({ type: 'food-log-remove', id: row.id })}>Remove</button></div>{/each}{/if}
