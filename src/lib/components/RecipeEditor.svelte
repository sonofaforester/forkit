<script lang="ts">
  import { X } from '@lucide/svelte';
  import { ingredientsText } from '$lib/client/recipe-csv';
  import { parseIngredients } from '$lib/domain/ingredients';
  import type { Recipe, RecipeContent } from '$lib/domain/model';
  import { parseQuantity } from '$lib/domain/quantities';

  let { recipe, initial, save, close }: { recipe?: Recipe; initial?: RecipeContent; save: (content: RecipeContent, labels: string[], notes: string) => Promise<boolean>; close: () => void } = $props();
  const start = () => recipe ?? initial;
  const originalNotes = () => recipe?.personalNotes ?? '';
  const originalLabels = () => recipe?.labels.join(', ') ?? '';
  let title = $state(start()?.title ?? '');
  let description = $state(start()?.description ?? '');
  let sourceUrl = $state(start()?.sourceUrl ?? '');
  let imageUrl = $state(start()?.imageUrl ?? '');
  let servings = $state(start()?.servings ? `${start()?.servings?.numerator}/${start()?.servings?.denominator}` : '');
  let yieldText = $state(start()?.yieldText ?? '');
  let prepMinutes: number | undefined = $state(start()?.prepMinutes ?? undefined);
  let cookMinutes: number | undefined = $state(start()?.cookMinutes ?? undefined);
  let ingredients = $state(ingredientsText(start()?.ingredients ?? []));
  let steps = $state(start()?.steps.join('\n') ?? '');
  let prepNotes = $state(start()?.prepNotes ?? '');
  let notes = $state(originalNotes());
  let labels = $state(originalLabels());
  let busy = $state(false);
  let issue = $state('');

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    issue = '';
    const base = servings.trim() ? parseQuantity(servings) : null;
    if (servings.trim() && (!base || base.numerator <= 0)) { issue = 'Enter a positive serving quantity, such as 4 or 1 1/2.'; return; }
    busy = true;
    const content = { title: title.trim(), description, sourceUrl, imageUrl, servings: base, yieldText, prepMinutes: prepMinutes ?? null, cookMinutes: cookMinutes ?? null,
      ingredients: parseIngredients(ingredients), steps: steps.split(/\r?\n/).map((step) => step.trim()).filter(Boolean), prepNotes };
    try { if (await save(content, labels.split(',').map((label) => label.trim()).filter(Boolean), notes)) close(); }
    finally { busy = false; }
  }
</script>

<form class="stack" onsubmit={submit}>
  <div class="dialog-heading"><h2>{recipe ? 'Edit recipe' : initial ? 'Review recipe' : 'New recipe'}</h2><button type="button" class="icon-button" aria-label="Close" onclick={close}><X size={20} /></button></div>
  <label>Recipe name<input bind:value={title} required maxlength="250" placeholder="Lemon and white bean salad" /></label>
  <label>Description<textarea bind:value={description} rows="2" maxlength="8000"></textarea></label>
  <div class="form-grid">
    <label>Servings<input bind:value={servings} placeholder="4" /></label>
    <label>Yield notes<input bind:value={yieldText} placeholder="One 9-inch pie" maxlength="250" /></label>
    <label>Prep minutes<input type="number" bind:value={prepMinutes} min="0" max="10080" /></label>
    <label>Cook minutes<input type="number" bind:value={cookMinutes} min="0" max="10080" /></label>
  </div>
  <div><label>Ingredients<textarea bind:value={ingredients} rows="5" aria-describedby="ingredient-format" placeholder={'# Dressing\n2 tbsp lemon juice\n1/4 cup olive oil'}></textarea></label><small id="ingredient-format">One ingredient per line. Put # before a section heading.</small></div>
  <label>Directions<textarea bind:value={steps} rows="5" placeholder="One step per line"></textarea></label>
  <div class="form-grid"><label>Source link<input type="url" bind:value={sourceUrl} /></label><label>Photo URL<input type="url" bind:value={imageUrl} /></label></div>
  <label>Labels<input bind:value={labels} placeholder="Weeknight, vegetarian" /></label>
  <label>Prep notes<textarea bind:value={prepNotes} rows="2"></textarea></label>
  <label>Personal notes<textarea bind:value={notes} rows="2"></textarea></label>
  {#if issue}<p class="notice" role="alert">{issue}</p>{/if}
  <div class="dialog-actions"><button type="button" class="secondary" onclick={close}>Cancel</button><button class="primary" disabled={busy}>{busy ? 'Saving…' : 'Save recipe'}</button></div>
</form>
