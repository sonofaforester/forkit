import { planEntryScope } from '$lib/domain/commands';
import { transaction } from '$lib/server/database';
import { copyPlanDates, loadCopyWeekPreview } from '$lib/server/plan-tools';
import { findWorkspace, groceryList } from '$lib/server/workspace';
import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';

const query = planEntryScope.extend({ workspace: z.uuid(), source: z.iso.date(), through: z.iso.date().optional(), target: z.iso.date() });

export const GET: RequestHandler = async ({ locals, url }) => {
  const user = await locals.getVerifiedUser();
  if (!user) error(401, 'Sign in to preview a plan copy.');
  const input = query.safeParse({
    ...Object.fromEntries(url.searchParams),
    slotNames: url.searchParams.getAll('slot'),
    entryKinds: url.searchParams.getAll('kind')
  });
  const dates = input.success && copyPlanDates(input.data.source, input.data.target, input.data.through);
  if (!input.success || !dates) return json({ message: 'Choose a valid source range and a different destination start date.' }, { status: 400 });
  return json(await transaction(async (db) => {
    const workspace = await findWorkspace(db, user.id, undefined, input.data.workspace);
    await groceryList(db, workspace.id);
    return loadCopyWeekPreview(db, workspace.id, dates, input.data);
  }));
};
