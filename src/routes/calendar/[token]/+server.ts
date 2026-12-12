import { calendarFeed } from '$lib/domain/calendar-feed';
import { addDays, localDay } from '$lib/domain/dates';
import { maxPrepDays, scheduledPrepReminders } from '$lib/domain/prep-reminders';
import type { PlanEntry, PrepReminder } from '$lib/domain/model';
import { transaction } from '$lib/server/database';
import { tokenHash } from '$lib/server/sharing';
import { loadHiddenPrepReminders } from '$lib/server/workspace';
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params }) => {
  if (!/^[0-9a-f]{64}$/.test(params.token)) error(404, 'Feed unavailable.');
  const hash = await tokenHash(params.token);
  const now = new Date();
  const entries = await transaction(async (db) => {
    const { rows: [feed] } = await db.query<{ workspace_id: string; time_zone: string }>(`select f.workspace_id,w.time_zone from fork_it.calendar_feeds f
      join fork_it.workspaces w on w.id=f.workspace_id where f.token_hash=$1`, [hash]);
    if (!feed) error(404, 'Feed unavailable.');
    const today = localDay(now, feed.time_zone);
    const start = addDays(today, -30);
    const end = addDays(today, 90);
    const { rows: plan } = await db.query<Pick<PlanEntry, 'id' | 'title' | 'day' | 'slot' | 'version' | 'kind'> & { prepReminders: PrepReminder[] | null }>(`
      select p.id,p.title,p.local_day::text as day,p.slot,p.version,p.kind,v.content->'prepReminders' as "prepReminders"
      from fork_it.plan_entries p left join fork_it.recipe_revisions v on (v.workspace_id,v.recipe_id,v.id)=(p.workspace_id,p.recipe_id,p.revision_id) and p.kind='recipe'
      where p.workspace_id=$1 and (p.local_day between $2 and $3 or (p.local_day > $3 and p.local_day <= $4 and v.content ? 'prepReminders'))`,
    [feed.workspace_id, start, end, addDays(end, maxPrepDays)]);
    const prepMeals = plan.flatMap(({ prepReminders, ...meal }) => prepReminders?.length ? [{ ...meal, recipe: { prepReminders } }] : []);
    const hidden = await loadHiddenPrepReminders(db, feed.workspace_id, prepMeals.map(({ id }) => id));
    const reminders = scheduledPrepReminders(prepMeals, hidden).map(({ key, day, reminder, mealTitle }) =>
      ({ id: key, day, slot: 'Prep', title: `${reminder.text} (${mealTitle})` }));
    return [...plan, ...reminders].filter(({ day }) => day >= start && day <= end)
      .sort((a, b) => a.day.localeCompare(b.day) || a.id.localeCompare(b.id));
  });
  return new Response(calendarFeed(entries, now), { headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' } });
};
