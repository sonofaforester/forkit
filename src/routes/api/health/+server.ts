import { env } from 'cloudflare:workers';
import { transaction } from '$lib/server/database';
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals }) => {
  try {
    await transaction((db) => db.query('select 1 from fork_it.workspaces limit 1'));
    return json({ database: 'ready', auth: !!locals.supabase }, { status: locals.supabase ? 200 : 503 });
  } catch (cause) {
    const code = cause instanceof Error && 'code' in cause ? cause.code : undefined;
    const message = cause instanceof Error ? cause.message : '';
    const failure = typeof code === 'string' && /^[A-Z0-9_]{4,32}$/.test(code) ? code
      : !env.HYPERDRIVE && !env.DATABASE_URL ? 'binding-unavailable'
      : /timeout|timed out/i.test(message) ? 'connection-timeout'
      : /socket|connection terminated/i.test(message) ? 'connection-closed'
      : 'database-error';
    console.warn('Database readiness check failed', { failure });
    return json({ database: 'unavailable', auth: !!locals.supabase, failure }, { status: 503 });
  }
};
