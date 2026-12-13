<script lang="ts">
  import { displayRecipeAmount } from '$lib/domain/groceries';
  import type { RecipeContent } from '$lib/domain/model';
  import { divide, formatQuantity, multiply, type Quantity } from '$lib/domain/quantities';
  import { categoryFields, categoryLabels } from '$lib/domain/recipe-categories';
  import { totalRecipeMinutes } from '$lib/domain/recipe-discovery';

  let { recipe, servings, metric, personalNotes, printed = false }: {
    recipe: RecipeContent; servings?: Quantity | null; metric: boolean; personalNotes?: string; printed?: boolean;
  } = $props();
  const scale = $derived(recipe.servings && servings ? divide(servings, recipe.servings) : null);
</script>

{#if printed}
  {@const totalMinutes = totalRecipeMinutes(recipe)}
  {#if recipe.description}<p>{recipe.description}</p>{/if}
  {#if servings}<p>Serves {formatQuantity(servings)}</p>{:else if recipe.yieldText}<p>{recipe.yieldText}</p>{/if}
  {#if totalMinutes !== null}<p>Total time {totalMinutes} min</p>{/if}
{/if}
{#if recipe.categories && categoryFields.some((field) => recipe.categories?.[field])}
  <ul class="tags recipe-category-tags" aria-label="Recipe categories">
    {#each categoryFields as field (field)}{#if recipe.categories[field]}<li>{categoryLabels[field]} · {recipe.categories[field]}</li>{/if}{/each}
  </ul>
{/if}
<div class:recipe-reading={!printed}>
  <section>
    <h3>Ingredients</h3>
    <ul>
      {#each recipe.ingredients as ingredient, index (ingredient.id)}
        {#if ingredient.section && ingredient.section !== recipe.ingredients[index - 1]?.section}<li class="ingredient-section">{ingredient.section}</li>{/if}
        <li>{ingredient.amount && (metric || (scale && scale.numerator !== scale.denominator)) ? `${displayRecipeAmount(scale ? multiply(ingredient.amount, scale) : ingredient.amount, ingredient.unit, metric)} ${ingredient.name}` : ingredient.original}</li>
      {/each}
    </ul>
  </section>
  <section>
    <h3>Directions</h3>
    <ol>{#each recipe.steps as step}<li>{step}</li>{/each}</ol>
  </section>
</div>
{#if recipe.prepNotes}<h3>Prep notes</h3><p>{recipe.prepNotes}</p>{/if}
{#if recipe.prepReminders?.length}
  <h3>Prep reminders</h3>
  <ul>{#each recipe.prepReminders as reminder (reminder.id)}
    <li>{reminder.text} <small>{reminder.daysBefore === 0 ? 'Cooking day' : `${reminder.daysBefore} ${reminder.daysBefore === 1 ? 'day' : 'days'} before cooking`}</small></li>
  {/each}</ul>
{/if}
{#if personalNotes}<h3>Personal notes</h3><p>{personalNotes}</p>{/if}
{#if recipe.nutrition}<h3>Nutrition per serving</h3><p>{recipe.nutrition.calories} kcal · {recipe.nutrition.protein} g protein · {recipe.nutrition.carbs} g carbs · {recipe.nutrition.fat} g fat</p><small>Source: {recipe.nutrition.source}</small>{/if}
{#if printed && recipe.sourceUrl}<p>Original recipe <a href={recipe.sourceUrl}>{recipe.sourceUrl}</a></p>{/if}
