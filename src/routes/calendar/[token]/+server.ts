import { calendarFeed } from '$lib/domain/calendar-feed';
import { addDays, localDay } from '$lib/domain/dates';
import { transaction } from '$lib/server/database';
import { tokenHash } from '$lib/server/sharing';
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ platform, params }) => {
  if (!/^[0-9a-f]{64}$/.test(params.token)) error(404, 'Feed unavailable.');
  const hash = await tokenHash(params.token);
  const now = new Date();
  const entries = await transaction(platform, async (db) => {
    const { rows: [feed] } = await db.query<{ workspace_id: string; time_zone: string }>(`select f.workspace_id,w.time_zone from fork_it.calendar_feeds f
      join fork_it.workspaces w on w.id=f.workspace_id where f.token_hash=$1`, [hash]);
    if (!feed) error(404, 'Feed unavailable.');
    const today = localDay(now, feed.time_zone);
    const { rows } = await db.query<{ id: string; day: string; slot: string; title: string }>(`select id,local_day::text as day,slot,title from fork_it.plan_entries
      where workspace_id=$1 and local_day between $2 and $3 order by local_day,id`, [feed.workspace_id, addDays(today, -30), addDays(today, 90)]);
    return rows;
  });
  return new Response(calendarFeed(entries, now), { headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' } });
};
