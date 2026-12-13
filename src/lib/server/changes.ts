import type { Change, Command, CommandResult } from '$lib/domain/commands';
import { addDays } from '$lib/domain/dates';
import { applyGroceryIntent, groceryMeasurement, normalizeIngredient, reassignGroceryStates, unchecked, type GroceryRow, type GroceryState } from '$lib/domain/groceries';
import { mergeManualItems, selectedManualItems } from '$lib/domain/manual-grocery-merge';
import { compatibleGroceryKeys, currentGroceryDemand, currentGroceryIntent, currentGroceryKey, currentGroceryStates } from '$lib/domain/grocery-volume-state';
import { projectGroceryItems, reviseGroceryItem } from '$lib/domain/grocery-item-overrides';
import { parseIngredient } from '$lib/domain/ingredients';
import { editManualItem, groceryItemInput, listContributions, manualItem, sameStaple, slots, type ManualItem, type RecipeContent, type Staple, type Store } from '$lib/domain/model';
import type { Connection } from './database';
import { applyPlanTool, moveReminder } from './plan-tools';
import { groceryList, loadPlacements, loadPlan, loadPreferences, type ListRecord } from './workspace';

const applied: CommandResult = { status: 'applied' };
const review = (message: string): CommandResult => ({ status: 'review', message });
const changed = review('This item changed on another device. Reload it and try again.');

async function currentRecipe(db: Connection, ws: string, id: string, privateActor?: string, revisionId?: string) {
  const { rows: [recipe] } = await db.query<{ id: string; content: RecipeContent }>(`select v.id, v.content
    from fork_it.recipes r join fork_it.recipe_revisions v on (v.workspace_id, v.recipe_id, v.id) = (r.workspace_id, r.id, coalesce($4::uuid,r.current_revision_id))
    where r.workspace_id = $1 and r.id = $2 and r.archived_at is null and (r.private_to is null or r.private_to=$3)`, [ws, id, privateActor ?? null, revisionId ?? null]);
  return recipe;
}

async function validDestination(db: Connection, ws: string, store: string, aisle: string) {
  if (!store) return !aisle;
  const { rows: [destination] } = await db.query(`select id from fork_it.stores where workspace_id = $1 and id = $2 and ($3 = '' or $3 = any(aisles))`, [ws, store, aisle]);
  return !!destination;
}

async function loadGroceryProjection(db: Connection, ws: string, list: ListRecord) {
  const entries = await loadPlan(db, ws, list.start, list.end);
  const preferences = await loadPreferences(db, ws);
  const placements = await loadPlacements(db, ws, list.start, list.end);
  return (defaultStoreId = list.defaultStoreId) => listContributions(entries, list.start, list.end, preferences, placements, defaultStoreId);
}

async function generatedRows(db: Connection, ws: string, list: ListRecord) {
  const project = await loadGroceryProjection(db, ws, list);
  return projectGroceryItems(project(), list.itemOverrides);
}

async function readGroceryStates(db: Connection, ws: string, list: ListRecord) {
  const { rows } = await db.query<{ row_key: string; state: GroceryState }>(`select row_key,state from fork_it.grocery_generated_state
    where workspace_id=$1 and range_revision=$2`, [ws, list.rangeRevision]);
  return currentGroceryStates(Object.fromEntries(rows.map(({ row_key, state }) => [row_key, state])));
}

async function storeGroceryStates(db: Connection, ws: string, list: ListRecord, reassigned: Map<string, GroceryState>) {
  if (reassigned.size) {
    const updates = [...reassigned].map(([row_key, state]) => ({ row_key, state }));
    await db.query(`insert into fork_it.grocery_generated_state(workspace_id,range_revision,row_key,state)
      select $1,$2,row_key,state from jsonb_to_recordset($3::jsonb) as updated(row_key text,state jsonb)
      on conflict (workspace_id,range_revision,row_key) do update set state=excluded.state`, [ws, list.rangeRevision, JSON.stringify(updates)]);
  }
}

async function preserveGroceryStates(db: Connection, ws: string, list: ListRecord, previous: GroceryRow[], next: GroceryRow[]) {
  const saved = await readGroceryStates(db, ws, list);
  await storeGroceryStates(db, ws, list, reassignGroceryStates(previous, next, saved));
}

async function changeDefaultStore(db: Connection, ws: string, list: ListRecord, change: Extract<Change, { type: 'store-default' }>): Promise<CommandResult> {
  if (list.defaultStoreId !== change.previousStoreId) return review('The default store changed. Review the current setting and try again.');
  if (list.defaultStoreId === change.storeId) return applied;
  if (!await validDestination(db, ws, change.storeId, '')) return review('That store is unavailable.');
  const project = await loadGroceryProjection(db, ws, list);
  await preserveGroceryStates(db, ws, list, projectGroceryItems(project(), list.itemOverrides), projectGroceryItems(project(change.storeId), list.itemOverrides));
  await db.query('update fork_it.grocery_lists set default_store_id=$2 where workspace_id=$1', [ws, change.storeId || null]);
  return applied;
}

async function removeStore(db: Connection, ws: string, list: ListRecord, change: Extract<Change, { type: 'store-remove' }>): Promise<CommandResult> {
  const { rows: [store] } = await db.query<Store>('select id,name,aisles from fork_it.stores where workspace_id=$1 and id=$2', [ws, change.id]);
  if (!store || store.name !== change.expectedName) return changed;
  const destination = list.defaultStoreId === store.id ? '' : list.defaultStoreId;
  if (destination !== change.expectedDestination) return review('The default store changed. Review the destination and try again.');

  const previous = await generatedRows(db, ws, list);
  const parameters = [ws, store.id, destination || null];
  for (const table of ['grocery_placements', 'staples']) {
    await db.query(`update fork_it.${table} set store_id=$3,aisle='' where workspace_id=$1 and store_id=$2`, parameters);
  }
  if (destination) {
    await db.query("update fork_it.grocery_preferences set store_id=$3,aisle='' where workspace_id=$1 and store_id=$2", parameters);
  }
  await db.query(`update fork_it.grocery_manual_items
    set item=item || jsonb_build_object('storeId',coalesce($3::text,''),'aisle','','version',(item->>'version')::int+1)
    where workspace_id=$1 and item->>'storeId'=$2`, parameters);
  await db.query('delete from fork_it.stores where workspace_id=$1 and id=$2', [ws, store.id]);

  const project = await loadGroceryProjection(db, ws, list);
  await preserveGroceryStates(db, ws, list, previous, projectGroceryItems(project(destination), list.itemOverrides));
  return applied;
}

async function generatedState(db: Connection, ws: string, list: ListRecord, key: string) {
  const { rows } = await db.query<{ row_key: string; state: GroceryState }>(`select row_key,state from fork_it.grocery_generated_state
    where workspace_id=$1 and range_revision=$2 and row_key=any($3::text[])`, [ws, list.rangeRevision, compatibleGroceryKeys(key)]);
  return currentGroceryStates(Object.fromEntries(rows.map(({ row_key, state }) => [row_key, state])))[key];
}

async function writeGeneratedState(db: Connection, ws: string, list: ListRecord, key: string, state: GroceryState) {
  await db.query(`insert into fork_it.grocery_generated_state(workspace_id,range_revision,row_key,state) values($1,$2,$3,$4)
    on conflict (workspace_id,range_revision,row_key) do update set state = excluded.state`, [ws, list.rangeRevision, key, state]);
}

async function placeGeneratedRows(db: Connection, ws: string, list: ListRecord, rows: GroceryRow[], destination: { storeId: string; aisle: string } | null) {
  if (!rows.length) return;
  const sourceIds = rows.flatMap((row) => row.sources.map((source) => source.id));
  if (destination) {
    await db.query(`insert into fork_it.grocery_placements(workspace_id,plan_entry_id,ingredient_line_id,store_id,aisle)
      select $1,split_part(id,'/',1)::uuid,split_part(id,'/',2)::uuid,$3,$4 from unnest($2::text[]) as source(id)
      on conflict (workspace_id,plan_entry_id,ingredient_line_id) do update set store_id=excluded.store_id,aisle=excluded.aisle`, [ws, sourceIds, destination.storeId || null, destination.aisle]);
  } else {
    await db.query(`delete from fork_it.grocery_placements
      where workspace_id=$1 and (plan_entry_id::text || '/' || ingredient_line_id::text)=any($2::text[])`, [ws, sourceIds]);
  }
  const projected = new Map((await generatedRows(db, ws, list)).map((row) => [row.sourceSignature, row]));
  for (const row of rows) {
    const next = projected.get(row.sourceSignature);
    if (next?.key === row.key) continue;
    const old = await generatedState(db, ws, list, row.key) ?? unchecked;
    await writeGeneratedState(db, ws, list, row.key, { ...unchecked, version: old.version + 1 });
    if (next && next.demandSignature === row.demandSignature) {
      const target = await generatedState(db, ws, list, next.key) ?? unchecked;
      await writeGeneratedState(db, ws, list, next.key, { ...old, version: Math.max(old.version, target.version) + 1 });
    }
  }
}

async function applyGroceryBulk(db: Connection, ws: string, list: ListRecord, change: Extract<Change, { type: 'grocery-bulk' }>): Promise<CommandResult> {
  if (change.listId !== list.id || change.revision !== list.revision) return review('The grocery list changed. Review it and select the items again.');
  const keys = new Set(change.items.flatMap((item) => item.kind === 'generated' ? [item.key] : []));
  const ids = [...new Set(change.items.flatMap((item) => item.kind === 'manual' ? [item.id] : []))];
  const generated = keys.size ? (await generatedRows(db, ws, list)).filter(({ key }) => keys.has(key)) : [];
  const manual = ids.length ? (await db.query<{ item: ManualItem }>(`select item from fork_it.grocery_manual_items
    where workspace_id=$1 and id=any($2::uuid[]) and removed_at is null`, [ws, ids])).rows.map(({ item }) => item) : [];
  if (generated.length !== keys.size || manual.length !== ids.length) return review('One or more selected grocery items are unavailable.');

  if (change.action.type === 'staples') {
    const items = [...generated.map((row) => row.amount ? { ...row, ...groceryMeasurement(row.amount, row.unit) } : row), ...manual];
    const staples = items.map((item) => {
      const input = groceryItemInput(item);
      return { id: crypto.randomUUID(), name: input.length <= 250 ? input : item.name, store_id: item.storeId || null, aisle: item.aisle };
    });
    await db.query(`insert into fork_it.staples(workspace_id,id,name,store_id,aisle)
      select $1,id,name,store_id,aisle from jsonb_to_recordset($2::jsonb) as selected(id uuid,name text,store_id uuid,aisle text)`, [ws, JSON.stringify(staples)]);
    return applied;
  }

  if (change.action.type === 'move') {
    const { destination } = change.action;
    if (!await validDestination(db, ws, destination.storeId, destination.aisle)) return review('That store or aisle is unavailable.');
    await placeGeneratedRows(db, ws, list, generated.filter((row) => row.storeId !== destination.storeId || row.aisle !== destination.aisle), destination);
    const moved = manual.filter((item) => item.storeId !== destination.storeId || item.aisle !== destination.aisle)
      .map((item) => editManualItem(item, destination.storeId, destination.aisle));
    if (moved.length) await db.query(`update fork_it.grocery_manual_items m set item=selected.item
      from jsonb_array_elements($2::jsonb) as selected(item) where m.workspace_id=$1 and m.id=(selected.item->>'id')::uuid`, [ws, JSON.stringify(moved)]);
    return applied;
  }

  for (const row of generated) {
    const state = await generatedState(db, ws, list, row.key) ?? unchecked;
    const skipped = applyGroceryIntent(row, state, { action: 'skip', version: state.version, sourceSignature: row.sourceSignature,
      demandSignature: row.demandSignature, amount: row.amount });
    if (skipped) await writeGeneratedState(db, ws, list, row.key, skipped);
  }
  if (manual.length) {
    const removed = manual.map((item) => ({ ...item, version: item.version + 1 }));
    await db.query(`update fork_it.grocery_manual_items m set item=selected.item,removed_at=now()
      from jsonb_array_elements($2::jsonb) as selected(item) where m.workspace_id=$1 and m.id=(selected.item->>'id')::uuid`, [ws, JSON.stringify(removed)]);
  }
  return applied;
}

async function updateAislePlacements(db: Connection, ws: string, list: ListRecord, storeId: string, moves: Map<string, string>) {
  const previous = await generatedRows(db, ws, list);
  const parameters = [ws, storeId, [...moves.keys()], [...moves.values()]];

  for (const table of ['grocery_preferences', 'grocery_placements', 'staples']) {
    await db.query(`update fork_it.${table} t set aisle=rename.destination from unnest($3::text[],$4::text[]) as rename(source,destination)
      where t.workspace_id=$1 and t.store_id=$2 and t.aisle=rename.source`, parameters);
  }
  await db.query(`update fork_it.grocery_manual_items m
    set item=m.item || jsonb_build_object('aisle',rename.destination,'version',(m.item->>'version')::int+1)
    from unnest($3::text[],$4::text[]) as rename(source,destination)
    where m.workspace_id=$1 and m.item->>'storeId'=$2 and m.item->>'aisle'=rename.source`, parameters);

  await preserveGroceryStates(db, ws, list, previous, await generatedRows(db, ws, list));
}

async function insertManualItems(db: Connection, ws: string, items: ManualItem[]) {
  const ids = [...new Set(items.map(({ id }) => id.toLowerCase()))];
  if (ids.length !== items.length) return false;
  const duplicate = await db.query('select 1 from fork_it.grocery_manual_items where workspace_id=$1 and id=any($2::uuid[]) limit 1', [ws, ids]);
  if (duplicate.rowCount) return false;
  await db.query(`insert into fork_it.grocery_manual_items(workspace_id,id,item)
    select $1,(entry.item->>'id')::uuid,entry.item from jsonb_array_elements($2::jsonb) as entry(item)`, [ws, JSON.stringify(items)]);
  return true;
}

async function applyStapleSelection(db: Connection, ws: string, list: ListRecord, change: Extract<Change, { type: 'staple-copy' | 'staple-bulk' }>): Promise<CommandResult> {
  if (change.type === 'staple-copy' && change.listId !== list.id) return review('The active list changed.');
  const ids = [...new Set(change.items.map(({ id }) => id))];
  const { rows } = await db.query<Staple>(`select id,name,coalesce(store_id::text,'') as "storeId",aisle from fork_it.staples
    where workspace_id=$1 and id=any($2::uuid[])`, [ws, ids]);
  const current = new Map(rows.map((item) => [item.id, item]));
  if (ids.length !== change.items.length || change.items.some((item) => !sameStaple(current.get(item.id), item))) {
    return review('The selected staples changed. Review them and select the items again.');
  }
  if (change.type === 'staple-copy') {
    const { destination } = change;
    if (destination && !await validDestination(db, ws, destination.storeId, destination.aisle)) return review('That store or aisle is unavailable.');
    const copies = change.items.map((item) => manualItem(item.copyId, item.name, destination?.storeId ?? item.storeId, destination?.aisle ?? item.aisle));
    return await insertManualItems(db, ws, copies) ? applied : review('Some grocery item identifiers have already been used. Select the staples again.');
  }
  if (change.action.type === 'remove') {
    await db.query('delete from fork_it.staples where workspace_id=$1 and id=any($2::uuid[])', [ws, ids]);
    return applied;
  }
  const { storeId, aisle } = change.action.destination;
  if (!await validDestination(db, ws, storeId, aisle)) return review('That store or aisle is unavailable.');
  await db.query('update fork_it.staples set store_id=$3,aisle=$4 where workspace_id=$1 and id=any($2::uuid[])', [ws, ids, storeId || null, aisle]);
  return applied;
}

async function applyChange(db: Connection, ws: string, actor: string, list: ListRecord, change: Change): Promise<CommandResult> {
  if ('slot' in change && !slots.some((slot) => slot === change.slot)) {
    const { rowCount } = await db.query('select 1 from fork_it.custom_meal_slots where workspace_id=$1 and name=$2', [ws, change.slot]);
    if (!rowCount) return review('Choose an available mealtime.');
  }
  switch (change.type) {
    case 'recipe-save': {
      const existing = await currentRecipe(db, ws, change.id, actor);
      if ((existing?.id ?? null) !== change.expectedRevision) return changed;
      if (!existing) {
        const result = await db.query(`insert into fork_it.recipes(workspace_id, id, created_by, private_to) values ($1, $2, $3, $4) on conflict do nothing`, [ws, change.id, actor, change.initiallyPrivate ? actor : null]);
        if (!result.rowCount) return changed;
      }
      const revision = change.revisionId ?? crypto.randomUUID();
      const content = { ...change.content,
        totalMinutes: change.content.totalMinutes === undefined ? existing?.content.totalMinutes ?? undefined : change.content.totalMinutes,
        categories: change.content.categories ?? existing?.content.categories };
      const inserted = await db.query('insert into fork_it.recipe_revisions(workspace_id, recipe_id, id, content) values ($1, $2, $3, $4) on conflict do nothing', [ws, change.id, revision, content]);
      if (!inserted.rowCount) return review('This recipe version has already been used. Open the recipe again and save a new version.');
      await db.query('update fork_it.recipes set current_revision_id = $3, labels = $4 where workspace_id = $1 and id = $2', [ws, change.id, revision, [...new Set(change.labels)]]);
      await db.query(`insert into fork_it.recipe_user_details(workspace_id, recipe_id, user_id, notes, rating) values ($1, $2, $3, $4, $5)
        on conflict (workspace_id, recipe_id, user_id) do update set notes = excluded.notes`, [ws, change.id, actor, change.personalNotes, existing ? null : change.initialRating ?? null]);
      return applied;
    }
    case 'unit-display': {
      await db.query(`insert into fork_it.account_preferences(user_id,metric_units) values($1,$2)
        on conflict (user_id) do update set metric_units=excluded.metric_units`, [actor, change.metric]);
      return applied;
    }
    case 'week-start': {
      await db.query(`insert into fork_it.account_preferences(user_id,week_starts_on) values($1,$2)
        on conflict (user_id) do update set week_starts_on=excluded.week_starts_on`, [actor, change.day]);
      return applied;
    }
    case 'planner-display': {
      await db.query(`insert into fork_it.account_preferences(user_id,planner_display) values($1,jsonb_build_object($2::text,$3::boolean))
        on conflict (user_id) do update set planner_display=account_preferences.planner_display || excluded.planner_display`,
      [actor, change.setting, change.enabled]);
      return applied;
    }
    case 'recipe-restore': {
      const { id, expectedRevision, sourceRevision } = change;
      if (expectedRevision === sourceRevision) return review('Choose an earlier version to restore.');
      const revision = crypto.randomUUID();
      const inserted = await db.query(`insert into fork_it.recipe_revisions(workspace_id, recipe_id, id, content)
        select r.workspace_id, r.id, $6, v.content from fork_it.recipes r
        join fork_it.recipe_revisions v on (v.workspace_id,v.recipe_id,v.id)=(r.workspace_id,r.id,$5)
        where r.workspace_id=$1 and r.id=$2 and r.current_revision_id=$3 and r.archived_at is null
        and (r.private_to is null or r.private_to=$4)`, [ws, id, expectedRevision, actor, sourceRevision, revision]);
      if (!inserted.rowCount) return changed;
      await db.query('update fork_it.recipes set current_revision_id=$3 where workspace_id=$1 and id=$2', [ws, id, revision]);
      return applied;
    }
    case 'recipe-archive': {
      const result = await db.query('update fork_it.recipes set archived_at = now() where workspace_id = $1 and id = $2 and current_revision_id = $3 and archived_at is null and (private_to is null or private_to=$4)', [ws, change.id, change.expectedRevision, actor]);
      if (result.rowCount) await db.query(`delete from fork_it.content_shares where workspace_id=$1 and item_id=$2 and kind='recipe'`, [ws, change.id]);
      return result.rowCount ? applied : changed;
    }
    case 'recipe-unarchive': {
      const result = await db.query(`update fork_it.recipes set archived_at=null where workspace_id=$1 and id=$2
        and current_revision_id=$3 and archived_at=$4::timestamptz and (private_to is null or private_to=$5)`,
      [ws, change.id, change.expectedRevision, change.archivedAt, actor]);
      return result.rowCount ? applied : changed;
    }
    case 'recipe-queue': {
      const result = await db.query(`insert into fork_it.recipe_user_details(workspace_id, recipe_id, user_id, queued)
        select $1, id, $3, $4 from fork_it.recipes where workspace_id = $1 and id = $2 and archived_at is null and (private_to is null or private_to=$3)
        on conflict (workspace_id, recipe_id, user_id) do update set queued = excluded.queued`, [ws, change.id, actor, change.queued]);
      return result.rowCount ? applied : changed;
    }
    case 'recipe-queue-clear': {
      const range = change.planned;
      if (range && range.start > range.end) return review('Choose an end date on or after the start date.');
      await db.query(`update fork_it.recipe_user_details d set queued=false
        from fork_it.recipes r where (r.workspace_id,r.id)=(d.workspace_id,d.recipe_id)
        and d.workspace_id=$1 and d.user_id=$2 and d.recipe_id=any($3::uuid[]) and d.queued
        and r.archived_at is null and (r.private_to is null or r.private_to=$2)
        and ($4::date is null or exists (select 1 from fork_it.plan_entries p
          where (p.workspace_id,p.recipe_id)=(d.workspace_id,d.recipe_id) and p.kind in ('recipe','frozen') and p.local_day between $4 and $5))`,
      [ws, actor, change.ids, range?.start ?? null, range?.end ?? null]);
      return applied;
    }
    case 'recipe-rate': {
      const result = await db.query(`insert into fork_it.recipe_user_details(workspace_id,recipe_id,user_id,rating)
        select $1,id,$3,$4 from fork_it.recipes where workspace_id=$1 and id=$2 and archived_at is null and (private_to is null or private_to=$3)
        on conflict (workspace_id,recipe_id,user_id) do update set rating=excluded.rating`, [ws, change.id, actor, change.rating]);
      return result.rowCount ? applied : changed;
    }
    case 'recipe-privacy': {
      const { rows: [owned] } = await db.query(`select 1 from fork_it.recipes r join fork_it.workspaces w on w.id=r.workspace_id
        where r.workspace_id=$1 and r.id=$2 and r.archived_at is null and coalesce(r.created_by,w.owner_id)=$3`, [ws, change.id, actor]);
      if (!owned) return review('Only the recipe creator can change its visibility.');
      if (change.onlyMe) {
        const { rows: [inUse] } = await db.query(`select exists(select 1 from fork_it.plan_entries where workspace_id=$1 and recipe_id=$2)
          or exists(select 1 from fork_it.menu_entries where workspace_id=$1 and recipe_id=$2)
          or exists(select 1 from fork_it.freezer_batches where workspace_id=$1 and recipe_id=$2) as shared`, [ws, change.id]);
        if (inUse?.shared) return review('This recipe is used by a meal, menu, or freezer batch. Duplicate it to keep a private version.');
        await db.query(`delete from fork_it.content_shares where workspace_id=$1 and item_id=$2 and kind='recipe'`, [ws, change.id]);
      }
      await db.query('update fork_it.recipes set created_by=coalesce(created_by,$3), private_to=$4 where workspace_id=$1 and id=$2', [ws, change.id, actor, change.onlyMe ? actor : null]);
      return applied;
    }
    case 'search-save': {
      await db.query('insert into fork_it.recipe_searches(workspace_id,user_id,id,name,filters) values($1,$2,$3,$4,$5) on conflict do nothing', [ws, actor, change.id, change.name, change.filters]);
      return applied;
    }
    case 'search-remove': {
      await db.query('delete from fork_it.recipe_searches where workspace_id=$1 and user_id=$2 and id=$3', [ws, actor, change.id]);
      return applied;
    }
    case 'meal-slot-add': {
      if (slots.some((slot) => slot.toLowerCase() === change.name.toLowerCase())) return review('That mealtime is already available.');
      const { rows: [existing] } = await db.query('select 1 from fork_it.custom_meal_slots where workspace_id=$1 and lower(name)=lower($2)', [ws, change.name]);
      if (existing) return review('That mealtime is already available.');
      await db.query('insert into fork_it.custom_meal_slots(workspace_id,name) values($1,$2)', [ws, change.name]);
      return applied;
    }
    case 'meal-slot-color': {
      if (change.color) {
        await db.query(`insert into fork_it.meal_slot_colors(workspace_id,user_id,slot,color) values($1,$2,$3,$4)
          on conflict(workspace_id,user_id,slot) do update set color=excluded.color`, [ws, actor, change.slot, change.color]);
      } else await db.query('delete from fork_it.meal_slot_colors where workspace_id=$1 and user_id=$2 and slot=$3', [ws, actor, change.slot]);
      return applied;
    }
    case 'meal-slot-color-reset': {
      await db.query('delete from fork_it.meal_slot_colors where workspace_id=$1 and user_id=$2', [ws, actor]);
      return applied;
    }
    case 'plan-add': {
      const recipe = change.recipeId && (change.kind === 'recipe' || change.kind === 'leftover')
        ? await currentRecipe(db, ws, change.recipeId, undefined, change.recipeRevisionId) : null;
      if (['recipe', 'leftover'].includes(change.kind) && !recipe) return review('Choose an available recipe first.');
      if (change.kind === 'recipe' && change.servings && !recipe?.content.servings) return review('Save the original servings on the recipe before scaling this meal.');
      const title = recipe?.content.title ?? change.title;
      if (!title) return review('Enter an ingredient or note first.');
      const ingredient = change.kind === 'ingredient' ? parseIngredient(title, '', change.id) : null;
      const servings = change.kind === 'recipe' ? change.servings ?? recipe?.content.servings ?? null : null;
      const result = await db.query(`insert into fork_it.plan_entries(workspace_id, id, local_day, slot, kind, title, recipe_id, revision_id, servings, ingredient)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) on conflict do nothing`, [ws, change.id, change.day, change.slot, change.kind, title, recipe ? change.recipeId : null, recipe?.id ?? null, servings, ingredient]);
      return result.rowCount ? applied : changed;
    }
    case 'plan-add-recipes': {
      if (new Set(change.items.map(({ id }) => id.toLowerCase())).size !== change.items.length) return changed;
      const { rows } = await db.query<{ id: string; recipe_id: string; revision_id: string; slot: string; title: string; servings: RecipeContent['servings']; can_scale: boolean; already_exists: boolean }>(`
        select source.id, r.id as recipe_id, v.id as revision_id, source.slot, v.content->>'title' as title,
          coalesce(nullif(source.servings, 'null'::jsonb), nullif(v.content->'servings', 'null'::jsonb)) as servings,
          (nullif(source.servings, 'null'::jsonb) is null or nullif(v.content->'servings', 'null'::jsonb) is not null) as can_scale,
          exists(select 1 from fork_it.plan_entries p where p.workspace_id=$1 and p.id=source.id) as already_exists
        from jsonb_to_recordset($2::jsonb) as source(id uuid, slot text, "recipeId" uuid, "recipeRevisionId" uuid, servings jsonb)
        join fork_it.recipes r on r.workspace_id=$1 and r.id=source."recipeId" and r.archived_at is null and r.private_to is null
        join fork_it.recipe_revisions v on (v.workspace_id,v.recipe_id,v.id)=(r.workspace_id,r.id,source."recipeRevisionId")`, [ws, JSON.stringify(change.items)]);
      if (rows.length !== change.items.length) return review('A recipe is unavailable. Review the selected recipes and try again.');
      if (rows.some(({ already_exists }) => already_exists)) return changed;
      if (rows.some(({ can_scale }) => !can_scale)) return review('Save the original servings on each recipe before scaling it.');
      await db.query(`insert into fork_it.plan_entries(workspace_id,id,local_day,slot,kind,title,recipe_id,revision_id,servings)
        select $1,id,$2,slot,'recipe',title,recipe_id,revision_id,nullif(servings,'null'::jsonb)
        from jsonb_to_recordset($3::jsonb) as plan(id uuid,slot text,title text,recipe_id uuid,revision_id uuid,servings jsonb)`,
      [ws, change.day, JSON.stringify(rows)]);
      return applied;
    }
    case 'plan-edit': {
      const { rows: [entry] } = await db.query<{ recipe_id: string | null; revision_id: string | null; kind: string; title: string; servings: unknown; content: RecipeContent | null; completed: boolean; frozen_day: string | null; linked_reminder: boolean }>(`select p.recipe_id, p.revision_id, p.kind, p.title, p.servings, p.completed, v.content, b.frozen_day::text,
        exists(select 1 from fork_it.freezer_reservations thaw where (thaw.workspace_id,thaw.thaw_note_id)=(p.workspace_id,p.id)) as linked_reminder
        from fork_it.plan_entries p left join fork_it.recipe_revisions v on (v.workspace_id,v.recipe_id,v.id) = (p.workspace_id,p.recipe_id,p.revision_id)
        left join fork_it.freezer_reservations r on (r.workspace_id,r.entry_id)=(p.workspace_id,p.id)
        left join fork_it.freezer_batches b on (b.workspace_id,b.id)=(r.workspace_id,r.batch_id)
        where p.workspace_id = $1 and p.id = $2 and p.version = $3`, [ws, change.id, change.expectedVersion]);
      if (!entry) return changed;
      if (entry.linked_reminder) return review('To change this thaw reminder, move its scheduled freezer meal.');
      if (entry.kind === 'frozen' && (entry.completed || (entry.frozen_day && change.day < entry.frozen_day))) return review('Choose a date on or after the batch day for an upcoming frozen meal.');
      const latest = entry.recipe_id && change.useLatestRecipe ? await currentRecipe(db, ws, entry.recipe_id, undefined, change.recipeRevisionId) : null;
      if (change.useLatestRecipe && !latest) return review('The original recipe is unavailable.');
      const servings = entry.kind === 'recipe' ? (change.servings === undefined ? entry.servings : change.servings) : entry.kind === 'frozen' ? entry.servings : null;
      if (entry.kind === 'recipe' && servings && !(latest?.content ?? entry.content)?.servings) return review('Save the original servings on the recipe before scaling this meal.');
      const title = entry.kind === 'note' || entry.kind === 'ingredient' ? change.title ?? entry.title : latest?.content.title ?? entry.title;
      const ingredient = entry.kind === 'ingredient' ? parseIngredient(title, '', change.id) : null;
      await db.query(`update fork_it.plan_entries set local_day=$3,slot=$4,servings=$5,revision_id=$6,title=$7,ingredient=$8,version=version+1 where workspace_id=$1 and id=$2`, [ws, change.id, change.day, change.slot, servings, latest?.id ?? entry.revision_id, title, ingredient]);
      if (entry.kind === 'frozen') await moveReminder(db, ws, change.id, change.day);
      return applied;
    }
    case 'plan-remove': {
      const { rows: [entry] } = await db.query<{ kind: string; completed: boolean }>(`select kind,completed from fork_it.plan_entries where workspace_id=$1 and id=$2 and version=$3`, [ws, change.id, change.expectedVersion]);
      if (!entry) return changed;
      if (entry.kind === 'frozen' && entry.completed) return review('Undo completion before removing a freezer meal.');
      const { rows: [reservation] } = await db.query<{ thaw_note_id: string }>('delete from fork_it.freezer_reservations where workspace_id=$1 and entry_id=$2 returning thaw_note_id', [ws, change.id]);
      if (reservation) await db.query('delete from fork_it.plan_entries where workspace_id=$1 and id=$2', [ws, reservation.thaw_note_id]);
      const { rows: [reminder] } = await db.query('select entry_id from fork_it.freezer_reservations where workspace_id=$1 and thaw_note_id=$2', [ws, change.id]);
      if (reminder) return review('To remove this thaw reminder, remove its scheduled freezer meal.');
      await db.query('delete from fork_it.plan_entries where workspace_id=$1 and id=$2', [ws, change.id]);
      return applied;
    }
    case 'prep-reminder-edit': case 'plan-copy-entry': case 'plan-copy-week': case 'plan-complete': case 'plan-bulk': case 'plan-bulk-servings': case 'menu-save': case 'menu-apply': case 'menu-remove': case 'freezer-prep': case 'freezer-prep-from-plan': case 'freezer-plan': case 'freezer-adjust':
      return applyPlanTool(db, ws, change);
    case 'food-log-add': {
      const result = await db.query(`insert into fork_it.food_log(workspace_id,user_id,id,local_day,meal_slot,label,nutrients) values($1,$2,$3,$4,$5,$6,$7) on conflict do nothing`, [ws, actor, change.id, change.day, change.slot, change.label, change.nutrients]);
      return result.rowCount ? applied : changed;
    }
    case 'food-log-remove': {
      await db.query('delete from fork_it.food_log where workspace_id=$1 and user_id=$2 and id=$3', [ws, actor, change.id]);
      return applied;
    }
    case 'nutrition-goals': {
      await db.query(`insert into fork_it.nutrition_goals(workspace_id,user_id,nutrients) values($1,$2,$3)
        on conflict (workspace_id,user_id) do update set nutrients=excluded.nutrients`, [ws, actor, change.nutrients]);
      return applied;
    }
    case 'list-range': {
      if (change.end < change.start || change.end > addDays(change.start, 90)) return review('Choose a grocery range of 91 days or fewer.');
      if (change.start !== list.start || change.end !== list.end) {
        await db.query('update fork_it.grocery_lists set start_day=$2,end_day=$3,range_revision=range_revision+1,item_overrides=\'{}\'::jsonb where workspace_id=$1', [ws, change.start, change.end]);
        await db.query('delete from fork_it.grocery_generated_state where workspace_id=$1 and range_revision < $2', [ws, list.rangeRevision]);
      }
      return applied;
    }
    case 'list-reset': {
      if (change.listId !== list.id || change.revision !== list.revision) return review('The grocery list changed. Review it and confirm the reset again.');
      await db.query('update fork_it.grocery_lists set range_revision=range_revision+1,item_overrides=\'{}\'::jsonb where workspace_id=$1', [ws]);
      await db.query('delete from fork_it.grocery_generated_state where workspace_id=$1 and range_revision <= $2', [ws, list.rangeRevision]);
      await db.query(`delete from fork_it.grocery_placements p using fork_it.plan_entries e
        where p.workspace_id=$1 and (e.workspace_id,e.id)=(p.workspace_id,p.plan_entry_id) and e.local_day between $2 and $3`, [ws, list.start, list.end]);
      if (change.removeManual) {
        await db.query(`update fork_it.grocery_manual_items set removed_at=now(),item=item || jsonb_build_object('version',(item->>'version')::int+1)
          where workspace_id=$1 and removed_at is null`, [ws]);
      }
      return applied;
    }
    case 'grocery-intent': {
      if (change.listId !== list.id || change.rangeRevision !== list.rangeRevision) return review('The shopping dates changed or the list was reset while this edit was pending.');
      const rowKey = currentGroceryKey(change.rowKey);
      const intent = currentGroceryIntent(change.rowKey, change.intent);
      const row = (await generatedRows(db, ws, list)).find((item) => item.key === rowKey);
      const saved = await generatedState(db, ws, list, rowKey);
      const state = intent && applyGroceryIntent(row, saved ?? unchecked, intent);
      if (!state) return review('The grocery demand or check-off changed. Review the current list.');
      await writeGeneratedState(db, ws, list, rowKey, state);
      return applied;
    }
    case 'grocery-item-edit': {
      if (change.listId !== list.id || change.rangeRevision !== list.rangeRevision) return review('The shopping dates changed or the list was reset before this edit could sync.');
      const project = await loadGroceryProjection(db, ws, list);
      const states = await readGroceryStates(db, ws, list);
      const demandSignature = currentGroceryDemand(change.rowKey, change.demandSignature);
      const revised = demandSignature && reviseGroceryItem(project(), list.itemOverrides, states,
        { ...change, rowKey: currentGroceryKey(change.rowKey), demandSignature }, change.edit);
      if (!revised) return review('Review the item’s current name and quantity and try the edit again.');
      await db.query('update fork_it.grocery_lists set item_overrides=$2 where workspace_id=$1', [ws, revised.overrides]);
      await storeGroceryStates(db, ws, list, revised.states);
      return applied;
    }
    case 'grocery-place': {
      if (change.listId !== list.id || change.rangeRevision !== list.rangeRevision) return review('The shopping dates changed or the list was reset before this item could be moved.');
      const { destination } = change;
      if (destination && !await validDestination(db, ws, destination.storeId, destination.aisle)) return review('That store or aisle is unavailable.');
      const row = (await generatedRows(db, ws, list)).find((item) => item.key === currentGroceryKey(change.rowKey));
      if (!row || row.sourceSignature !== change.sourceSignature) return review('This shopping item changed. Review the current list and try again.');
      await placeGeneratedRows(db, ws, list, [row], destination);
      return applied;
    }
    case 'grocery-bulk': return applyGroceryBulk(db, ws, list, change);
    case 'manual-add': {
      if (change.listId !== list.id) return review('The active list changed.');
      if (!await validDestination(db, ws, change.storeId, change.aisle)) return review('That store or aisle is unavailable.');
      const result = await db.query('insert into fork_it.grocery_manual_items(workspace_id,id,item) values($1,$2,$3) on conflict do nothing', [ws, change.id, manualItem(change.id, change.input, change.storeId, change.aisle)]);
      return result.rowCount ? applied : changed;
    }
    case 'manual-add-batch': {
      if (change.listId !== list.id) return review('The active list changed.');
      const storeIds = [...new Set(change.items.map(({ storeId }) => storeId).filter(Boolean))];
      const { rows } = await db.query<Pick<Store, 'id' | 'aisles'>>('select id,aisles from fork_it.stores where workspace_id=$1 and id=any($2::uuid[])', [ws, storeIds]);
      const stores = new Map(rows.map(({ id, aisles }) => [id, aisles]));
      stores.set('', []);
      if (change.items.some(({ storeId, aisle }) => !stores.has(storeId) || (aisle && !stores.get(storeId)?.includes(aisle)))) {
        return review('A store or aisle in these grocery items is unavailable. Review the list and try again.');
      }
      const items = change.items.map(({ id, input, storeId, aisle }) => manualItem(id, input, storeId, aisle));
      return await insertManualItems(db, ws, items) ? applied : review('Some grocery item identifiers have already been used. Add the items again.');
    }
    case 'manual-merge': {
      if (change.listId !== list.id) return review('The active list changed.');
      const ids = change.items.map(({ id }) => id);
      const { rows } = await db.query<{ item: ManualItem }>(`select item from fork_it.grocery_manual_items
        where workspace_id=$1 and id=any($2::uuid[]) and removed_at is null`, [ws, ids]);
      const items = selectedManualItems(rows.map(({ item }) => item), change.items);
      if (!items.length) return changed;
      const merged = mergeManualItems(items);
      if (!merged) return review('Select compatible manual items with the same shopping status, store, and aisle.');
      const absorbed = items.slice(1).map((item) => ({ ...item, version: item.version + 1, mergedInto: merged.id }));
      await db.query(`update fork_it.grocery_manual_items m set item=selected.item,
        removed_at=case when selected.item ? 'mergedInto' then now() else null end
        from jsonb_array_elements($2::jsonb) as selected(item)
        where m.workspace_id=$1 and m.id=(selected.item->>'id')::uuid`, [ws, JSON.stringify([merged, ...absorbed])]);
      return applied;
    }
    case 'manual-state': {
      if (change.listId !== list.id) return review('The active list changed.');
      const { rows: [found] } = await db.query<{ item: ManualItem }>('select item from fork_it.grocery_manual_items where workspace_id=$1 and id=$2 and removed_at is null', [ws, change.id]);
      if (!found || found.item.version !== change.expectedVersion) return changed;
      if (change.status === 'removed') await db.query('update fork_it.grocery_manual_items set removed_at = now(),item=$3 where workspace_id=$1 and id=$2', [ws, change.id, { ...found.item, version: found.item.version + 1 }]);
      else await db.query('update fork_it.grocery_manual_items set item=$3 where workspace_id=$1 and id=$2', [ws, change.id, { ...found.item, status: change.status, version: found.item.version + 1 }]);
      return applied;
    }
    case 'manual-edit': {
      if (change.listId !== list.id) return review('The active list changed.');
      if (!await validDestination(db, ws, change.storeId, change.aisle)) return review('That store or aisle is unavailable.');
      const { rows: [found] } = await db.query<{ item: ManualItem }>('select item from fork_it.grocery_manual_items where workspace_id=$1 and id=$2 and removed_at is null', [ws, change.id]);
      if (!found || found.item.version !== change.expectedVersion) return changed;
      const item = editManualItem(found.item, change.storeId, change.aisle, change.input);
      await db.query('update fork_it.grocery_manual_items set item=$3 where workspace_id=$1 and id=$2', [ws, change.id, item]);
      return applied;
    }
    case 'manual-restore': {
      if (change.listId !== list.id) return review('The active list changed.');
      const { rows: [found] } = await db.query<{ item: ManualItem }>('select item from fork_it.grocery_manual_items where workspace_id=$1 and id=$2 and removed_at is not null and not (item ? \'mergedInto\')', [ws, change.id]);
      if (!found || found.item.version !== change.expectedVersion) return changed;
      await db.query('update fork_it.grocery_manual_items set removed_at=null,item=$3 where workspace_id=$1 and id=$2', [ws, change.id, { ...found.item, version: found.item.version + 1 }]);
      return applied;
    }
    case 'staple-add': {
      if (!await validDestination(db, ws, change.storeId, change.aisle)) return review('That store or aisle is unavailable.');
      const result = await db.query('insert into fork_it.staples(workspace_id,id,name,store_id,aisle) values($1,$2,$3,$4,$5) on conflict do nothing', [ws, change.id, change.name, change.storeId || null, change.aisle]);
      return result.rowCount ? applied : changed;
    }
    case 'staple-edit': {
      if (!await validDestination(db, ws, change.storeId, change.aisle)) return review('That store or aisle is unavailable.');
      const { previous } = change;
      const result = await db.query(`update fork_it.staples set name=$3,store_id=$4,aisle=$5
        where workspace_id=$1 and id=$2 and name=$6 and store_id is not distinct from $7::uuid and aisle=$8`,
      [ws, change.id, change.name, change.storeId || null, change.aisle, previous.name, previous.storeId || null, previous.aisle]);
      return result.rowCount ? applied : changed;
    }
    case 'staple-remove': {
      await db.query('delete from fork_it.staples where workspace_id=$1 and id=$2', [ws, change.id]);
      return applied;
    }
    case 'staple-copy': case 'staple-bulk': return applyStapleSelection(db, ws, list, change);
    case 'store-save': {
      if (change.previous) {
        if (new Set(change.aisles).size !== change.aisles.length) return review('Enter a distinct name for each aisle.');
        const { rows: [store] } = await db.query<Store>('select id,name,aisles from fork_it.stores where workspace_id=$1 and id=$2', [ws, change.id]);
        if (!store || store.name !== change.previous.name || JSON.stringify(store.aisles) !== JSON.stringify(change.previous.aisles)) return changed;
        const retained = change.retainedAisles ?? store.aisles;
        if (retained.length > change.aisles.length || new Set(retained).size !== retained.length || retained.some((name) => !store.aisles.includes(name))) {
          return review('The aisle changes are invalid. Reload the store and try again.');
        }
        const destinations = new Map(retained.map((name, index) => [name, change.aisles[index]]));
        const moves = new Map<string, string>();
        for (const name of store.aisles) {
          const destination = destinations.get(name) ?? '';
          if (destination !== name) moves.set(name, destination);
        }
        if (moves.size) await updateAislePlacements(db, ws, list, store.id, moves);
      }
      await db.query(`insert into fork_it.stores(workspace_id,id,name,aisles) values($1,$2,$3,$4)
        on conflict (workspace_id,id) do update set name=excluded.name, aisles=excluded.aisles`, [ws, change.id, change.name, [...new Set(change.aisles)]]);
      return applied;
    }
    case 'store-default': return changeDefaultStore(db, ws, list, change);
    case 'store-remove': return removeStore(db, ws, list, change);
    case 'preference-save': {
      if (!await validDestination(db, ws, change.storeId, change.aisle)) return review('That store or aisle is unavailable.');
      await db.query(`insert into fork_it.grocery_preferences(workspace_id,ingredient_id,store_id,aisle) values($1,$2,$3,$4)
        on conflict (workspace_id,ingredient_id) do update set store_id=excluded.store_id, aisle=excluded.aisle`, [ws, normalizeIngredient(change.ingredient), change.storeId, change.aisle]);
      return applied;
    }
  }
}

export async function applyCommand(db: Connection, ws: string, actor: string, command: Command): Promise<CommandResult> {
  const list = await groceryList(db, ws, true);
  const after = [...new Set(command.after)].sort();
  const payload = after.length ? { change: command.change, after } : command.change;
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const fingerprint = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (byte) => byte.toString(16).padStart(2, '0')).join('');
  const { rows: [previous] } = await db.query<{ fingerprint: string; actor_id: string; result: CommandResult }>(`select fingerprint,actor_id,result from fork_it.processed_operations where workspace_id=$1 and operation_id=$2`, [ws, command.operationId]);
  if (previous) return previous.fingerprint === fingerprint && previous.actor_id === actor ? previous.result : review('That edit identifier has already been used.');
  const prior = after.length ? await db.query(`select operation_id from fork_it.processed_operations
    where workspace_id=$1 and actor_id=$2 and operation_id=any($3::uuid[]) and result->>'status'='applied'`, [ws, actor, after]) : undefined;
  const result = prior && prior.rowCount !== after.length
    ? review('An earlier offline edit could not sync. Review the current plan and grocery list.')
    : await applyChange(db, ws, actor, list, command.change);
  await db.query('insert into fork_it.processed_operations(workspace_id, operation_id, actor_id, fingerprint, result) values($1,$2,$3,$4,$5)', [ws, command.operationId, actor, fingerprint, result]);
  if (result.status === 'applied' && !['unit-display', 'week-start', 'planner-display', 'meal-slot-color', 'meal-slot-color-reset'].includes(command.change.type)) {
    await db.query('update fork_it.grocery_lists set revision=revision+1 where workspace_id=$1', [ws]);
  }
  return result;
}
