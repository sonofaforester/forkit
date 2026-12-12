import { transaction } from '$lib/server/database';
import { loadCopyWeekPreview } from '$lib/server/plan-tools';
import { findWorkspace, groceryList } from '$lib/server/workspace';
import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';

const query = z.object({ workspace: z.uuid(), source: z.iso.date(), target: z.iso.date() });

export const GET: RequestHandler = async ({ locals, url }) => {
  const user = await locals.getVerifiedUser();
  if (!user) error(401, 'Sign in to preview a week.');
  const input = query.safeParse(Object.fromEntries(url.searchParams));
  if (!input.success || input.data.source === input.data.target) return json({ message: 'Choose a different destination date.' }, { status: 400 });
  return json(await transaction(async (db) => {
    const workspace = await findWorkspace(db, user.id, undefined, input.data.workspace);
    await groceryList(db, workspace.id);
    return loadCopyWeekPreview(db, workspace.id, input.data.source, input.data.target);
  }));
};
