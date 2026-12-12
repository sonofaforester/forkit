import type { PlanEntry, Recipe, RecipePlanningHistory } from './model.ts';

export function withRecipePlanningHistory(recipes: Recipe[], plan: PlanEntry[], outside: Record<string, RecipePlanningHistory>): Recipe[] {
  const history = new Map(Object.entries(outside));
  for (const entry of plan) {
    if (entry.kind !== 'recipe' && entry.kind !== 'frozen') continue;
    const previous = history.get(entry.recipeId);
    history.set(entry.recipeId, {
      timesPlanned: (previous?.timesPlanned ?? 0) + 1,
      lastPlanned: previous?.lastPlanned && previous.lastPlanned > entry.day ? previous.lastPlanned : entry.day
    });
  }
  return recipes.map((recipe) => ({ ...recipe, ...(history.get(recipe.id) ?? { timesPlanned: 0, lastPlanned: null }) }));
}
