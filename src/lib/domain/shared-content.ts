import type { Ingredient } from './ingredients.ts';
import type { RecipeContent } from './model.ts';
import type { Quantity } from './quantities.ts';

export type SharedMenuEntry = {
  day_offset: number;
  slot: string;
  kind: 'recipe' | 'ingredient' | 'note' | 'leftover';
  title: string;
  servings: Quantity | null;
  ingredient: Ingredient | null;
  revision_id: string | null;
  recipe: RecipeContent | null;
};

export type SharedContent = { title: string } & (
  | { kind: 'recipe'; content: RecipeContent }
  | { kind: 'menu'; content: SharedMenuEntry[]; days?: number }
);
