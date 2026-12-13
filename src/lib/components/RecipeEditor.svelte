<script lang="ts">
  import { onMount } from 'svelte';
  import { ingredientsText } from '$lib/client/recipe-csv';
  import { uploadRecipePhoto } from '$lib/client/photo-upload';
  import { recipeContent, recipeLabels } from '$lib/domain/commands';
  import { parseIngredients } from '$lib/domain/ingredients';
  import type { Recipe, RecipeContent } from '$lib/domain/model';
  import { categoryFields, categoryLabels, categoryLengthLimit, recipeCategories, type CategoryOptions } from '$lib/domain/recipe-categories';
  import { maxPrepDays } from '$lib/domain/prep-reminders';
  import { parseQuantity } from '$lib/domain/quantities';

  let { recipe, initial, recovered, importNotes = [], message = '', categoryOptions, workspace, online, canSave, save, close }: {
    recipe?: Recipe; initial?: RecipeContent; recovered?: { labels: string[]; personalNotes: string }; importNotes?: string[]; message?: string;
    categoryOptions: CategoryOptions; workspace: string; online: boolean; canSave: boolean; save: (content: RecipeContent, labels: string[], notes: string) => Promise<boolean>; close: () => void;
  } = $props();
  const start = () => initial ?? recipe;
  const originalNotes = () => recovered?.personalNotes ?? recipe?.personalNotes ?? '';
  const originalLabels = () => (recovered?.labels ?? recipe?.labels)?.join(', ') ?? '';
  let title = $state(start()?.title ?? '');
  let categories = $state({ ...start()?.categories });
  let description = $state(start()?.description ?? '');
  let sourceUrl = $state(start()?.sourceUrl ?? '');
  let imageUrl = $state(start()?.imageUrl ?? '');
  let servings = $state(start()?.servings ? `${start()?.servings?.numerator}/${start()?.servings?.denominator}` : '');
  let yieldText = $state(start()?.yieldText ?? '');
  let prepMinutes: number | undefined = $state(start()?.prepMinutes ?? undefined);
  let cookMinutes: number | undefined = $state(start()?.cookMinutes ?? undefined);
  let totalMinutes: number | undefined = $state(start()?.totalMinutes ?? undefined);
  let ingredients = $state(ingredientsText(start()?.ingredients ?? []));
  let steps = $state(start()?.steps.join('\n') ?? '');
  let prepNotes = $state(start()?.prepNotes ?? '');
  let reminders = $state((start()?.prepReminders ?? []).map((reminder) => ({ ...reminder })));
  let hasNutrition = $state(!!start()?.nutrition);
  let calories = $state(start()?.nutrition?.calories ?? 0);
  let protein = $state(start()?.nutrition?.protein ?? 0);
  let carbs = $state(start()?.nutrition?.carbs ?? 0);
  let fat = $state(start()?.nutrition?.fat ?? 0);
  let nutritionSource = $state(start()?.nutrition?.source || 'Entered by cook');
  let notes = $state(originalNotes());
  let labels = $state(originalLabels());
  let busy = $state(false);
  let uploading = $state(false);
  let issue = $state('');
  let compact = $state(false);

  onMount(() => { compact = matchMedia('(max-width: 700px)').matches; });

  function revealInvalid(event: Event) {
    if (!(event.target instanceof HTMLElement)) return;
    const section = event.target.closest('details');
    if (section) section.open = true;
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (!canSave || busy || uploading) return;
    issue = '';
    const base = servings.trim() ? parseQuantity(servings) : null;
    if (servings.trim() && (!base || base.numerator <= 0)) { issue = 'Enter a positive serving quantity, such as 4 or 1 1/2.'; return; }
    const content = recipeContent.safeParse({ title: title.trim(), description, sourceUrl, imageUrl, servings: base, yieldText, prepMinutes: prepMinutes ?? null, cookMinutes: cookMinutes ?? null, totalMinutes: totalMinutes ?? null,
      ingredients: parseIngredients(ingredients), steps: steps.split(/\r?\n/).map((step) => step.trim()).filter(Boolean), prepNotes,
      categories: recipeCategories(categories) ?? (start()?.categories ? {} : undefined),
      prepReminders: reminders.length ? $state.snapshot(reminders) : undefined,
      nutrition: hasNutrition ? { calories, protein, carbs, fat, source: nutritionSource.trim() } : null });
    if (!content.success) { issue = `Check the recipe ${String(content.error.issues[0]?.path[0] ?? 'fields')}. ${content.error.issues[0]?.message ?? ''}`; return; }
    const parsedLabels = recipeLabels.safeParse(labels.split(',').map((label) => label.trim()).filter(Boolean));
    if (!parsedLabels.success) { issue = 'Enter up to 30 labels of 250 characters each.'; return; }
    busy = true;
    try { if (await save(content.data, parsedLabels.data, notes.trim())) close(); }
    finally { busy = false; }
  }

  async function selectPhoto(event: Event) {
    const file = (event.currentTarget as HTMLInputElement).files?.[0];
    if (!file) return;
    uploading = true; issue = '';
    try { imageUrl = await uploadRecipePhoto(file, workspace); }
    catch (cause) { issue = cause instanceof Error ? cause.message : 'The photo could not be uploaded.'; }
    finally { uploading = false; }
  }
</script>

<div class="dialog-scroll">
<form id="recipe-editor-form" class="stack" onsubmit={submit} oninvalidcapture={revealInvalid}>
  {#if importNotes.length}
    <ul class="notice" aria-label="Fields to review">{#each importNotes as note}<li>{note}</li>{/each}</ul>
  {/if}
  <div class="recipe-basics">
    <label>Recipe name<input bind:value={title} required maxlength="250" placeholder="Lemon and white bean salad" /></label>
    <label>Servings<input bind:value={servings} placeholder="4" /></label>
  </div>
  <div class="recipe-writing">
    <div><label>Ingredients<textarea bind:value={ingredients} rows="6" aria-describedby="ingredient-format" placeholder={'# Dressing\n2 tbsp lemon juice\n1/4 cup olive oil'}></textarea></label><small id="ingredient-format">One ingredient per line. Put # before a section heading.</small></div>
    <label>Directions<textarea bind:value={steps} rows="6" placeholder="One step per line"></textarea></label>
  </div>
  <details class="editor-options" open={!compact}>
    <summary>Recipe details</summary>
    <div class="stack">
      <label>Description<textarea bind:value={description} rows="2" maxlength="8000"></textarea></label>
      <div class="form-grid"><label>Source link<input type="url" bind:value={sourceUrl} /></label><label>Photo address<input type="text" inputmode="url" bind:value={imageUrl} placeholder="https://…" /></label></div>
      <label>Upload photo<input type="file" accept="image/*" disabled={!online || uploading} onchange={selectPhoto} /></label>{#if uploading}<p role="status">Preparing and uploading the photo…</p>{:else if !online}<small>Reconnect to upload a photo.</small>{/if}
      <label>Labels<input bind:value={labels} placeholder="Weeknight, vegetarian" /></label>
    </div>
  </details>
  <details class="editor-options" open={!!start()?.categories && !compact}>
    <summary>Recipe categories</summary>
    <div class="form-grid">
      {#each categoryFields as field (field)}
        <label>{categoryLabels[field]}<input bind:value={categories[field]} maxlength={categoryLengthLimit} list={`category-options-${field}`} /></label>
        <datalist id={`category-options-${field}`}>
          {#each categoryOptions[field] as option (option)}<option value={option}></option>{/each}
        </datalist>
      {/each}
    </div>
  </details>
  <details class="editor-options" open={!compact}>
    <summary>Timing and yield</summary>
    <div class="form-grid">
      <label>Yield notes<input bind:value={yieldText} placeholder="One 9-inch pie" maxlength="250" /></label>
      <label>Prep minutes<input type="number" bind:value={prepMinutes} min="0" max="10080" /></label>
      <label>Cook minutes<input type="number" bind:value={cookMinutes} min="0" max="10080" /></label>
      <div><label>Total minutes<input type="number" bind:value={totalMinutes} min="0" max="20160" aria-describedby="elapsed-time-note" /></label><small id="elapsed-time-note">Include chilling or resting time.</small></div>
    </div>
  </details>
  <details class="editor-options" open={!compact}>
    <summary>Notes and nutrition</summary>
    <div class="stack">
      <label>Prep notes<textarea bind:value={prepNotes} rows="2"></textarea></label>
      {#if reminders.length}
        <div class="stack" aria-label="Prep reminders">
          {#each reminders as reminder, index (reminder.id)}
            <div class="form-grid">
              <label>Prep task {index + 1}<input bind:value={reminder.text} maxlength="250" required /></label>
              <label>Days before cooking<input type="number" bind:value={reminder.daysBefore} min="0" max={maxPrepDays} required /></label>
              <button class="quiet" type="button" aria-label={`Remove prep task ${index + 1}`} onclick={() => reminders.splice(index, 1)}>Remove</button>
            </div>
          {/each}
        </div>
      {/if}
      <button class="secondary" type="button" onclick={() => reminders.push({ id: crypto.randomUUID(), text: '', daysBefore: 1 })}>Add prep reminder</button>
      <label>Personal notes<textarea bind:value={notes} rows="2" maxlength="8000"></textarea></label>
      <label class="check-label"><input type="checkbox" bind:checked={hasNutrition} /> Add nutrition per serving</label>
      {#if hasNutrition}
        <div class="form-grid"><label>Calories<input type="number" bind:value={calories} min="0" max="100000" step="any" required /></label><label>Protein (g)<input type="number" bind:value={protein} min="0" max="10000" step="any" required /></label><label>Carbs (g)<input type="number" bind:value={carbs} min="0" max="10000" step="any" required /></label><label>Fat (g)<input type="number" bind:value={fat} min="0" max="10000" step="any" required /></label></div>
        <label>Nutrition source<input bind:value={nutritionSource} required maxlength="250" /></label>
      {/if}
    </div>
  </details>
</form>
</div>
<footer class="dialog-footer">
  {#if issue}<p class="notice" role="alert">{issue}</p>{/if}
  {#if message}<p class="notice" role="status">{message}</p>{/if}
  <div class="dialog-actions">
    <button type="button" class="secondary" onclick={close}>Cancel</button>
    <button type="submit" form="recipe-editor-form" class="primary" disabled={!canSave || busy || uploading}>{busy ? 'Saving…' : 'Save recipe'}</button>
  </div>
</footer>
