import { parseIngredient, type Ingredient } from './ingredients.ts';
import { projectGroceries, type Contribution, type GroceryRow, type GroceryState } from './groceries.ts';
import { divide, multiply, type Quantity } from './quantities.ts';
import type { FoodLogEntry, Nutrients, RecipeNutrition } from './nutrition.ts';

export const slots = ['Breakfast', 'Lunch', 'Dinner', 'Snack'] as const;
export type MealSlot = string;

export type RecipeContent = {
  title: string;
  description: string;
  sourceUrl: string;
  imageUrl: string;
  servings: Quantity | null;
  yieldText: string;
  prepMinutes: number | null;
  cookMinutes: number | null;
  ingredients: Ingredient[];
  steps: string[];
  prepNotes: string;
  nutrition?: RecipeNutrition | null;
};

export type Recipe = RecipeContent & {
  id: string;
  revisionId: string;
  labels: string[];
  queued: boolean;
  personalNotes: string;
  rating?: number | null;
  lastPlanned?: string | null;
  onlyMe?: boolean;
};

type PlanBase = { id: string; day: string; slot: MealSlot; title: string; version: number; completed?: boolean };
export type PlanEntry = PlanBase & (
  | { kind: 'recipe' | 'leftover' | 'frozen'; recipeId: string; revisionId: string; recipe: RecipeContent; servings: Quantity | null }
  | { kind: 'ingredient'; ingredient: Ingredient }
  | { kind: 'note' }
);

export type ManualItem = {
  id: string;
  name: string;
  amount: Quantity | null;
  unit: string;
  storeId: string;
  aisle: string;
  status: 'needed' | 'checked' | 'skipped';
  version: number;
};

export type Staple = { id: string; name: string; storeId: string; aisle: string };
export type Store = { id: string; name: string; aisles: string[] };
export type Preference = { ingredientId: string; storeId: string; aisle: string };
export type Menu = { id: string; name: string; entries: number };
export type FreezerBatch = { id: string; recipeId: string; revisionId: string; name: string; frozenDay: string; total: number; available: number };
export type Kitchen = { id: string; name: string; role: 'owner' | 'member' };
export type KitchenMember = { id: string; label: string; role: 'owner' | 'member' };
export type RecipeFilters = { query: string; label: string; queued: boolean; includes: string; excludes: string; minimumRating: number; neverPlanned: boolean };
export type SavedSearch = { id: string; name: string; filters: RecipeFilters };

export type GroceryList = {
  id: string;
  start: string;
  end: string;
  revision: number;
  rangeRevision: number;
  generatedState: Record<string, GroceryState>;
  manual: ManualItem[];
};

export type WorkspaceView = {
  accountId: string;
  workspaceId: string;
  timeZone: string;
  recipes: Recipe[];
  plan: PlanEntry[];
  groceries: GroceryList;
  stores: Store[];
  staples: Staple[];
  preferences: Preference[];
  menus: Menu[];
  freezer: FreezerBatch[];
  foodLog: FoodLogEntry[];
  nutritionGoals: Nutrients | null;
  kitchens: Kitchen[];
  members: KitchenMember[];
  savedSearches: SavedSearch[];
  mealSlots: MealSlot[];
};

export function listContributions(entries: PlanEntry[], start: string, end: string, preferences: Preference[] = []): Contribution[] {
  const destinations = new Map(preferences.map((preference) => [preference.ingredientId, preference.storeId]));
  return entries.flatMap((entry) => {
    if (entry.day < start || entry.day > end || entry.kind === 'note' || entry.kind === 'leftover' || entry.kind === 'frozen') return [];
    const scale = entry.kind === 'recipe' && entry.servings && entry.recipe.servings ? divide(entry.servings, entry.recipe.servings) : null;
    const ingredients = entry.kind === 'ingredient' ? [entry.ingredient] : entry.recipe.ingredients;
    return ingredients.map((ingredient) => ({
      id: `${entry.id}/${ingredient.id}`,
      name: ingredient.name,
      amount: ingredient.amount && scale ? multiply(ingredient.amount, scale) : ingredient.amount,
      unit: ingredient.unit,
      storeId: destinations.get(ingredient.name.trim().toLowerCase()) ?? '',
      source: `${entry.title} · ${entry.day}`
    }));
  });
}

export function groceryRows(view: WorkspaceView): GroceryRow[] {
  return projectGroceries(listContributions(view.plan, view.groceries.start, view.groceries.end, view.preferences));
}

export function manualItem(id: string, input: string, storeId = '', aisle = ''): ManualItem {
  const ingredient = parseIngredient(input, '', id);
  return { id, name: ingredient.name, amount: ingredient.amount, unit: ingredient.unit, storeId, aisle, status: 'needed', version: 0 };
}
