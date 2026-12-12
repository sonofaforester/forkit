import type { Change } from '$lib/domain/commands';
import { applyGroceryIntent, unchecked } from '$lib/domain/groceries';
import { groceryRows, manualItem, type WorkspaceView } from '$lib/domain/model';

export function isOfflineChange(change: Change): boolean {
  return change.type === 'unit-display' || change.type === 'manual-add' || change.type === 'manual-state' || change.type === 'grocery-intent';
}

export function applyOffline(view: WorkspaceView, change: Change): WorkspaceView {
  if (change.type === 'unit-display') return { ...view, metricUnits: change.metric };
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
