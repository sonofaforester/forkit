import { plannedNutrition } from '$lib/domain/nutrition';
import { transaction } from '$lib/server/database';
import { findWorkspace, loadFoodLog, loadPlan } from '$lib/server/workspace';
import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, url }) => {
  const user = await locals.getVerifiedUser();
  if (!user) error(401, 'Sign in to open your food log.');
  const workspace = z.uuid().safeParse(url.searchParams.get('workspace'));
  const selected = z.iso.date().safeParse(url.searchParams.get('day'));
  if (!workspace.success || !selected.success) error(400, 'Choose a valid food log date.');
  const day = selected.data;
  return json(await transaction(async (db) => {
    const kitchen = await findWorkspace(db, user.id, undefined, workspace.data);
    const rows = await loadFoodLog(db, kitchen.id, user.id, day, day);
    const plan = await loadPlan(db, kitchen.id, day, day);
    return { rows, planned: plannedNutrition(plan, day) };
  }));
};
