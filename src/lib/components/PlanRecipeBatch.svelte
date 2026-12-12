<script lang="ts">
  import { untrack } from 'svelte';
  import type { Change } from '$lib/domain/commands';
  import type { MealSlot, Recipe } from '$lib/domain/model';
  import { formatQuantity, parseQuantity } from '$lib/domain/quantities';

  type Batch = Extract<Change, { type: 'plan-add-recipes' }>;
  type Selection = { id: string; recipe: Recipe; slot: MealSlot; servings: string };

  let { recipes, initialDay, initialSlot, slots, disabled, save, back }: {
    recipes: Recipe[]; initialDay: string; initialSlot: MealSlot; slots: readonly MealSlot[]; disabled: boolean;
    save: (command: Batch) => Promise<boolean>; back: () => void;
  } = $props();
  let day = $state(untrack(() => initialDay));
  let defaultSlot = $state(untrack(() => initialSlot));
  let query = $state('');
  let queue = $state(false);
  let selected = $state<Selection[]>([]);
  let error = $state('');
  const visible = $derived(recipes.filter((recipe) => !recipe.onlyMe && (!queue || recipe.queued)
    && recipe.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())));
  const selectedIds = $derived(new Set(selected.map(({ recipe }) => recipe.id)));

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
    <label>Find recipes<input type="search" bind:value={query} maxlength="250" /></label>
    <label>Recipe collection<select onchange={(event) => queue = event.currentTarget.value === 'queue'}>
      <option value="all">All recipes</option><option value="queue">Queue</option>
    </select></label>
  </div>
  <fieldset class="stack recipe-batch-picker" disabled={disabled}>
    <legend>Choose recipes</legend>
    {#each visible as recipe (recipe.id)}
      <label class="check-label touch-check">
        <input type="checkbox" checked={selectedIds.has(recipe.id)} onchange={(event) => toggle(recipe, event.currentTarget.checked)} />
        {recipe.title}
      </label>
    {:else}<p>No matching recipes available to plan.</p>{/each}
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
  .recipe-batch-picker { max-height: 15rem; overflow: auto; gap: .15rem; }
  @media (max-width: 700px) { .recipe-batch-picker { max-height: none; overflow: visible; } }
</style>
