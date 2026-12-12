import type { MealSlot, PlanEntry } from './model.ts';

export type Nutrients = { calories: number; protein: number; carbs: number; fat: number };
export type RecipeNutrition = Nutrients & { source: string };
export type FoodLogEntry = { id: string; day: string; slot: MealSlot; label: string; nutrients: Nutrients };
export const emptyNutrients: Nutrients = { calories: 0, protein: 0, carbs: 0, fat: 0 };

export function scaleNutrition(nutrients: Nutrients, multiplier: number): Nutrients {
  return { calories: nutrients.calories * multiplier, protein: nutrients.protein * multiplier, carbs: nutrients.carbs * multiplier, fat: nutrients.fat * multiplier };
}

export function nutritionTotal(items: Nutrients[]): Nutrients {
  return items.reduce((total, item) => ({ calories: total.calories + item.calories, protein: total.protein + item.protein, carbs: total.carbs + item.carbs, fat: total.fat + item.fat }), emptyNutrients);
}

export function plannedNutrition(entries: PlanEntry[], day: string) {
  let missing = 0;
  const available = entries.flatMap((entry) => {
    if (entry.day !== day || !('recipe' in entry) || !entry.recipe) return [];
    if (!entry.recipe.nutrition || !entry.servings) { missing += 1; return []; }
    return [scaleNutrition(entry.recipe.nutrition, entry.servings.numerator / entry.servings.denominator)];
  });
  return { nutrients: nutritionTotal(available), missing };
}
