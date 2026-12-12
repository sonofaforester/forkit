import type { Recipe, RecipeContent, RecipeFilters, SavedSearch } from './model.ts';
import { addDays, addMonths, localDay } from './dates.ts';
import { categoryFields, normalizeCategory, type CategoryField } from './recipe-categories.ts';
import { nutrientKeys } from './nutrition.ts';

export const defaultRecipeFilters = {
  query: '', label: '', queued: false, includes: '', excludes: '', minimumRating: 0, neverPlanned: false, sort: 'title'
} satisfies RecipeFilters;

const compareTitle = new Intl.Collator('en', { sensitivity: 'base' }).compare;

function terms(value: string): string[] {
  return value.toLowerCase().split(',').map((term) => term.trim()).filter(Boolean);
}

export function totalRecipeMinutes(recipe: RecipeContent): number | null {
  const { prepMinutes, cookMinutes, totalMinutes } = recipe;
  return totalMinutes ?? (prepMinutes === null || cookMinutes === null ? null : prepMinutes + cookMinutes);
}

export function recipesForPlanning(recipes: Recipe[], query: string, collection: string, searches: SavedSearch[], today?: string): Recipe[] {
  const eligible = recipes.filter(({ onlyMe }) => !onlyMe);
  const search = searches.find(({ id }) => id === collection);
  if (!search) return discoverRecipes(eligible, { ...defaultRecipeFilters, query, queued: collection === 'queue' }, today);
  const title = query.trim().toLowerCase();
  return discoverRecipes(eligible, search.filters, today).filter((recipe) => recipe.title.toLowerCase().includes(title));
}

function within(value: number | null | undefined, min?: number, max?: number): boolean {
  if (min === undefined && max === undefined) return true;
  return value != null && (min === undefined || value >= min) && (max === undefined || value <= max);
}

function planningCount({ timesPlanned, lastPlanned }: Recipe): number {
  return timesPlanned ?? (lastPlanned ? 1 : 0);
}

export function labelsInSearch(filters: RecipeFilters): string[] {
  return filters.labels ?? (filters.label ? [filters.label] : []);
}

export function categoriesInSearch(filters: RecipeFilters, field: CategoryField): string[] {
  const single = filters.categories?.[field];
  return filters.categorySelections?.[field] ?? (single ? [single] : []);
}

export function discoverRecipes(recipes: Recipe[], filters: RecipeFilters, today = localDay()): Recipe[] {
  const recentCutoff = filters.hideRecentlyPlanned ? addDays(today, -14) : undefined;
  const olderCutoff = filters.lastPlannedMonthsAgo ? addMonths(today, -filters.lastPlannedMonthsAgo) : undefined;
  const query = filters.query.trim().toLowerCase();
  const requestedLabels = new Set(labelsInSearch(filters).map(normalizeCategory));
  const categories = categoryFields.flatMap((field) => {
    const values = categoriesInSearch(filters, field).map(normalizeCategory);
    return values.length ? [{ field, values }] : [];
  });
  const included = terms(filters.includes);
  const alternatives = [...new Set(terms(filters.includesAny ?? ''))];
  const excluded = terms(filters.excludes);
  const ingredientMatches = new Map<string, number>();
  const matches = recipes.filter((recipe) => {
    if (!recipe.title.toLowerCase().includes(query)) return false;
    if (requestedLabels.size && !recipe.labels.some((label) => requestedLabels.has(normalizeCategory(label)))) return false;
    if (!categories.every(({ field, values }) => values.includes(normalizeCategory(recipe.categories?.[field])))) return false;
    if ((filters.queued && !recipe.queued) || (filters.neverPlanned && recipe.lastPlanned)) return false;
    if ((recipe.rating ?? 0) < filters.minimumRating) return false;
    if (planningCount(recipe) < (filters.minimumTimesPlanned ?? 0)) return false;
    if (olderCutoff && (!recipe.lastPlanned || recipe.lastPlanned > olderCutoff)) return false;
    if (recentCutoff && recipe.lastPlanned && recipe.lastPlanned >= recentCutoff) return false;
    if (!within(totalRecipeMinutes(recipe), filters.minimumMinutes, filters.maximumMinutes)) return false;
    if (!within(recipe.prepMinutes, undefined, filters.maximumPrepMinutes)) return false;
    if (!within(recipe.ingredients.length, undefined, filters.maximumIngredients)) return false;
    if (!nutrientKeys.every((key) => {
      const range = filters.nutrition?.[key];
      return within(recipe.nutrition?.[key], range?.min, range?.max);
    })) return false;
    const ingredients = recipe.ingredients.map(({ name }) => name.toLowerCase());
    const hasIngredient = (term: string) => ingredients.some((ingredient) => ingredient.includes(term));
    if (!included.every(hasIngredient) || excluded.some(hasIngredient)) return false;
    const matchingAlternatives = alternatives.filter(hasIngredient).length;
    if (alternatives.length && !matchingAlternatives) return false;
    ingredientMatches.set(recipe.id, matchingAlternatives);
    return true;
  });
  return matches.sort((left, right) => {
    let priority = 0;
    if (filters.sort === 'ingredient-match') priority = (ingredientMatches.get(right.id) ?? 0) - (ingredientMatches.get(left.id) ?? 0);
    if (filters.sort === 'rating') priority = (right.rating ?? 0) - (left.rating ?? 0);
    if (filters.sort === 'most-planned') priority = planningCount(right) - planningCount(left);
    if (filters.sort === 'recently-planned') priority = (right.lastPlanned ?? '').localeCompare(left.lastPlanned ?? '');
    return priority || compareTitle(left.title, right.title) || left.id.localeCompare(right.id);
  });
}
