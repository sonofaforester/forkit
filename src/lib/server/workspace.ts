import { addDays, localDay } from '$lib/domain/dates';
import type { GroceryState } from '$lib/domain/groceries';
import type { FreezerBatch, ManualItem, Menu, PlanEntry, Preference, Recipe, Staple, Store, WorkspaceView } from '$lib/domain/model';
import type { Connection } from './database';

export type Workspace = { id: string; timeZone: string };
export type ListRecord = { id: string; start: string; end: string; revision: number; rangeRevision: number };

export async function findWorkspace(db: Connection, user: string, zone?: string): Promise<Workspace> {
  let { rows: [workspace] } = await db.query<Workspace>(`select w.id, w.time_zone as "timeZone"
    from fork_it.workspaces w join fork_it.workspace_members m on m.workspace_id = w.id
    where m.user_id = $1 order by (m.role = 'owner') desc, w.created_at limit 1`, [user]);
  if (workspace) return workspace;
  let timeZone = 'UTC';
  if (zone && zone.length <= 100) {
    try {
      new Intl.DateTimeFormat('en', { timeZone: zone }).format(0);
      timeZone = zone;
    } catch { /* Use UTC until the user has a valid household time zone. */ }
  }
  ({ rows: [workspace] } = await db.query<Workspace>(`insert into fork_it.workspaces(owner_id, time_zone) values ($1, $2)
    on conflict (owner_id) do update set owner_id = excluded.owner_id returning id, time_zone as "timeZone"`, [user, timeZone]));
  await db.query(`insert into fork_it.workspace_members(workspace_id, user_id, role) values ($1, $2, 'owner') on conflict do nothing`, [workspace.id, user]);
  const today = localDay(new Date(), workspace.timeZone);
  await db.query(`insert into fork_it.grocery_lists(workspace_id, start_day, end_day) values ($1, $2, $3) on conflict do nothing`, [workspace.id, today, addDays(today, 6)]);
  return workspace;
}

export async function groceryList(db: Connection, workspaceId: string, lock = false): Promise<ListRecord> {
  const { rows: [list] } = await db.query<ListRecord>(`select id, start_day::text as "start", end_day::text as "end", revision, range_revision as "rangeRevision"
    from fork_it.grocery_lists where workspace_id = $1 ${lock ? 'for update' : 'for share'}`, [workspaceId]);
  return list;
}

export async function loadPlan(db: Connection, workspaceId: string, start: string, end: string): Promise<PlanEntry[]> {
  const result = await db.query<PlanEntry>(`select p.id, p.local_day::text as day, p.slot, p.kind, p.title, p.version, p.completed,
      p.recipe_id as "recipeId", p.revision_id as "revisionId", p.servings, p.ingredient, v.content as recipe
    from fork_it.plan_entries p
    left join fork_it.recipe_revisions v on (v.workspace_id, v.recipe_id, v.id) = (p.workspace_id, p.recipe_id, p.revision_id)
    where p.workspace_id = $1 and p.local_day between $2 and $3
    order by p.local_day, array_position(array['Breakfast','Lunch','Dinner','Snack'], p.slot), p.id`, [workspaceId, start, end]);
  return result.rows;
}

export async function loadPreferences(db: Connection, workspaceId: string): Promise<Preference[]> {
  const { rows } = await db.query<Preference>(`select ingredient_id as "ingredientId", store_id as "storeId", aisle
    from fork_it.grocery_preferences where workspace_id = $1`, [workspaceId]);
  return rows;
}

export async function loadWorkspace(db: Connection, workspace: Workspace, user: string, day?: string): Promise<WorkspaceView> {
  const list = await groceryList(db, workspace.id);
  const focus = day ?? localDay(new Date(), workspace.timeZone);
  // Include the surrounding months and every active grocery date, even when they are outside the planner viewport.
  const start = [addDays(focus, -42), list.start].sort()[0];
  const end = [addDays(focus, 42), list.end].sort()[1];
  const plan = await loadPlan(db, workspace.id, start, end);
  const { rows: recipeRows } = await db.query<{ content: Omit<Recipe, 'id' | 'revisionId' | 'queued' | 'personalNotes' | 'labels'>; id: string; revisionId: string; labels: string[]; queued: boolean; personalNotes: string }>(`select r.id, r.current_revision_id as "revisionId", r.labels, v.content,
      coalesce(u.queued, false) as queued, coalesce(u.notes, '') as "personalNotes"
    from fork_it.recipes r join fork_it.recipe_revisions v on (v.workspace_id, v.recipe_id, v.id) = (r.workspace_id, r.id, r.current_revision_id)
    left join fork_it.recipe_user_details u on (u.workspace_id, u.recipe_id, u.user_id) = (r.workspace_id, r.id, $2::uuid)
    where r.workspace_id = $1 and r.archived_at is null order by lower(v.content->>'title'), r.id`, [workspace.id, user]);
  const { rows: stateRows } = await db.query<{ row_key: string; state: GroceryState }>(`select row_key, state from fork_it.grocery_generated_state
    where workspace_id = $1 and range_revision = $2`, [workspace.id, list.rangeRevision]);
  const { rows: manual } = await db.query<{ item: ManualItem }>(`select item from fork_it.grocery_manual_items
    where workspace_id = $1 and removed_at is null order by created_at, id`, [workspace.id]);
  const { rows: stores } = await db.query<Store>(`select id, name, aisles from fork_it.stores where workspace_id = $1 order by name`, [workspace.id]);
  const { rows: staples } = await db.query<Staple>(`select id, name, coalesce(store_id::text, '') as "storeId", aisle from fork_it.staples where workspace_id = $1 order by name`, [workspace.id]);
  const { rows: menus } = await db.query<Menu>(`select m.id,m.name,count(e.id)::int as entries
    from fork_it.menus m left join fork_it.menu_entries e on (e.workspace_id,e.menu_id)=(m.workspace_id,m.id)
    where m.workspace_id=$1 group by m.id,m.name order by m.name`, [workspace.id]);
  const { rows: freezer } = await db.query<FreezerBatch>(`select b.id, b.recipe_id as "recipeId", b.revision_id as "revisionId", v.content->>'title' as name,
      b.frozen_day::text as "frozenDay", b.portions as total, (b.portions - coalesce(sum(r.portions),0))::int as available
    from fork_it.freezer_batches b join fork_it.recipe_revisions v on (v.workspace_id,v.recipe_id,v.id)=(b.workspace_id,b.recipe_id,b.revision_id)
    left join fork_it.freezer_reservations r on (r.workspace_id,r.batch_id)=(b.workspace_id,b.id)
    where b.workspace_id=$1 group by b.id,b.recipe_id,b.revision_id,v.content,b.frozen_day,b.portions order by b.frozen_day,b.id`, [workspace.id]);
  const preferences = await loadPreferences(db, workspace.id);
  return { accountId: user, workspaceId: workspace.id, timeZone: workspace.timeZone,
    recipes: recipeRows.map(({ content, ...metadata }) => ({ ...content, ...metadata })), plan, stores, staples, preferences, menus, freezer,
    groceries: { ...list, generatedState: Object.fromEntries(stateRows.map((row) => [row.row_key, row.state])), manual: manual.map((row) => row.item) } };
}
