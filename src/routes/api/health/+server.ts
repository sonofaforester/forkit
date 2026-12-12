import { transaction } from '$lib/server/database';
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ platform, locals }) => {
  try {
    await transaction(platform, (db) => db.query('select 1 from fork_it.workspaces limit 1'));
    return json({ database: 'ready', auth: !!locals.supabase }, { status: locals.supabase ? 200 : 503 });
  } catch {
    return json({ database: 'unavailable', auth: !!locals.supabase }, { status: 503 });
  }
};
