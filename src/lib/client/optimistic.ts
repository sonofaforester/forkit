import type { Change, Command } from '$lib/domain/commands';
import { applyGroceryIntent, unchecked } from '$lib/domain/groceries';
import { parseIngredient } from '$lib/domain/ingredients';
import { groceryRows, manualItem, type PlanEntry, type WorkspaceView } from '$lib/domain/model';

type PlanChange = Extract<Change, { type: 'plan-add' | 'plan-edit' | 'plan-remove' | 'plan-complete' }>;

function isPlanChange(change: Change): change is PlanChange {
  return change.type === 'plan-add' || change.type === 'plan-edit' || change.type === 'plan-remove' || change.type === 'plan-complete';
}

export function canPlanOffline(entry: PlanEntry): boolean {
  return entry.kind !== 'frozen' && !(entry.kind === 'note' && entry.thawFor);
}

export function isOfflineChange(view: WorkspaceView, change: Change): boolean {
  if (isPlanChange(change)) {
    if (change.type === 'plan-add') return true;
    const entry = view.plan.find(({ id }) => id === change.id);
    return !!entry && canPlanOffline(entry);
  }
  return change.type === 'unit-display' || change.type === 'manual-add' || change.type === 'manual-state' || change.type === 'grocery-intent';
}

function chosenRecipe(view: WorkspaceView, id: string | undefined, revisionId: string | undefined) {
  const recipe = view.recipes.find((item) => item.id === id && !item.onlyMe && (!revisionId || item.revisionId === revisionId));
  if (!recipe) return;
  const { id: recipeId, revisionId: selectedRevision, labels, queued, personalNotes, rating, lastPlanned, onlyMe, ...content } = recipe;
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
  const current = view.plan.find(({ id }) => id === change.id);
  if (change.type === 'plan-add') {
    const added = !current && addEntry(view, change);
    return added ? { ...view, plan: [...view.plan, added].sort((a, b) => a.day.localeCompare(b.day)) } : view;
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
  if (isPlanChange(change)) {
    const previous = pending.findLast(({ change: edit }) => isPlanChange(edit) && edit.id === change.id);
    return previous ? [previous.operationId] : [];
  }
  if (change.type !== 'grocery-intent') return [];
  // Retain the edits that changed this row's demand so a rejected plan edit cannot
  // turn a check-off against the optimistic amount into a purchase on the old plan.
  const signature = (snapshot: WorkspaceView) => groceryRows(snapshot).find(({ key }) => key === change.rowKey)?.demandSignature;
  const dependencies: string[] = [];
  let signatureBefore = signature(view);
  for (const command of pending) {
    if (!isPlanChange(command.change)) continue;
    view = applyPlanOffline(view, command.change);
    const nextSignature = signature(view);
    if (nextSignature !== signatureBefore) dependencies.push(command.operationId);
    signatureBefore = nextSignature;
  }
  const previous = pending.findLast(({ change: edit }) => edit.type === 'grocery-intent' && edit.listId === change.listId
    && edit.rangeRevision === change.rangeRevision && edit.rowKey === change.rowKey);
  if (previous) dependencies.push(previous.operationId);
  return dependencies;
}

export function applyOffline(view: WorkspaceView, change: Change): WorkspaceView {
  if (change.type === 'unit-display') return { ...view, metricUnits: change.metric };
  if (isPlanChange(change)) return applyPlanOffline(view, change);
  const groceries = view.groceries;
  if (change.type === 'manual-add' && change.listId === groceries.id && !groceries.manual.some((item) => item.id === change.id)) {
    return { ...view, groceries: { ...groceries, manual: [...groceries.manual, manualItem(change.id, change.input, change.storeId, change.aisle)] } };
  }
  if (change.type === 'manual-state' && change.listId === groceries.id) {
    const found = groceries.manual.find((item) => item.id === change.id);
    if (!found || found.version !== change.expectedVersion) return view;
    const status = change.status;
    const manual = status === 'removed'
      ? groceries.manual.filter((item) => item.id !== change.id)
      : groceries.manual.map((item) => item.id === change.id ? { ...item, status, version: item.version + 1 } : item);
    return { ...view, groceries: { ...groceries, manual } };
  }
  if (change.type === 'grocery-intent' && change.listId === groceries.id && change.rangeRevision === groceries.rangeRevision) {
    const row = groceryRows(view).find((item) => item.key === change.rowKey);
    const result = applyGroceryIntent(row, groceries.generatedState[change.rowKey] ?? unchecked, change.intent);
    if (result) return { ...view, groceries: { ...groceries, generatedState: { ...groceries.generatedState, [change.rowKey]: result } } };
  }
  return view;
}
