<script lang="ts">
  import { tick, untrack } from 'svelte';
  import type { Change } from '$lib/domain/commands';
  import PlannerRecipeFilters from './PlannerRecipeFilters.svelte';
  import { recipesForPlanning } from '$lib/domain/recipe-discovery';
  import type { MealSlot, Recipe, SavedSearch } from '$lib/domain/model';
  import { formatQuantity, parseQuantity } from '$lib/domain/quantities';

  type Batch = Extract<Change, { type: 'plan-add-recipes' }>;
  type Selection = { id: string; recipe: Recipe; slot: MealSlot; servings: string };

  let { recipes, searches, today, initialDay, initialSlot, slots, disabled, save, back }: {
    recipes: Recipe[]; searches: SavedSearch[]; today: string; initialDay: string; initialSlot: MealSlot; slots: readonly MealSlot[]; disabled: boolean;
    save: (command: Batch) => Promise<boolean>; back: () => void;
  } = $props();
  let day = $state(untrack(() => initialDay));
  let defaultSlot = $state(untrack(() => initialSlot));
  let query = $state('');
  let collection = $state('all');
  const pageSize = 12;
  let visibleCount = $state(pageSize);
  let recipePicker: HTMLFieldSetElement;
  let selected = $state<Selection[]>([]);
  let error = $state('');
  const visible = $derived(recipesForPlanning(recipes, query, collection, searches, today));
  const selectedIds = $derived(new Set(selected.map(({ recipe }) => recipe.id)));

  function changeFilters(search: string, selectedCollection: string) {
    query = search;
    collection = selectedCollection;
    visibleCount = pageSize;
  }

  async function showMore(event: MouseEvent) {
    const firstNew = visibleCount;
    visibleCount += pageSize;
    if (event.detail === 0) {
      await tick();
      recipePicker.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')[firstNew]?.focus();
    }
  }

  function toggle(recipe: Recipe, checked: boolean) {
    if (checked) selected = [...selected, { id: crypto.randomUUID(), recipe, slot: defaultSlot, servings: '' }];
    else selected = selected.filter((item) => item.recipe.id !== recipe.id);
  }

  function useSlot(slot: MealSlot) {
    defaultSlot = slot;
    for (const item of selected) item.slot = slot;
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    error = '';
    const items: Batch['items'] = [];
    for (const item of selected) {
      const servings = item.servings.trim() ? parseQuantity(item.servings) : null;
      if (item.servings.trim() && (!servings || servings.numerator < 1)) {
        error = `Enter a positive serving quantity for ${item.recipe.title}.`;
        return;
      }
      items.push({ id: item.id, recipeId: item.recipe.id, recipeRevisionId: item.recipe.revisionId, slot: item.slot, servings });
    }
    if (items.length) await save({ type: 'plan-add-recipes', day, items });
  }
</script>

<form class="stack" aria-label="Plan multiple recipes" onsubmit={submit}>
  <div class="form-grid">
    <label>Date<input type="date" bind:value={day} required disabled={disabled} /></label>
    <label>Mealtime for all<select value={defaultSlot} onchange={(event) => useSlot(event.currentTarget.value)} disabled={disabled}>
      {#each slots as slot}<option>{slot}</option>{/each}
    </select></label>
  </div>
  <PlannerRecipeFilters {query} {collection} {searches} change={changeFilters} />
  <fieldset class="stack recipe-batch-picker" bind:this={recipePicker} disabled={disabled}>
    <legend>Choose recipes</legend>
    {#each visible.slice(0, visibleCount) as recipe (recipe.id)}
      <label class="check-label touch-check">
        <input type="checkbox" checked={selectedIds.has(recipe.id)} onchange={(event) => toggle(recipe, event.currentTarget.checked)} />
        {recipe.title}
      </label>
    {:else}<p>No matching recipes available to plan.</p>{/each}
    {#if visibleCount < visible.length}
      <button type="button" class="secondary" onclick={showMore}>Show more matching recipes</button>
    {/if}
  </fieldset>
  {#if selected.length}
    <section class="stack" aria-label="Selected meals">
      {#each selected as item (item.id)}
        <fieldset class="form-grid" disabled={disabled}>
          <legend>{item.recipe.title}</legend>
          <label>Mealtime<select bind:value={item.slot}>{#each slots as slot}<option>{slot}</option>{/each}</select></label>
          {#if item.recipe.servings}<label>Servings<input bind:value={item.servings} maxlength="40" placeholder={formatQuantity(item.recipe.servings)} /></label>{/if}
          <button type="button" class="quiet" aria-label={`Remove ${item.recipe.title} from selection`} onclick={() => toggle(item.recipe, false)}>Remove</button>
        </fieldset>
      {/each}
    </section>
  {/if}
  {#if error}<p role="alert">{error}</p>{/if}
  <div class="dialog-actions">
    <button class="primary" disabled={disabled || !selected.length}>Plan recipes</button>
    <button type="button" class="quiet" disabled={disabled} onclick={back}>Plan one item</button>
  </div>
</form>

<style>
  fieldset { min-width: 0; margin: 0; border: 1px solid var(--line); border-radius: .55rem; padding: .6rem .8rem; }
  legend { padding: 0 .25rem; font-weight: 600; overflow-wrap: anywhere; }
  .recipe-batch-picker { gap: .15rem; }
</style>
