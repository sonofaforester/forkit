import type { bulkPlanRange, bulkRemovalRange, Change, CommandResult } from '$lib/domain/commands';
import { addDays, dateRangeLength, matchingDateRange } from '$lib/domain/dates';
import type { BulkRemovalPreview, BulkServingPreview, CopyWeekPreview, MealSlot, MenuPreview, PlanCopyDates, PlanEntrySelection, PlanPreviewEntry } from '$lib/domain/model';
import { compare, quantity } from '$lib/domain/quantities';
import type { z } from 'zod';
import type { Connection } from './database';

type PlanningTool = Extract<Change, { type: 'prep-reminder-edit' | 'plan-copy-entry' | 'plan-copy-week' | 'plan-complete' | 'plan-bulk' | 'plan-bulk-servings' | 'plan-bulk-remove' | 'menu-save' | 'menu-apply' | 'menu-remove' | 'freezer-prep' | 'freezer-prep-from-plan' | 'freezer-plan' | 'freezer-adjust' }>;
const done: CommandResult = { status: 'applied' };
const review = (message: string): CommandResult => ({ status: 'review', message });
const copyableEntry = `p.kind <> 'frozen' and not exists (
  select 1 from fork_it.freezer_reservations r where (r.workspace_id,r.thaw_note_id)=(p.workspace_id,p.id)
)`;

async function previewFingerprint(contents: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(contents));
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(hash, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function copyPlanDates(sourceStart: string, targetStart: string, sourceEnd = addDays(sourceStart, 6)): PlanCopyDates | null {
  const range = matchingDateRange(sourceStart, sourceEnd, targetStart);
  return range && sourceStart !== targetStart ? { sourceStart, sourceEnd, targetStart, targetEnd: range.targetEnd } : null;
}

function filterParameters({ slotNames, entryKinds }: Partial<PlanEntrySelection>) {
  return [
    slotNames?.length ? [...new Set(slotNames)].sort() : null,
    entryKinds?.length ? [...new Set(entryKinds)].sort() : null
  ] as const;
}

export async function loadCopyWeekPreview(db: Connection, ws: string, dates: PlanCopyDates, scope: Partial<PlanEntrySelection>): Promise<CopyWeekPreview> {
  const { sourceStart, sourceEnd, targetStart, targetEnd } = dates;
  const filters = filterParameters(scope);
  const { rows: source } = await db.query<PlanPreviewEntry & { version: number }>(`select p.id,($3::date + (p.local_day - $2::date))::text as day,p.slot,p.title,p.version
    from fork_it.plan_entries p where p.workspace_id=$1 and p.local_day between $2::date and $4::date and ${copyableEntry}
      and ($5::text[] is null or p.slot=any($5)) and ($6::text[] is null or p.kind=any($6))
    order by p.local_day,p.display_order`, [ws, sourceStart, targetStart, sourceEnd, ...filters]);
  const { rows: destination } = await db.query<PlanPreviewEntry & { version: number }>(`select p.id,p.local_day::text as day,p.slot,p.title,p.version
    from fork_it.plan_entries p where p.workspace_id=$1 and p.local_day between $2::date and $3::date
    order by p.local_day,p.display_order`, [ws, targetStart, targetEnd]);
  const sourceSlots = new Set(source.map(({ day, slot }) => `${day}/${slot}`));
  const overlaps = destination.filter(({ day, slot }) => sourceSlots.has(`${day}/${slot}`));
  // Keep unfiltered previews from earlier builds valid during deployment.
  const legacyInputs = sourceEnd === addDays(sourceStart, 6) ? [sourceStart, targetStart] : [dates];
  const fingerprintInputs = filters.some(Boolean) ? [dates, filters, source, destination] : [...legacyInputs, source, destination];
  return { ...dates, additions: source.map(({ version, ...entry }) => entry), overlaps: overlaps.map(({ version, ...entry }) => entry),
    destinationCount: destination.length, fingerprint: await previewFingerprint(fingerprintInputs) };
}

export async function loadMenuPreview(db: Connection, ws: string, id: string, start: string): Promise<MenuPreview | null> {
  const { rows: [menu] } = await db.query<{ name: string; days: number }>(
    'select name,day_count as days from fork_it.menus where workspace_id=$1 and id=$2', [ws, id]);
  if (!menu) return null;
  const end = addDays(start, menu.days - 1);
  if (!dateRangeLength(start, end)) return null;
  const { rows: additions } = await db.query<PlanPreviewEntry>(`select id,($3::date + day_offset)::text as day,slot,title
    from fork_it.menu_entries where workspace_id=$1 and menu_id=$2 order by day_offset,display_order`, [ws, id, start]);
  const { rows: occupied } = await db.query<PlanPreviewEntry & { version: number }>(`select p.id,p.local_day::text as day,p.slot,p.title,p.version
    from fork_it.plan_entries p where p.workspace_id=$1 and exists (
      select 1 from fork_it.menu_entries m where (m.workspace_id,m.menu_id)=($1,$2)
        and p.local_day=$3::date + m.day_offset and p.slot=m.slot
    ) order by p.local_day,p.display_order`, [ws, id, start]);
  const fingerprintInput = menu.days === 7 ? [id, start, additions, occupied] : [id, start, end, additions, occupied];
  return { id, name: menu.name, start, end, additions, overlaps: occupied.map(({ version, ...entry }) => entry),
    fingerprint: await previewFingerprint(fingerprintInput) };
}

export async function loadBulkServingPreview(db: Connection, ws: string, range: z.infer<typeof bulkPlanRange>): Promise<BulkServingPreview> {
  const { start, end, slot } = range;
  const { rows } = await db.query<BulkServingPreview['meals'][number] & { version: number; revisionId: string }>(
    `select p.id,p.local_day::text as day,p.slot,p.title,p.version,p.revision_id as "revisionId",
      coalesce(nullif(p.servings,'null'::jsonb),v.content->'servings') as servings
    from fork_it.plan_entries p join fork_it.recipe_revisions v
      on (v.workspace_id,v.recipe_id,v.id)=(p.workspace_id,p.recipe_id,p.revision_id)
    where p.workspace_id=$1 and p.kind='recipe' and p.local_day between $2::date and $3::date
      and ($4::text is null or p.slot=$4) and nullif(v.content->'servings','null'::jsonb) is not null
    order by p.local_day,p.display_order,p.id`, [ws, start, end, slot ?? null]);
  return { meals: rows.map(({ version, revisionId, ...meal }) => meal), fingerprint: await previewFingerprint([start, end, slot, rows]) };
}

export async function loadBulkRemovalPreview(db: Connection, ws: string, range: z.infer<typeof bulkRemovalRange>): Promise<BulkRemovalPreview> {
  const { start, end, slot, kind } = range;
  const { rows } = await db.query<BulkRemovalPreview['meals'][number] & { version: number; thawNoteId: string | null }>(
    `select p.id,p.local_day::text as day,p.slot,p.kind,p.title,p.version,r.portions as "reservedPortions",r.thaw_note_id as "thawNoteId"
    from fork_it.plan_entries p
    left join fork_it.freezer_reservations r on (r.workspace_id,r.entry_id)=(p.workspace_id,p.id)
    where p.workspace_id=$1 and p.local_day between $2::date and $3::date
      and ($4::text is null or p.slot=$4) and ($5::text is null or p.kind=$5)
      and not (p.kind='frozen' and p.completed)
      and not exists (select 1 from fork_it.freezer_reservations thaw where (thaw.workspace_id,thaw.thaw_note_id)=(p.workspace_id,p.id))
    order by p.local_day,p.display_order,p.id`, [ws, start, end, slot ?? null, kind ?? null]);
  return { meals: rows.map(({ version, thawNoteId, ...meal }) => meal), fingerprint: await previewFingerprint([start, end, slot, kind, rows]) };
}

export async function removePlannedEntries(db: Connection, ws: string, ids: string[]) {
  const { rows: reservations } = await db.query<{ thaw_note_id: string }>(
    'delete from fork_it.freezer_reservations where workspace_id=$1 and entry_id=any($2::uuid[]) returning thaw_note_id', [ws, ids]);
  const removalIds = [...ids, ...reservations.map(({ thaw_note_id }) => thaw_note_id)];
  await db.query('delete from fork_it.plan_entries where workspace_id=$1 and id=any($2::uuid[])', [ws, removalIds]);
}

async function saveFreezerBatch(db: Connection, ws: string, batch: {
  id: string; recipeId: string; revision: string; title: string; day: string; slot: MealSlot; portions: number; addPrepMeal: boolean;
}): Promise<CommandResult> {
  const { id, recipeId, revision, title, day, slot, portions, addPrepMeal } = batch;
  const result = await db.query(`insert into fork_it.freezer_batches(workspace_id,id,recipe_id,revision_id,frozen_day,portions)
    values($1,$2,$3,$4,$5,$6) on conflict do nothing`, [ws, id, recipeId, revision, day, portions]);
  if (!result.rowCount) return review('That batch already exists.');
  if (addPrepMeal) await db.query(`insert into fork_it.plan_entries(workspace_id,id,local_day,slot,kind,title,recipe_id,revision_id,servings)
    values($1,gen_random_uuid(),$2,$3,'recipe',$4,$5,$6,$7)`, [ws, day, slot, `Prep for freezer: ${title}`, recipeId, revision, quantity(portions)]);
  return done;
}

export async function applyPlanTool(db: Connection, ws: string, change: PlanningTool): Promise<CommandResult> {
  switch (change.type) {
    case 'prep-reminder-edit': {
      const note = change.note;
      const result = await db.query(`insert into fork_it.hidden_prep_reminders(workspace_id,meal_id,reminder_id)
        select p.workspace_id,p.id,$4 from fork_it.plan_entries p
        join fork_it.recipe_revisions v on (v.workspace_id,v.recipe_id,v.id)=(p.workspace_id,p.recipe_id,p.revision_id)
        where p.workspace_id=$1 and p.id=$2 and p.version=$3 and p.kind='recipe'
          and exists (select 1 from jsonb_array_elements(v.content->'prepReminders') as source(reminder)
                      where lower(source.reminder->>'id')=$4::uuid::text)
          and not exists (select 1 from fork_it.plan_entries n where n.workspace_id=$1 and n.id=$5::uuid)
        on conflict do nothing`, [ws, change.mealId, change.expectedVersion, change.reminderId, note?.id ?? null]);
      if (!result.rowCount) return review('The meal or its prep reminder changed. Open the reminder again before editing.');
      if (note) await db.query(`insert into fork_it.plan_entries(workspace_id,id,local_day,slot,kind,title)
        select workspace_id,$3,$4,slot,'note',$5 from fork_it.plan_entries where workspace_id=$1 and id=$2`,
      [ws, change.mealId, note.id, note.day, note.title]);
      return done;
    }
    case 'plan-copy-entry': {
      const result = await db.query(`insert into fork_it.plan_entries(workspace_id,id,local_day,slot,kind,title,recipe_id,revision_id,servings,ingredient)
        select p.workspace_id,$4,$5,$6,case when $7 then 'leftover' else p.kind end,p.title,p.recipe_id,p.revision_id,
          case when $7 then null else p.servings end,
          case when p.kind='ingredient' then p.ingredient || jsonb_build_object('id',$4::uuid) else p.ingredient end
        from fork_it.plan_entries p where p.workspace_id=$1 and p.id=$2 and p.version=$3
          and (case when $7 then p.kind in ('recipe','frozen') else ${copyableEntry} end)
        on conflict do nothing`, [ws, change.sourceId, change.expectedVersion, change.id, change.day, change.slot, change.asLeftover]);
      return result.rowCount ? done : review('The original meal changed or is unavailable. Open it again before copying.');
    }
    case 'plan-copy-week': {
      const dates = copyPlanDates(change.sourceStart, change.targetStart, change.sourceEnd);
      if (!dates) return review('Choose a valid source range and a different destination start date.');
      const filters = filterParameters(change);
      if ((change.sourceEnd || filters.some(Boolean)) && !change.previewFingerprint) return review('Preview these dates before copying.');
      if (change.previewFingerprint) {
        const preview = await loadCopyWeekPreview(db, ws, dates, change);
        if (preview.fingerprint !== change.previewFingerprint) return review('The source or destination changed. Preview the copy again.');
      }
      await db.query(`insert into fork_it.plan_entries(workspace_id,id,local_day,slot,kind,title,recipe_id,revision_id,servings,ingredient)
        select workspace_id,gen_random_uuid(),$3::date + (local_day - $2::date),slot,kind,title,recipe_id,revision_id,servings,ingredient
        from fork_it.plan_entries p where p.workspace_id=$1 and p.local_day between $2::date and $4::date and ${copyableEntry}
          and ($5::text[] is null or p.slot=any($5)) and ($6::text[] is null or p.kind=any($6))
        order by p.display_order`, [ws, dates.sourceStart, dates.targetStart, dates.sourceEnd, ...filters]);
      return done;
    }
    case 'plan-complete': {
      const result = await db.query(`update fork_it.plan_entries set completed=$4,version=version+1 where workspace_id=$1 and id=$2 and version=$3`, [ws, change.id, change.expectedVersion, change.completed]);
      return result.rowCount ? done : review('This meal changed on another device.');
    }
    case 'plan-bulk': {
      const { sourceStart, targetStart } = change;
      const sourceEnd = change.sourceEnd ?? addDays(sourceStart, 6);
      const range = matchingDateRange(sourceStart, sourceEnd, targetStart);
      if (!range) return review('Choose a valid source range and destination date.');
      if (range.overlaps) return review('Choose two date ranges that do not overlap.');
      const inSource = `p.local_day between $2::date and $5::date`;
      const affected = `(${inSource} or ($4 and p.local_day between $3::date and $6::date))
        and ($7::text[] is null or p.slot=any($7)) and ($8::text[] is null or p.kind=any($8))`;
      const newDay = `case when ${inSource} then p.local_day + ($3::date - $2::date) else p.local_day + ($2::date - $3::date) end`;
      const parameters = [ws, sourceStart, targetStart, change.action === 'swap', sourceEnd, range.targetEnd, ...filterParameters(change)];
      const { rows: [locked] } = await db.query<{ completed: boolean }>(`select p.completed from fork_it.plan_entries p
        left join fork_it.freezer_reservations r on (r.workspace_id,r.entry_id)=(p.workspace_id,p.id)
        left join fork_it.freezer_batches b on (b.workspace_id,b.id)=(r.workspace_id,r.batch_id)
        where p.workspace_id=$1 and p.kind='frozen' and ${affected} and (p.completed or (${newDay}) < b.frozen_day)
        order by p.completed desc limit 1`, parameters);
      if (locked) return review(locked.completed ? 'A completed freezer meal cannot be moved.' : 'A freezer meal cannot be moved to a date before its batch was frozen.');
      await db.query(`with moved as (
        update fork_it.plan_entries p set local_day=${newDay}, version=version+1
        where p.workspace_id=$1 and not exists (select 1 from fork_it.freezer_reservations r
          where (r.workspace_id,r.thaw_note_id)=(p.workspace_id,p.id)) and ${affected}
        returning p.id,p.local_day
      )
      update fork_it.plan_entries thaw set local_day=moved.local_day-1, version=thaw.version+1
      from moved join fork_it.freezer_reservations r on r.workspace_id=$1 and r.entry_id=moved.id
      where (thaw.workspace_id,thaw.id)=(r.workspace_id,r.thaw_note_id)`, parameters);
      return done;
    }
    case 'plan-bulk-servings': {
      if (!dateRangeLength(change.start, change.end)) return review('Choose a valid range of dates.');
      const preview = await loadBulkServingPreview(db, ws, change);
      if (preview.fingerprint !== change.previewFingerprint) return review('The plan changed. Preview the servings again.');
      const requested = new Set(change.mealIds);
      const selected = preview.meals.filter(({ id }) => requested.has(id));
      if (selected.length !== requested.size) return review('Choose meals from the current preview.');
      const updated = selected.filter(({ servings }) => compare(servings, change.servings) !== 0);
      if (!updated.length) return review('The selected meals already use these servings.');
      await db.query(`update fork_it.plan_entries set servings=$3,version=version+1
        where workspace_id=$1 and id=any($2::uuid[])`, [ws, updated.map(({ id }) => id), change.servings]);
      return done;
    }
    case 'plan-bulk-remove': {
      if (!dateRangeLength(change.start, change.end)) return review('Choose a valid range of dates.');
      const preview = await loadBulkRemovalPreview(db, ws, change);
      if (preview.fingerprint !== change.previewFingerprint) return review('The plan changed. Preview the removal again.');
      const requested = new Set(change.mealIds);
      const selected = preview.meals.filter(({ id }) => requested.has(id));
      if (selected.length !== requested.size) return review('Choose entries from the current preview.');
      await removePlannedEntries(db, ws, selected.map(({ id }) => id));
      return done;
    }
    case 'menu-save': {
      const end = change.end ?? addDays(change.start, 6);
      const days = dateRangeLength(change.start, end);
      if (!days) return review('Choose a valid range of dates for the menu.');
      const result = await db.query(`insert into fork_it.menus(workspace_id,id,name,day_count) values($1,$2,$3,$4) on conflict do nothing`,
        [ws, change.id, change.name, days]);
      if (!result.rowCount) return review('That menu already exists.');
      const filters = filterParameters(change);
      const entries = await db.query(`insert into fork_it.menu_entries(workspace_id,menu_id,day_offset,slot,kind,title,recipe_id,revision_id,servings,ingredient)
        select p.workspace_id,$2,p.local_day - $3::date,p.slot,p.kind,p.title,p.recipe_id,p.revision_id,p.servings,p.ingredient from fork_it.plan_entries p
        where p.workspace_id=$1 and p.local_day between $3::date and $4::date and ${copyableEntry}
          and ($5::text[] is null or p.slot=any($5)) and ($6::text[] is null or p.kind=any($6))
        order by p.display_order`, [ws, change.id, change.start, end, ...filters]);
      if (filters.some(Boolean) && !entries.rowCount) {
        await db.query('delete from fork_it.menus where workspace_id=$1 and id=$2', [ws, change.id]);
        return review('No planned entries match the menu filters.');
      }
      return done;
    }
    case 'menu-apply': {
      if (change.previewFingerprint) {
        const preview = await loadMenuPreview(db, ws, change.id, change.start);
        if (preview?.fingerprint !== change.previewFingerprint) return review('The menu or destination changed. Preview it again before applying.');
      } else {
        const { rows: [menu] } = await db.query<{ days: number }>(
          'select day_count as days from fork_it.menus where workspace_id=$1 and id=$2', [ws, change.id]);
        if (!menu) return review('This menu is empty or no longer available.');
        if (!dateRangeLength(change.start, addDays(change.start, menu.days - 1))) return review('Choose a destination that fits the menu dates.');
      }
      const result = await db.query(`insert into fork_it.plan_entries(workspace_id,id,local_day,slot,kind,title,recipe_id,revision_id,servings,ingredient)
        select workspace_id,gen_random_uuid(),$3::date+day_offset,slot,kind,title,recipe_id,revision_id,servings,ingredient
        from fork_it.menu_entries where workspace_id=$1 and menu_id=$2 order by display_order`, [ws, change.id, change.start]);
      return result.rowCount ? done : review('This menu is empty or no longer available.');
    }
    case 'menu-remove': {
      await db.query(`delete from fork_it.content_shares where workspace_id=$1 and item_id=$2 and kind='menu'`, [ws, change.id]);
      await db.query('delete from fork_it.menus where workspace_id=$1 and id=$2', [ws, change.id]);
      return done;
    }
    case 'freezer-prep': {
      const { rows: [recipe] } = await db.query<{ revision: string; title: string; servings: unknown }>(`select r.current_revision_id as revision,v.content->>'title' as title,v.content->'servings' as servings
        from fork_it.recipes r join fork_it.recipe_revisions v on (v.workspace_id,v.recipe_id,v.id)=(r.workspace_id,r.id,r.current_revision_id)
        where r.workspace_id=$1 and r.id=$2 and archived_at is null and r.private_to is null`, [ws, change.recipeId]);
      if (!recipe) return review('Choose an available recipe for this batch.');
      if (change.addPrepMeal && !recipe.servings) return review('Set the recipe yield before creating a scaled prep meal.');
      return saveFreezerBatch(db, ws, { ...change, revision: recipe.revision, title: recipe.title });
    }
    case 'freezer-prep-from-plan': {
      const { rows: [source] } = await db.query<{ recipeId: string; revision: string; title: string; hasYield: boolean; day: string; slot: MealSlot }>(
        `select p.recipe_id as "recipeId",p.revision_id as revision,v.content->>'title' as title,
          (v.content->>'servings') is not null as "hasYield",p.local_day::text as day,p.slot
        from fork_it.plan_entries p
        join fork_it.recipe_revisions v on (v.workspace_id,v.recipe_id,v.id)=(p.workspace_id,p.recipe_id,p.revision_id)
        join fork_it.recipes r on (r.workspace_id,r.id)=(p.workspace_id,p.recipe_id)
        where p.workspace_id=$1 and p.id=$2 and p.version=$3 and p.kind='recipe' and r.private_to is null`,
      [ws, change.sourceId, change.expectedVersion]);
      if (!source) return review('The planned meal changed or is unavailable. Open it again before adding freezer portions.');
      if (!source.hasYield) return review('Set the recipe yield and update the planned recipe version before adding freezer portions.');
      return saveFreezerBatch(db, ws, { ...source, id: change.id, portions: change.portions, addPrepMeal: true });
    }
    case 'freezer-plan': {
      const { rows: [batch] } = await db.query<{ recipe_id: string; revision_id: string; title: string; frozen_day: string; available: number }>(`select b.recipe_id,b.revision_id,b.frozen_day::text,v.content->>'title' as title,
          (b.portions - coalesce((select sum(r.portions) from fork_it.freezer_reservations r where (r.workspace_id,r.batch_id)=(b.workspace_id,b.id)),0))::int as available
        from fork_it.freezer_batches b join fork_it.recipe_revisions v on (v.workspace_id,v.recipe_id,v.id)=(b.workspace_id,b.recipe_id,b.revision_id)
        where b.workspace_id=$1 and b.id=$2 for update of b`, [ws, change.batchId]);
      if (!batch || batch.available < change.portions || change.day < batch.frozen_day) return review('This batch does not have enough portions available on that date.');
      const noteId = crypto.randomUUID();
      const result = await db.query(`insert into fork_it.plan_entries(workspace_id,id,local_day,slot,kind,title,recipe_id,revision_id,servings)
        values($1,$2,$3,$4,'frozen',$5,$6,$7,$8) on conflict do nothing`, [ws, change.id, change.day, change.slot, batch.title, batch.recipe_id, batch.revision_id, quantity(change.portions)]);
      if (!result.rowCount) return review('This freezer meal already exists.');
      await db.query(`insert into fork_it.plan_entries(workspace_id,id,local_day,slot,kind,title) values($1,$2,$3,'Dinner','note',$4)`, [ws, noteId, addDays(change.day, -1), `Thaw ${batch.title}`]);
      await db.query('insert into fork_it.freezer_reservations(workspace_id,batch_id,entry_id,thaw_note_id,portions) values($1,$2,$3,$4,$5)', [ws, change.batchId, change.id, noteId, change.portions]);
      return done;
    }
    case 'freezer-adjust': {
      const { rows: [batch] } = await db.query<{ reserved: number; portions: number }>(`select b.portions, coalesce((select sum(r.portions) from fork_it.freezer_reservations r
          where (r.workspace_id,r.batch_id)=(b.workspace_id,b.id)),0)::int as reserved
        from fork_it.freezer_batches b where b.workspace_id=$1 and b.id=$2 for update of b`, [ws, change.batchId]);
      if (!batch) return review('This freezer batch is unavailable.');
      if (change.expectedAvailable !== undefined && change.expectedAvailable !== batch.portions - batch.reserved) {
        return review('Available portions changed. Reopen this batch before adjusting stock.');
      }
      const total = batch.reserved + change.available;
      if (total > 10_000) return review('This adjustment exceeds the maximum batch size.');
      if (!total) await db.query('delete from fork_it.freezer_batches where workspace_id=$1 and id=$2', [ws, change.batchId]);
      else await db.query('update fork_it.freezer_batches set portions=$3 where workspace_id=$1 and id=$2', [ws, change.batchId, total]);
      return done;
    }
  }
}

export async function moveReminder(db: Connection, ws: string, id: string, day: string) {
  await db.query(`update fork_it.plan_entries p set local_day=$3, version=version+1 from fork_it.freezer_reservations r
    where r.workspace_id=$1 and r.entry_id=$2 and (p.workspace_id,p.id)=(r.workspace_id,r.thaw_note_id)`, [ws, id, addDays(day, -1)]);
}
