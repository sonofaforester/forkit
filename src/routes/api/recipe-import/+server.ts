import { fetchRecipe } from '$lib/server/recipe-import';
import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals, request, url }) => {
  if (request.headers.get('origin') !== url.origin) error(403, 'This request must come from Fork It.');
  if (!await locals.getVerifiedUser()) error(401, 'Sign in to import recipes.');
  const input = z.object({ url: z.url().max(2_000) }).safeParse(await request.json().catch(() => null));
  if (!input.success) error(400, 'Enter a recipe link.');
  try { return json(await fetchRecipe(input.data.url)); }
  catch (issue) { error(422, issue instanceof Error ? issue.message : 'The recipe could not be imported.'); }
};
