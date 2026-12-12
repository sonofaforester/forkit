import { fetchRecipes, parseRecipeJson, parseRecipePage } from '$lib/server/recipe-import';
import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals, request, url }) => {
  if (request.headers.get('origin') !== url.origin) error(403, 'This request must come from Fork It.');
  if (!await locals.getVerifiedUser()) error(401, 'Sign in to import recipes.');
  const options = { candidates: z.boolean().optional() };
  const input = z.union([
    z.object({ ...options, url: z.url().max(2_000) }),
    z.object({ ...options, file: z.string().max(1_750_000), format: z.enum(['json', 'html']), sourceUrl: z.url({ protocol: /^https?$/ }).max(2_000).optional() })
  ]).safeParse(await request.json().catch(() => null));
  if (!input.success) error(400, 'Enter a recipe link.');
  try {
    const recipes = 'url' in input.data ? await fetchRecipes(input.data.url)
      : input.data.format === 'json' ? parseRecipeJson(input.data.file, input.data.sourceUrl)
      : parseRecipePage(input.data.file, input.data.sourceUrl ?? '');
    if (recipes.length) return json(input.data.candidates ? { recipes } : recipes[0]);
    throw new Error('The file has no schema.org recipe. Try importing its text instead.');
  }
  catch (issue) {
    const message = issue instanceof Error && issue.name === 'TimeoutError' ? 'The recipe page took too long to respond.'
      : issue instanceof Error && issue.name === 'Error' ? issue.message : 'The recipe page could not be opened.';
    return json({ message }, { status: 422 });
  }
};
