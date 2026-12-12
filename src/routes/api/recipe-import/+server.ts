import { fetchRecipe, parseRecipeJson, parseRecipePage } from '$lib/server/recipe-import';
import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals, request, url }) => {
  if (request.headers.get('origin') !== url.origin) error(403, 'This request must come from Fork It.');
  if (!await locals.getVerifiedUser()) error(401, 'Sign in to import recipes.');
  const input = z.union([z.object({ url: z.url().max(2_000) }), z.object({ file: z.string().max(1_750_000), format: z.enum(['json', 'html']) })]).safeParse(await request.json().catch(() => null));
  if (!input.success) error(400, 'Enter a recipe link.');
  try {
    if ('url' in input.data) return json(await fetchRecipe(input.data.url));
    const recipe = input.data.format === 'json' ? parseRecipeJson(input.data.file) : parseRecipePage(input.data.file, '');
    if (recipe) return json(recipe);
    throw new Error('The file has no schema.org recipe. Try importing its text instead.');
  }
  catch (issue) { error(422, issue instanceof Error ? issue.message : 'The recipe could not be imported.'); }
};
