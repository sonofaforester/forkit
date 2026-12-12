export const categoryFields = ['course', 'cuisine', 'mainIngredient'] as const;
export type CategoryField = typeof categoryFields[number];
export type RecipeCategories = Partial<Record<CategoryField, string>>;
export type CategoryOptions = Record<CategoryField, string[]>;
export const categoryLabels = { course: 'Course', cuisine: 'Cuisine', mainIngredient: 'Main ingredient' };
export const categoryLengthLimit = 100;

export function normalizeCategory(value?: string): string {
  return value?.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ') ?? '';
}

export function recipeCategories(values: RecipeCategories): RecipeCategories | undefined {
  const fields = categoryFields.flatMap((field) => {
    const value = values[field]?.trim();
    return value ? [[field, value]] : [];
  });
  return fields.length ? Object.fromEntries(fields) : undefined;
}

export function recipeCategoryOptions(recipes: { categories?: RecipeCategories }[]): CategoryOptions {
  const options = (field: CategoryField) => {
    const values = new Map<string, string>();
    for (const recipe of recipes) {
      const value = recipe.categories?.[field];
      const normalized = normalizeCategory(value);
      if (value && normalized && !values.has(normalized)) values.set(normalized, value);
    }
    return Array.from(values.values()).sort((left, right) => left.localeCompare(right));
  };
  return { course: options('course'), cuisine: options('cuisine'), mainIngredient: options('mainIngredient') };
}
