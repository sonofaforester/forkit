import { bulkRemovalRange } from '$lib/domain/commands';
import { dateRangeLength } from '$lib/domain/dates';
import { transaction } from '$lib/server/database';
import { loadBulkRemovalPreview } from '$lib/server/plan-tools';
import { findWorkspace } from '$lib/server/workspace';
import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';

const query = bulkRemovalRange.extend({ workspace: z.uuid() });

export const GET: RequestHandler = async ({ locals, url }) => {
  const user = await locals.getVerifiedUser();
  if (!user) error(401, 'Sign in to preview the removal.');
  const input = query.safeParse(Object.fromEntries(url.searchParams));
  if (!input.success || !dateRangeLength(input.data.start, input.data.end)) {
    return json({ message: 'Choose a valid range of dates.' }, { status: 400 });
  }
  return json(await transaction(async (db) => {
    const workspace = await findWorkspace(db, user.id, undefined, input.data.workspace);
    return loadBulkRemovalPreview(db, workspace.id, input.data);
  }));
};
