import type { Nutrients } from './nutrition.ts';

export const plannerNutrients = ['calories', 'protein', 'carbs', 'fat'] as const;
export const plannerDisplaySettings = ['photos', 'servings', 'dailyTotals', ...plannerNutrients] as const;
export type PlannerDisplaySetting = typeof plannerDisplaySettings[number];
export type PlannerDisplay = Partial<Record<PlannerDisplaySetting, boolean>>;

export const plannerNutrientLabels = { calories: 'Calories', protein: 'Protein', carbs: 'Carbs', fat: 'Fat' };

export function plannerNutritionText(nutrients: Nutrients, shown: readonly (keyof Nutrients)[]) {
  return shown.map((key) => `${plannerNutrientLabels[key]} ${Math.round(nutrients[key])}${key === 'calories' ? '' : ' g'}`).join(' · ');
}
