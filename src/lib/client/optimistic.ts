import type { Change, Command } from '$lib/domain/commands';
import { applyGroceryIntent, unchecked } from '$lib/domain/groceries';
import { mergeManualItems, selectedManualItems } from '$lib/domain/manual-grocery-merge';
import { currentGroceryDemand, currentGroceryIntent, currentGroceryKey, currentGroceryStates } from '$lib/domain/grocery-volume-state';
import { reviseGroceryItem } from '$lib/domain/grocery-item-overrides';
import { parseIngredient } from '$lib/domain/ingredients';
import { editManualItem, groceryRows, listContributions, manualItem, sameStaple, type PlanEntry, type WorkspaceView } from '$lib/domain/model';
import { prepReminderKey } from '$lib/domain/prep-reminders';

type PlanChange = Extract<Change, { type: 'plan-add' | 'plan-add-recipes' | 'plan-copy-entry' | 'plan-edit' | 'plan-remove' | 'plan-complete' }>;
type RecipeSave = Extract<Change, { type: 'recipe-save' }>;
type ManualChange = Extract<Change, { type: 'manual-add' | 'manual-edit' | 'manual-state' | 'manual-restore' }>;

function isPlanChange(change: Change): change is PlanChange {
  return change.type === 'plan-add' || change.type === 'plan-add-recipes' || change.type === 'plan-copy-entry'
    || change.type === 'plan-edit' || change.type === 'plan-remove' || change.type === 'plan-complete';
}

function isManualChange(change: Change): change is ManualChange {
  return change.type === 'manual-add' || change.type === 'manual-edit' || change.type === 'manual-state' || change.type === 'manual-restore';
}

export function canPlanOffline(entry: PlanEntry): boolean {
  return entry.kind !== 'frozen' && !(entry.kind === 'note' && entry.thawFor);
}

export function canCopyPlannedEntry(entry: PlanEntry, asLeftover: boolean): boolean {
  return asLeftover ? entry.kind === 'recipe' || entry.kind === 'frozen' : canPlanOffline(entry);
}

export function isOfflineChange(view: WorkspaceView, change: Change): boolean {
  if (isPlanChange(change)) {
    if (change.type === 'plan-add' || change.type === 'plan-add-recipes' || change.type === 'plan-copy-entry') return true;
    const entry = view.plan.find(({ id }) => id === change.id);
    return !!entry && canPlanOffline(entry);
  }
  return (change.type === 'recipe-save' && !!change.revisionId) || change.type === 'unit-display' || change.type === 'week-start'
    || change.type === 'recipe-queue' || change.type === 'planner-display'
    || change.type === 'meal-slot-color' || change.type === 'meal-slot-color-reset' || change.type === 'prep-reminder-edit'
    || isManualChange(change) || change.type === 'manual-add-batch' || change.type === 'manual-merge' || change.type === 'grocery-intent' || change.type === 'grocery-bulk' || change.type === 'grocery-item-edit'
    || change.type === 'staple-copy' || change.type === 'staple-bulk' || change.type === 'list-reset';
}

function applyRecipeOffline(view: WorkspaceView, change: RecipeSave): WorkspaceView {
  const current = view.recipes.find(({ id }) => id === change.id);
  if (!change.revisionId || (current?.revisionId ?? null) !== change.expectedRevision) return view;
  const recipe = {
    ...current, ...change.content,
    totalMinutes: change.content.totalMinutes === undefined ? current?.totalMinutes : change.content.totalMinutes,
    categories: change.content.categories ?? current?.categories,
    id: change.id, revisionId: change.revisionId, labels: [...new Set(change.labels)], queued: current?.queued ?? false,
    personalNotes: change.personalNotes, onlyMe: current?.onlyMe ?? !!change.initiallyPrivate,
    rating: current ? current.rating : change.initialRating ?? null
  };
  return { ...view, recipes: current ? view.recipes.map((item) => item.id === current.id ? recipe : item) : [...view.recipes, recipe] };
}

function chosenRecipe(view: WorkspaceView, id: string | undefined, revisionId: string | undefined) {
  const recipe = view.recipes.find((item) => item.id === id && !item.onlyMe && (!revisionId || item.revisionId === revisionId));
  if (!recipe) return;
  const { id: recipeId, revisionId: selectedRevision, labels, queued, personalNotes, rating, lastPlanned, timesPlanned, onlyMe, ...content } = recipe;
  return { recipeId, revisionId: selectedRevision, recipe: content };
}

function addEntry(view: WorkspaceView, change: Extract<PlanChange, { type: 'plan-add' }>): PlanEntry | undefined {
  const base = { id: change.id, day: change.day, slot: change.slot, version: 0, completed: false };
  if (change.kind === 'recipe' || change.kind === 'leftover') {
    const chosen = chosenRecipe(view, change.recipeId, change.recipeRevisionId);
    if (!chosen || (change.kind === 'recipe' && change.servings && !chosen.recipe.servings)) return;
    return { ...base, kind: change.kind, title: chosen.recipe.title, ...chosen,
      servings: change.kind === 'recipe' ? change.servings ?? chosen.recipe.servings : null };
  }
  const title = change.title?.trim();
  if (!title) return;
  return change.kind === 'ingredient'
    ? { ...base, kind: 'ingredient', title, ingredient: parseIngredient(title, '', change.id) }
    : { ...base, kind: 'note', title };
}

function applyPlanOffline(view: WorkspaceView, change: PlanChange): WorkspaceView {
  if (change.type === 'plan-add-recipes') {
    const existing = new Set(view.plan.map(({ id }) => id));
    const additions: PlanEntry[] = [];
    for (const item of change.items) {
      if (existing.has(item.id)) return view;
      const addition = addEntry(view, { ...item, type: 'plan-add', kind: 'recipe', day: change.day });
      if (!addition) return view;
      additions.push(addition);
      existing.add(item.id);
    }
    return { ...view, plan: [...view.plan, ...additions].sort((a, b) => a.day.localeCompare(b.day)) };
  }
  const current = view.plan.find(({ id }) => id === change.id);
  if (change.type === 'plan-add') {
    const added = !current && addEntry(view, change);
    return added ? { ...view, plan: [...view.plan, added].sort((a, b) => a.day.localeCompare(b.day)) } : view;
  }
  if (change.type === 'plan-copy-entry') {
    const source = view.plan.find(({ id }) => id === change.sourceId);
    if (current || !source || source.version !== change.expectedVersion || !canCopyPlannedEntry(source, change.asLeftover)) return view;
    const base = { id: change.id, day: change.day, slot: change.slot, title: source.title, version: 0, completed: false };
    let addition: PlanEntry = { ...source, ...base };
    if (change.asLeftover && (source.kind === 'recipe' || source.kind === 'frozen')) addition = { ...source, ...base, kind: 'leftover', servings: null };
    if (source.kind === 'ingredient') addition = { ...base, kind: 'ingredient', ingredient: { ...source.ingredient, id: change.id } };
    return { ...view, plan: [...view.plan, addition].sort((a, b) => a.day.localeCompare(b.day)) };
  }
  if (!current || current.version !== change.expectedVersion || !canPlanOffline(current)) return view;
  if (change.type === 'plan-remove') return { ...view, plan: view.plan.filter(({ id }) => id !== change.id) };
  let next: PlanEntry = { ...current, version: current.version + 1 };
  if (change.type === 'plan-complete') next.completed = change.completed;
  else {
    next = { ...next, day: change.day, slot: change.slot };
    if (next.kind === 'note' || next.kind === 'ingredient') {
      next.title = change.title?.trim() || next.title;
      if (next.kind === 'ingredient') next.ingredient = parseIngredient(next.title, '', next.id);
    } else {
      if (change.useLatestRecipe) {
        const chosen = chosenRecipe(view, next.recipeId, change.recipeRevisionId);
        if (!chosen) return view;
        next = { ...next, ...chosen, title: chosen.recipe.title };
      }
      if (next.kind === 'recipe' && change.servings !== undefined) next.servings = change.servings;
      if (next.kind === 'recipe' && next.servings && !next.recipe.servings) return view;
    }
  }
  return { ...view, plan: view.plan.map((entry) => entry.id === change.id ? next : entry).sort((a, b) => a.day.localeCompare(b.day)) };
}

export function pendingDependencies(view: WorkspaceView, pending: Command[], change: Change): string[] {
  if (!pending.length) return [];
  if (isManualChange(change) || change.type === 'manual-merge') {
    const itemIds = change.type === 'manual-merge' ? change.items.map(({ id }) => id) : [change.id];
    const related = itemIds.flatMap((itemId) => {
      const previous = pending.findLast(({ change: edit }) => {
        if (!('listId' in edit) || edit.listId !== change.listId) return false;
        if (isManualChange(edit)) return edit.id === itemId;
        if (edit.type === 'manual-add-batch' || edit.type === 'manual-merge') return edit.items.some(({ id }) => id === itemId);
        return edit.type === 'staple-copy' && edit.items.some(({ copyId }) => copyId === itemId);
      });
      return previous ? [previous.operationId] : [];
    });
    return [...new Set(related)];
  }
  if (change.type === 'plan-add-recipes') {
    const revisions = new Set(change.items.map(({ recipeRevisionId }) => recipeRevisionId));
    return pending.filter(({ change: edit }) => edit.type === 'recipe-save' && !!edit.revisionId && revisions.has(edit.revisionId))
      .map(({ operationId }) => operationId);
  }
  if (change.type === 'recipe-queue') {
    const creation = pending.find(({ change: edit }) => edit.type === 'recipe-save' && edit.id === change.id && edit.expectedRevision === null);
    return creation ? [creation.operationId] : [];
  }
  const selectedRevision = change.type === 'recipe-save' ? change.expectedRevision
    : change.type === 'plan-add' || (change.type === 'plan-edit' && change.useLatestRecipe) ? change.recipeRevisionId : undefined;
  const recipeChange = selectedRevision ? pending.find(({ change: edit }) => edit.type === 'recipe-save' && edit.revisionId === selectedRevision) : undefined;
  if (change.type === 'recipe-save') return recipeChange ? [recipeChange.operationId] : [];
  if (isPlanChange(change) || change.type === 'prep-reminder-edit') {
    const relatedId = change.type === 'prep-reminder-edit' ? change.mealId : change.type === 'plan-copy-entry' ? change.sourceId : change.id;
    const previous = pending.findLast(({ change: edit }) => {
      if (edit.type === 'prep-reminder-edit') return edit.note?.id === relatedId;
      return isPlanChange(edit) && (edit.type === 'plan-add-recipes' ? edit.items.some(({ id }) => id === relatedId) : edit.id === relatedId);
    });
    return [recipeChange, previous].flatMap((command) => command ? [command.operationId] : []);
  }
  if (change.type !== 'grocery-intent' && change.type !== 'grocery-item-edit') return [];
  // Retain the edits that changed this row's demand so a rejected plan edit cannot
  // turn a check-off against the optimistic amount into a purchase on the old plan.
  const rowKey = currentGroceryKey(change.rowKey);
  const signature = (snapshot: WorkspaceView) => {
    const row = groceryRows(snapshot).find(({ key }) => key === rowKey);
    return row && JSON.stringify([row.demandSignature, row.name, snapshot.groceries.generatedState[row.key]?.version]);
  };
  const dependencies: string[] = [];
  let signatureBefore = signature(view);
  for (const command of pending) {
    if (command.change.type === 'recipe-save') {
      view = applyRecipeOffline(view, command.change);
      continue;
    }
    if (!isPlanChange(command.change) && command.change.type !== 'grocery-item-edit') continue;
    view = applyOffline(view, command.change);
    const nextSignature = signature(view);
    if (nextSignature !== signatureBefore) dependencies.push(command.operationId);
    signatureBefore = nextSignature;
  }
  const previous = pending.findLast(({ change: edit }) => edit.type === 'grocery-intent' && edit.listId === change.listId
    && edit.rangeRevision === change.rangeRevision && currentGroceryKey(edit.rowKey) === rowKey);
  if (previous) dependencies.push(previous.operationId);
  return dependencies;
}

function applyManualOffline(view: WorkspaceView, change: ManualChange): WorkspaceView {
  const groceries = view.groceries;
  if (change.listId !== groceries.id) return view;
  const found = groceries.manual.find((item) => item.id === change.id);
  if (change.type === 'manual-add') {
    if (found || groceries.lastRemovedManual?.id === change.id) return view;
    return { ...view, groceries: { ...groceries, manual: [...groceries.manual, manualItem(change.id, change.input, change.storeId, change.aisle)] } };
  }
  if (change.type === 'manual-restore') {
    const removed = groceries.lastRemovedManual;
    if (found || removed?.id !== change.id || removed.version !== change.expectedVersion) return view;
    return { ...view, groceries: { ...groceries, lastRemovedManual: undefined, manual: [...groceries.manual, { ...removed, version: removed.version + 1 }] } };
  }
  if (!found || found.version !== change.expectedVersion) return view;
  const status = change.type === 'manual-state' ? change.status : found.status;
  if (status === 'removed') {
    const lastRemovedManual = { ...found, version: found.version + 1 };
    return { ...view, groceries: { ...groceries, lastRemovedManual, manual: groceries.manual.filter((item) => item.id !== change.id) } };
  }
  const next = change.type === 'manual-edit' ? editManualItem(found, change.storeId, change.aisle, change.input)
    : { ...found, status, version: found.version + 1 };
  return { ...view, groceries: { ...groceries, manual: groceries.manual.map((item) => item.id === next.id ? next : item) } };
}

export function applyOffline(view: WorkspaceView, change: Change): WorkspaceView {
  if (change.type === 'unit-display') return { ...view, metricUnits: change.metric };
  if (change.type === 'week-start') return { ...view, weekStartsOn: change.day };
  if (change.type === 'planner-display') return { ...view, plannerDisplay: { ...view.plannerDisplay, [change.setting]: change.enabled } };
  if (change.type === 'meal-slot-color-reset') return { ...view, mealSlotColors: {} };
  if (change.type === 'meal-slot-color') {
    const colors = { ...view.mealSlotColors };
    if (change.color) colors[change.slot] = change.color;
    else delete colors[change.slot];
    return { ...view, mealSlotColors: colors };
  }
  if (change.type === 'recipe-save') return applyRecipeOffline(view, change);
  if (change.type === 'recipe-queue') {
    return { ...view, recipes: view.recipes.map((recipe) => recipe.id === change.id ? { ...recipe, queued: change.queued } : recipe) };
  }
  if (change.type === 'prep-reminder-edit') {
    const meal = view.plan.find(({ id }) => id === change.mealId);
    const note = change.note;
    const key = prepReminderKey(change.mealId, change.reminderId);
    const hidden = view.hiddenPrepReminders ?? [];
    if (!meal || meal.kind !== 'recipe' || meal.version !== change.expectedVersion || hidden.includes(key)
      || !meal.recipe.prepReminders?.some(({ id }) => prepReminderKey(meal.id, id) === key)
      || (note && view.plan.some(({ id }) => id === note.id))) return view;
    const plan = note ? [...view.plan, { ...note, kind: 'note' as const, slot: meal.slot, completed: false, version: 0 }]
      .sort((a, b) => a.day.localeCompare(b.day)) : view.plan;
    return { ...view, plan, hiddenPrepReminders: [...hidden, key] };
  }
  if (isPlanChange(change)) return applyPlanOffline(view, change);
  if (isManualChange(change)) return applyManualOffline(view, change);
  const groceries = view.groceries;
  if (change.type === 'manual-merge' && change.listId === groceries.id) {
    const items = selectedManualItems(groceries.manual, change.items);
    const merged = mergeManualItems(items);
    if (!merged) return view;
    const absorbed = new Set(items.slice(1).map(({ id }) => id));
    const manual = groceries.manual.filter(({ id }) => !absorbed.has(id)).map((item) => item.id === merged.id ? merged : item);
    return { ...view, groceries: { ...groceries, manual } };
  }
  if (change.type === 'manual-add-batch' && change.listId === groceries.id) {
    const existing = new Set(groceries.manual.map(({ id }) => id));
    if (change.items.some(({ id }) => existing.has(id) || groceries.lastRemovedManual?.id === id)) return view;
    const items = change.items.map(({ id, input, storeId, aisle }) => manualItem(id, input, storeId, aisle));
    return { ...view, groceries: { ...groceries, manual: [...groceries.manual, ...items] } };
  }
  if (change.type === 'staple-copy' && change.listId === groceries.id) {
    const current = new Map(view.staples.map((item) => [item.id, item]));
    const existing = new Set(groceries.manual.map(({ id }) => id));
    if (change.items.some((item) => !sameStaple(current.get(item.id), item) || existing.has(item.copyId))) return view;
    const copies = change.items.map((item) => manualItem(item.copyId, item.name, change.destination?.storeId ?? item.storeId, change.destination?.aisle ?? item.aisle));
    return { ...view, groceries: { ...groceries, manual: [...groceries.manual, ...copies] } };
  }
  if (change.type === 'grocery-item-edit' && change.listId === groceries.id && change.rangeRevision === groceries.rangeRevision) {
    const raw = listContributions(view.plan, groceries.start, groceries.end, view.preferences, view.placements, groceries.defaultStoreId);
    const demandSignature = currentGroceryDemand(change.rowKey, change.demandSignature);
    const revised = demandSignature && reviseGroceryItem(raw, groceries.itemOverrides ?? {}, currentGroceryStates(groceries.generatedState),
      { ...change, rowKey: currentGroceryKey(change.rowKey), demandSignature }, change.edit);
    if (revised) return { ...view, groceries: { ...groceries, itemOverrides: revised.overrides,
      generatedState: { ...groceries.generatedState, ...Object.fromEntries(revised.states) } } };
  }
  if (change.type === 'grocery-intent' && change.listId === groceries.id && change.rangeRevision === groceries.rangeRevision) {
    const rowKey = currentGroceryKey(change.rowKey);
    const intent = currentGroceryIntent(change.rowKey, change.intent);
    const row = groceryRows(view).find((item) => item.key === rowKey);
    const states = currentGroceryStates(groceries.generatedState);
    const result = intent && applyGroceryIntent(row, states[rowKey] ?? unchecked, intent);
    if (result) return { ...view, groceries: { ...groceries, generatedState: { ...states, [rowKey]: result } } };
  }
  return view;
}
