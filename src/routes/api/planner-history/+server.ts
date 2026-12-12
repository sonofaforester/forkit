import { transaction } from '$lib/server/database';
import { findWorkspace, searchPlan } from '$lib/server/workspace';
import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, platform, url }) => {
  const user = await locals.getVerifiedUser();
  if (!user) error(401, 'Sign in to search the full planning history.');
  const workspace = z.uuid().safeParse(url.searchParams.get('workspace'));
  const query = z.string().trim().min(1).max(250).safeParse(url.searchParams.get('q'));
  if (!workspace.success || !query.success) error(400, 'Enter a planner search.');
  return json(await transaction(platform, async (db) => {
    const owned = await findWorkspace(db, user.id, undefined, workspace.data);
    return searchPlan(db, owned.id, query.data);
  }));
};
