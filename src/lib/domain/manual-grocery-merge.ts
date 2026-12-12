import { projectGroceries } from './groceries.ts';
import { manualBatchLimit, type ManualItem } from './model.ts';

export function mergeManualItems(items: ManualItem[]): ManualItem | undefined {
  const [first] = items;
  if (items.length < 2 || items.length > manualBatchLimit || new Set(items.map(({ id }) => id)).size !== items.length
    || items.some(({ status }) => status !== first.status)) return;
  try {
    const groups = projectGroceries(items.map((item) => ({ ...item, source: item.id })));
    if (groups.length !== 1) return;
    const [{ amount, unit }] = groups;
    return { ...first, amount, unit, version: first.version + 1 };
  } catch (cause) {
    if (!(cause instanceof RangeError)) throw cause;
  }
}

export function selectedManualItems(manual: ManualItem[], selection: { id: string; expectedVersion: number }[]): ManualItem[] {
  const current = new Map(manual.map((item) => [item.id, item]));
  const items = selection.map(({ id, expectedVersion }) => {
    const item = current.get(id);
    return item?.version === expectedVersion ? item : undefined;
  });
  return items.every((item) => item !== undefined) ? items : [];
}
