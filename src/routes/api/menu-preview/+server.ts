import { transaction } from '$lib/server/database';
import { loadMenuPreview } from '$lib/server/plan-tools';
import { findWorkspace, groceryList } from '$lib/server/workspace';
import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';

const query = z.object({ workspace: z.uuid(), menu: z.uuid(), start: z.iso.date() });

export const GET: RequestHandler = async ({ locals, url }) => {
  const user = await locals.getVerifiedUser();
  if (!user) error(401, 'Sign in to preview your menu.');
  const input = query.safeParse(Object.fromEntries(url.searchParams));
  if (!input.success) return json({ message: 'Choose a menu and a valid destination date.' }, { status: 400 });
  const preview = await transaction(async (db) => {
    const workspace = await findWorkspace(db, user.id, undefined, input.data.workspace);
    await groceryList(db, workspace.id);
    return loadMenuPreview(db, workspace.id, input.data.menu, input.data.start);
  });
  return preview ? json(preview) : json({ message: 'This menu or destination is unavailable.' }, { status: 404 });
};
