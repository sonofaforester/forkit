import { withRecipePlanningHistory } from '$lib/domain/recipe-planning-history';
import { addDays, defaultWeekStartsOn, localDay } from '$lib/domain/dates';
import { maxPrepDays, prepReminderKey } from '$lib/domain/prep-reminders';
import type { PlannerDisplay } from '$lib/domain/planner-display';
import { error } from '@sveltejs/kit';
import { currentGroceryStates } from '$lib/domain/grocery-volume-state';
import type { GroceryItemOverrides } from '$lib/domain/grocery-item-overrides';
import type { GroceryState } from '$lib/domain/groceries';
import { slots, type FreezerBatch, type GroceryPlacement, type GroceryView, type Kitchen, type KitchenMember, type ManualItem, type Menu, type PlanEntry, type Preference, type Recipe, type RecipePlanningHistory, type SavedSearch, type Staple, type Store, type WorkspaceView } from '$lib/domain/model';
import type { FoodLogEntry, Nutrients } from '$lib/domain/nutrition';
import type { Connection } from './database';

export type Workspace = { id: string; timeZone: string };
export type ListRecord = { id: string; start: string; end: string; revision: number; rangeRevision: number; defaultStoreId: string; itemOverrides: GroceryItemOverrides };

export async function findWorkspace(db: Connection, user: string, zone?: string, wanted?: string): Promise<Workspace> {
  let { rows: [workspace] } = await db.query<Workspace>(`select w.id, w.time_zone as "timeZone"
    from fork_it.workspaces w join fork_it.workspace_members m on m.workspace_id = w.id
    where m.user_id = $1 and ($2::uuid is null or w.id=$2) order by (m.role = 'owner') desc, w.created_at limit 1`, [user, wanted ?? null]);
  if (workspace) return workspace;
  if (wanted) error(403, 'You no longer have access to this kitchen.');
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
  const { rows: [list] } = await db.query<ListRecord>(`select id, start_day::text as "start", end_day::text as "end", revision, range_revision as "rangeRevision",
    coalesce(default_store_id::text,'') as "defaultStoreId",item_overrides as "itemOverrides"
    from fork_it.grocery_lists where workspace_id = $1 ${lock ? 'for update' : 'for share'}`, [workspaceId]);
  return list;
}

async function queryPlan(db: Connection, parameters: (string | null)[], predicate: string, order: string): Promise<PlanEntry[]> {
  const result = await db.query<PlanEntry>(`select p.id, p.local_day::text as day, p.slot, p.kind, p.title, p.version, p.completed,
      p.recipe_id as "recipeId", p.revision_id as "revisionId", p.servings, p.ingredient, v.content as recipe, thaw.entry_id as "thawFor"
    from fork_it.plan_entries p
    left join fork_it.recipe_revisions v on (v.workspace_id, v.recipe_id, v.id) = (p.workspace_id, p.recipe_id, p.revision_id)
    left join fork_it.freezer_reservations thaw on (thaw.workspace_id, thaw.thaw_note_id) = (p.workspace_id, p.id)
    where p.workspace_id = $1 and (${predicate}) order by ${order}`, parameters);
  return result.rows;
}

const plannerOrder = "p.local_day, array_position(array['Breakfast','Lunch','Dinner','Snack'], p.slot), p.display_order";

export function loadPlan(db: Connection, workspaceId: string, start: string, end: string) {
  return queryPlan(db, [workspaceId, start, end], 'p.local_day between $2 and $3', plannerOrder);
}

export async function loadHiddenPrepReminders(db: Connection, workspaceId: string, mealIds: string[]) {
  if (!mealIds.length) return [];
  const { rows } = await db.query<{ meal_id: string; reminder_id: string }>(
    'select meal_id,reminder_id from fork_it.hidden_prep_reminders where workspace_id=$1 and meal_id=any($2::uuid[])', [workspaceId, mealIds]);
  return rows.map(({ meal_id, reminder_id }) => prepReminderKey(meal_id, reminder_id));
}

export function searchPlan(db: Connection, workspaceId: string, title: string) {
  return queryPlan(db, [workspaceId, title], 'position(lower($2) in lower(p.title)) > 0', 'p.local_day desc, p.display_order limit 100');
}

export async function loadPreferences(db: Connection, workspaceId: string): Promise<Preference[]> {
  const { rows } = await db.query<Preference>(`select ingredient_id as "ingredientId", store_id as "storeId", aisle
    from fork_it.grocery_preferences where workspace_id = $1`, [workspaceId]);
  return rows;
}

export async function loadPlacements(db: Connection, workspaceId: string, start: string, end: string) {
  const { rows } = await db.query<GroceryPlacement>(`select p.plan_entry_id::text || '/' || p.ingredient_line_id::text as "sourceId",
      coalesce(p.store_id::text,'') as "storeId",p.aisle
    from fork_it.grocery_placements p join fork_it.plan_entries e on (e.workspace_id,e.id)=(p.workspace_id,p.plan_entry_id)
    where p.workspace_id=$1 and e.local_day between $2 and $3`, [workspaceId, start, end]);
  return rows;
}

export async function loadFoodLog(db: Connection, workspaceId: string, user: string, start: string, end: string) {
  const { rows } = await db.query<FoodLogEntry>(`select id,local_day::text as day,meal_slot as slot,label,nutrients from fork_it.food_log
    where workspace_id=$1 and user_id=$2 and local_day between $3 and $4 order by local_day,meal_slot,id`, [workspaceId, user, start, end]);
  return rows;
}

export async function loadAccountPreferences(db: Connection, user: string) {
  const { rows: [preferences] } = await db.query<{ metric_units: boolean; week_starts_on: number; planner_display: PlannerDisplay }>(
    'select metric_units, week_starts_on, planner_display from fork_it.account_preferences where user_id=$1', [user]);
  return { metricUnits: preferences?.metric_units ?? false, weekStartsOn: preferences?.week_starts_on ?? defaultWeekStartsOn,
    plannerDisplay: preferences?.planner_display ?? {} };
}

async function loadGroceryDetails(db: Connection, workspaceId: string, list: ListRecord): Promise<Omit<GroceryView, 'plan'>> {
  const { rows: stateRows } = await db.query<{ row_key: string; state: GroceryState }>(`select row_key, state from fork_it.grocery_generated_state
    where workspace_id = $1 and range_revision = $2`, [workspaceId, list.rangeRevision]);
  const { rows: manual } = await db.query<{ item: ManualItem }>(`select item from fork_it.grocery_manual_items
    where workspace_id = $1 and removed_at is null order by created_at, id`, [workspaceId]);
  const { rows: stores } = await db.query<Store>(`select id, name, aisles from fork_it.stores where workspace_id = $1 order by name`, [workspaceId]);
  const preferences = await loadPreferences(db, workspaceId);
  const placements = await loadPlacements(db, workspaceId, list.start, list.end);
  return { stores, preferences, placements,
    groceries: { ...list, generatedState: currentGroceryStates(Object.fromEntries(stateRows.map((row) => [row.row_key, row.state]))), manual: manual.map((row) => row.item) } };
}

export async function loadGroceryView(db: Connection, workspaceId: string): Promise<GroceryView> {
  const list = await groceryList(db, workspaceId);
  const plan = await loadPlan(db, workspaceId, list.start, list.end);
  return { plan, ...await loadGroceryDetails(db, workspaceId, list) };
}

export async function loadWorkspace(db: Connection, workspace: Workspace, user: string, day?: string): Promise<WorkspaceView> {
  const list = await groceryList(db, workspace.id);
  const focus = day ?? localDay(new Date(), workspace.timeZone);
  // Include the surrounding months and every active grocery date, even when they are outside the planner viewport.
  const start = addDays(focus, -42);
  const end = addDays(focus, 42);
  const plan = await queryPlan(db, [workspace.id, start, end, list.start, list.end, addDays(end, maxPrepDays)],
    `p.local_day between $2 and $3 or p.local_day between $4 and $5 or
      (p.local_day > $3 and p.local_day <= $6 and p.kind='recipe' and v.content ? 'prepReminders')`,
    plannerOrder);
  const reminderMealIds = plan.filter((entry) => entry.kind === 'recipe' && entry.recipe.prepReminders?.length).map(({ id }) => id);
  const hiddenPrepReminders = await loadHiddenPrepReminders(db, workspace.id, reminderMealIds);
  const { rows: recipeRows } = await db.query<{ content: Omit<Recipe, 'id' | 'revisionId' | 'queued' | 'personalNotes' | 'labels'>; id: string; revisionId: string; labels: string[]; queued: boolean; personalNotes: string; rating: number | null; onlyMe: boolean }>(`select r.id, r.current_revision_id as "revisionId", r.labels, v.content,
      coalesce(u.queued, false) as queued, coalesce(u.notes, '') as "personalNotes",u.rating,r.private_to is not null as "onlyMe"
    from fork_it.recipes r join fork_it.recipe_revisions v on (v.workspace_id, v.recipe_id, v.id) = (r.workspace_id, r.id, r.current_revision_id)
    left join fork_it.recipe_user_details u on (u.workspace_id, u.recipe_id, u.user_id) = (r.workspace_id, r.id, $2::uuid)
    where r.workspace_id = $1 and r.archived_at is null and (r.private_to is null or r.private_to=$2) order by lower(v.content->>'title'), r.id`, [workspace.id, user]);
  const { rows: outsideHistory } = await db.query<RecipePlanningHistory & { recipeId: string }>(`select p.recipe_id as "recipeId",
    count(*)::int as "timesPlanned", max(p.local_day)::text as "lastPlanned"
    from fork_it.plan_entries p join fork_it.recipes r on (r.workspace_id,r.id)=(p.workspace_id,p.recipe_id)
    where p.workspace_id=$1 and p.kind in ('recipe','frozen') and p.id<>all($3::uuid[])
      and r.archived_at is null and (r.private_to is null or r.private_to=$2)
    group by p.recipe_id`, [workspace.id, user, plan.filter((entry) => entry.kind === 'recipe' || entry.kind === 'frozen').map(({ id }) => id)]);
  const planningHistoryOutsideSnapshot = Object.fromEntries(outsideHistory.map(({ recipeId, ...history }) => [recipeId, history]));
  const recipes = withRecipePlanningHistory(recipeRows.map(({ content, ...metadata }) => ({ ...content, ...metadata })), plan, planningHistoryOutsideSnapshot);
  const groceryDetails = await loadGroceryDetails(db, workspace.id, list);
  const { rows: [lastRemoval] } = await db.query<{ item: ManualItem }>(`select item from fork_it.grocery_manual_items
    where workspace_id=$1 and removed_at is not null and not (item ? 'mergedInto') order by removed_at desc, id desc limit 1`, [workspace.id]);
  groceryDetails.groceries.lastRemovedManual = lastRemoval?.item;
  const { rows: staples } = await db.query<Staple>(`select id, name, coalesce(store_id::text, '') as "storeId", aisle from fork_it.staples where workspace_id = $1 order by name`, [workspace.id]);
  const { rows: menus } = await db.query<Menu>(`select m.id,m.name,m.day_count as days,count(e.id)::int as entries
    from fork_it.menus m left join fork_it.menu_entries e on (e.workspace_id,e.menu_id)=(m.workspace_id,m.id)
    where m.workspace_id=$1 group by m.id,m.name,m.day_count order by m.name`, [workspace.id]);
  const { rows: freezer } = await db.query<FreezerBatch>(`select b.id, b.recipe_id as "recipeId", b.revision_id as "revisionId", v.content->>'title' as name,
      b.frozen_day::text as "frozenDay", b.portions as total, (b.portions - coalesce(sum(r.portions),0))::int as available
    from fork_it.freezer_batches b join fork_it.recipe_revisions v on (v.workspace_id,v.recipe_id,v.id)=(b.workspace_id,b.recipe_id,b.revision_id)
    left join fork_it.freezer_reservations r on (r.workspace_id,r.batch_id)=(b.workspace_id,b.id)
    where b.workspace_id=$1 group by b.id,b.recipe_id,b.revision_id,v.content,b.frozen_day,b.portions order by b.frozen_day,b.id`, [workspace.id]);
  const foodLog = await loadFoodLog(db, workspace.id, user, start, end);
  const { rows: [goal] } = await db.query<{ nutrients: Nutrients }>('select nutrients from fork_it.nutrition_goals where workspace_id=$1 and user_id=$2', [workspace.id, user]);
  const { rows: kitchens } = await db.query<Kitchen>(`select w.id,w.name,m.role from fork_it.workspaces w join fork_it.workspace_members m on m.workspace_id=w.id
    where m.user_id=$1 order by (m.role='owner') desc,w.name`, [user]);
  const { rows: members } = await db.query<KitchenMember>(`select user_id as id,label,role from fork_it.workspace_members where workspace_id=$1 order by (role='owner') desc,label,user_id`, [workspace.id]);
  const { rows: savedSearches } = await db.query<SavedSearch>('select id,name,filters from fork_it.recipe_searches where workspace_id=$1 and user_id=$2 order by name', [workspace.id, user]);
  const { rows: customSlots } = await db.query<{ name: string }>('select name from fork_it.custom_meal_slots where workspace_id=$1 order by created_at,name', [workspace.id]);
  const { rows: slotColors } = await db.query<{ slot: string; color: string }>('select slot,color from fork_it.meal_slot_colors where workspace_id=$1 and user_id=$2', [workspace.id, user]);
  const accountPreferences = await loadAccountPreferences(db, user);
  return { accountId: user, workspaceId: workspace.id, timeZone: workspace.timeZone, ...accountPreferences,
    recipes, planningHistoryOutsideSnapshot, plan, ...groceryDetails, staples, menus, freezer, foodLog, nutritionGoals: goal?.nutrients ?? null, kitchens, members, savedSearches, mealSlots: [...slots, ...customSlots.map((slot) => slot.name)],
    mealSlotColors: Object.fromEntries(slotColors.map(({ slot, color }) => [slot, color])), hiddenPrepReminders };
}
