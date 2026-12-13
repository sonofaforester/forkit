import { projectGroceryItems, type GroceryItemOverrides } from './grocery-item-overrides.ts';
import { parseIngredient, type Ingredient } from './ingredients.ts';
import { normalizeIngredient, type Contribution, type GroceryRow, type GroceryState } from './groceries.ts';
import { divide, formatExactQuantity, multiply, type Quantity } from './quantities.ts';
import type { FoodLogEntry, Nutrients, RecipeNutrition } from './nutrition.ts';
import type { CategoryField, RecipeCategories } from './recipe-categories.ts';
import type { PlannerDisplay } from './planner-display.ts';

export const slots = ['Breakfast', 'Lunch', 'Dinner', 'Snack'] as const;
export type MealSlot = string;
export const planEntryKinds = ['recipe', 'ingredient', 'note', 'leftover', 'frozen'] as const;
export const planKindLabels = { recipe: 'Recipe', ingredient: 'Ingredient', note: 'Note', leftover: 'Leftover', frozen: 'Freezer meal' };
export type PlanEntrySelection = { slotNames: MealSlot[]; entryKinds: (typeof planEntryKinds[number])[] };
export type PrepReminder = { id: string; text: string; daysBefore: number };

export type RecipeContent = {
  title: string;
  description: string;
  sourceUrl: string;
  imageUrl: string;
  servings: Quantity | null;
  yieldText: string;
  prepMinutes: number | null;
  cookMinutes: number | null;
  totalMinutes?: number | null;
  ingredients: Ingredient[];
  steps: string[];
  prepNotes: string;
  prepReminders?: PrepReminder[];
  categories?: RecipeCategories;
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
  timesPlanned?: number;
  onlyMe?: boolean;
};

type PlanBase = { id: string; day: string; slot: MealSlot; title: string; version: number; completed?: boolean };
export type PlanEntry = PlanBase & (
  | { kind: 'recipe' | 'leftover' | 'frozen'; recipeId: string; revisionId: string; recipe: RecipeContent; servings: Quantity | null }
  | { kind: 'ingredient'; ingredient: Ingredient }
  | { kind: 'note'; thawFor?: string | null }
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
  mergedInto?: string;
};

export type Staple = { id: string; name: string; storeId: string; aisle: string };
export const manualBatchLimit = 20;
export type Store = { id: string; name: string; aisles: string[] };
export type Preference = { ingredientId: string; storeId: string; aisle: string };
export type GroceryPlacement = { sourceId: string; storeId: string; aisle: string };
export type Menu = { id: string; name: string; entries: number; days?: number };
export type PlanPreviewEntry = { id: string; day: string; slot: MealSlot; title: string };
export type BulkRemovalPreview = {
  meals: (PlanPreviewEntry & { kind: typeof planEntryKinds[number]; reservedPortions: number | null })[];
  fingerprint: string;
};
export type BulkServingPreview = { meals: (PlanPreviewEntry & { servings: Quantity })[]; fingerprint: string };
export type PlanPreview = { additions: PlanPreviewEntry[]; overlaps: PlanPreviewEntry[]; fingerprint: string };
export type MenuPreview = PlanPreview & { id: string; name: string; start: string; end: string };
export type PlanCopyDates = { sourceStart: string; sourceEnd: string; targetStart: string; targetEnd: string };
export type CopyWeekPreview = PlanPreview & PlanCopyDates & { destinationCount: number };
export type FreezerBatch = { id: string; recipeId: string; revisionId: string; name: string; frozenDay: string; total: number; available: number };
export type Kitchen = { id: string; name: string; role: 'owner' | 'member' };
export type KitchenMember = { id: string; label: string; role: 'owner' | 'member' };
export const recipeSorts = ['title', 'rating', 'recently-planned', 'most-planned', 'ingredient-match'] as const;
export type RecipeSort = typeof recipeSorts[number];
export const planningCountMinimums = [1, 3, 5, 10] as const;
export const lastPlannedMonthMinimums = [1, 3, 6, 12] as const;
export const ingredientCountLimits = [5, 10, 15] as const;
export type NutritionRange = { min?: number; max?: number };
export type RecipeFilters = {
  query: string; label: string; queued: boolean; includes: string; excludes: string; minimumRating: number; neverPlanned: boolean;
  minimumMinutes?: number; maximumMinutes?: number; maximumPrepMinutes?: number; maximumIngredients?: typeof ingredientCountLimits[number];
  nutrition?: Partial<Record<keyof Nutrients, NutritionRange>>; sort?: RecipeSort;
  minimumTimesPlanned?: typeof planningCountMinimums[number];
  lastPlannedMonthsAgo?: typeof lastPlannedMonthMinimums[number];
  hideRecentlyPlanned?: boolean;
  categories?: RecipeCategories;
  categorySelections?: Partial<Record<CategoryField, string[]>>;
  labels?: string[];
  includesAny?: string;
};
export type ArchivedRecipeCursor = { id: string; archivedAt: string };
export type ArchivedRecipe = ArchivedRecipeCursor & { title: string; revisionId: string };
export type ArchivedRecipePage = { recipes: ArchivedRecipe[]; next: ArchivedRecipeCursor | null };
export type SavedSearch = { id: string; name: string; filters: RecipeFilters };

export type GroceryList = {
  id: string;
  start: string;
  end: string;
  revision: number;
  rangeRevision: number;
  defaultStoreId?: string;
  itemOverrides?: GroceryItemOverrides;
  generatedState: Record<string, GroceryState>;
  manual: ManualItem[];
  lastRemovedManual?: ManualItem;
};

export type RecipePlanningHistory = { timesPlanned: number; lastPlanned: string | null };

export type WorkspaceView = {
  accountId: string;
  metricUnits?: boolean;
  weekStartsOn?: number;
  plannerDisplay?: PlannerDisplay;
  workspaceId: string;
  timeZone: string;
  recipes: Recipe[];
  planningHistoryOutsideSnapshot?: Record<string, RecipePlanningHistory>;
  plan: PlanEntry[];
  groceries: GroceryList;
  stores: Store[];
  staples: Staple[];
  preferences: Preference[];
  placements?: GroceryPlacement[];
  menus: Menu[];
  freezer: FreezerBatch[];
  foodLog: FoodLogEntry[];
  nutritionGoals: Nutrients | null;
  kitchens: Kitchen[];
  members: KitchenMember[];
  savedSearches: SavedSearch[];
  mealSlots: MealSlot[];
  mealSlotColors?: Record<string, string>;
  hiddenPrepReminders?: string[];
};

export function listContributions(entries: PlanEntry[], start: string, end: string, preferences: Preference[] = [], placements: GroceryPlacement[] = [], defaultStoreId = ''): Contribution[] {
  const destinations = new Map(preferences.map((preference) => [preference.ingredientId, preference]));
  const localDestinations = new Map(placements.map((placement) => [placement.sourceId, placement]));
  return entries.flatMap((entry) => {
    if (entry.day < start || entry.day > end || entry.kind === 'note' || entry.kind === 'leftover' || entry.kind === 'frozen') return [];
    const scale = entry.kind === 'recipe' && entry.servings && entry.recipe.servings ? divide(entry.servings, entry.recipe.servings) : null;
    const ingredients = entry.kind === 'ingredient' ? [entry.ingredient] : entry.recipe.ingredients;
    return ingredients.map((ingredient) => {
      const id = `${entry.id}/${ingredient.id}`;
      const destination = localDestinations.get(id) ?? destinations.get(normalizeIngredient(ingredient.name));
      return {
        id,
        name: ingredient.name,
        amount: ingredient.amount && scale ? multiply(ingredient.amount, scale) : ingredient.amount,
        unit: ingredient.unit,
        storeId: destination?.storeId ?? defaultStoreId,
        aisle: destination?.aisle ?? '',
        source: `${entry.title} · ${entry.day}`
      };
    });
  });
}

export type GroceryView = Pick<WorkspaceView, 'plan' | 'groceries' | 'stores' | 'preferences' | 'placements'>;

export function groceryRows(view: Omit<GroceryView, 'stores'>): GroceryRow[] {
  return projectGroceryItems(listContributions(view.plan, view.groceries.start, view.groceries.end, view.preferences, view.placements, view.groceries.defaultStoreId), view.groceries.itemOverrides);
}

export function shoppingStores(stores: Store[], defaultStoreId = ''): Store[] {
  const available = [{ id: '', name: 'Unassigned', aisles: [] }, ...stores];
  const preferred = stores.find((store) => store.id === defaultStoreId);
  return preferred ? [preferred, ...available.filter((store) => store.id !== preferred.id)] : available;
}

export function manualItem(id: string, input: string, storeId = '', aisle = ''): ManualItem {
  const ingredient = parseIngredient(input, '', id);
  return { id, name: ingredient.name, amount: ingredient.amount, unit: ingredient.unit, storeId, aisle, status: 'needed', version: 0 };
}

export function groceryItemInput(item: { name: string; amount: Quantity | null; unit: string }): string {
  return [item.amount ? formatExactQuantity(item.amount) : '', item.unit, item.name].filter(Boolean).join(' ');
}

export function sameStaple(current: Staple | undefined, selected: Staple): boolean {
  return !!current && current.id === selected.id && current.name === selected.name && current.storeId === selected.storeId && current.aisle === selected.aisle;
}

export function editManualItem(previous: ManualItem, storeId: string, aisle: string, input?: string): ManualItem {
  const edited = input === undefined ? { ...previous, storeId, aisle } : manualItem(previous.id, input, storeId, aisle);
  const sameItem = previous.name === edited.name && previous.unit === edited.unit
    && previous.amount?.numerator === edited.amount?.numerator && previous.amount?.denominator === edited.amount?.denominator;
  return { ...edited, status: sameItem ? previous.status : edited.status, version: previous.version + 1 };
}
