import type { MealSlot, PlanEntry } from './model.ts';

export const nutrientKeys = ['calories', 'protein', 'carbs', 'fat'] as const;
export type Nutrients = { calories: number; protein: number; carbs: number; fat: number };
export type RecipeNutrition = Nutrients & { source: string };
export type FoodLogEntry = { id: string; day: string; slot: MealSlot; label: string; nutrients: Nutrients };
export type FoodLogDay = { rows: FoodLogEntry[]; planned: ReturnType<typeof plannedNutrition> };
export const emptyNutrients: Nutrients = { calories: 0, protein: 0, carbs: 0, fat: 0 };

export function scaleNutrition(nutrients: Nutrients, multiplier: number): Nutrients {
  return { calories: nutrients.calories * multiplier, protein: nutrients.protein * multiplier, carbs: nutrients.carbs * multiplier, fat: nutrients.fat * multiplier };
}

export function nutritionTotal(items: Nutrients[]): Nutrients {
  return items.reduce((total, item) => ({ calories: total.calories + item.calories, protein: total.protein + item.protein, carbs: total.carbs + item.carbs, fat: total.fat + item.fat }), emptyNutrients);
}

export function mealNutrition(entry: PlanEntry): Nutrients | undefined {
  if (!('recipe' in entry) || !entry.recipe?.nutrition || !entry.servings) return;
  return scaleNutrition(entry.recipe.nutrition, entry.servings.numerator / entry.servings.denominator);
}

export function plannedNutrition(entries: PlanEntry[], day: string) {
  let missing = 0;
  const sources: { id: string; title: string; slot: MealSlot; servings: number | null; nutrition: RecipeNutrition }[] = [];
  const available = entries.flatMap((entry) => {
    if (entry.day !== day || !('recipe' in entry) || !entry.recipe) return [];
    const nutrition = entry.recipe.nutrition;
    const servings = entry.servings ? entry.servings.numerator / entry.servings.denominator : null;
    if (nutrition) sources.push({ id: entry.id, title: entry.title, slot: entry.slot, servings, nutrition });
    const total = mealNutrition(entry);
    if (!total) { missing += 1; return []; }
    return [total];
  });
  return { nutrients: nutritionTotal(available), missing, sources };
}
