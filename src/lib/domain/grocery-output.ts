import { displayGroceryAmount, groceryStatus, type GroceryRow } from './groceries.ts';
import { shoppingStores, type GroceryList, type Store } from './model.ts';
import type { Quantity } from './quantities.ts';

type GroceryItem = { name: string; amount: Quantity | null; unit: string };
type PlacedItem = GroceryItem & { storeId: string; aisle: string };
export type GroceryGroup = { name: string; aisles: { name: string; label: string; items: GroceryItem[] }[] };

export function remainingGroceries(generated: GroceryRow[], list: Pick<GroceryList, 'generatedState' | 'manual'>): PlacedItem[] {
  return [
    ...generated.flatMap((row) => {
      const status = groceryStatus(row, list.generatedState[row.key]);
      return status.status === 'needed' || status.status === 'partial' ? [{ ...row, amount: status.remaining }] : [];
    }),
    ...list.manual.filter((row) => row.status === 'needed')
  ];
}

export function groupGroceryItems(items: PlacedItem[], stores: Store[], defaultStoreId = ''): GroceryGroup[] {
  return shoppingStores(stores, defaultStoreId).map((store) => {
    const atStore = items.filter((item) => item.storeId === store.id);
    const aisles = [...store.aisles, ''].map((aisle) => ({
      name: aisle,
      label: aisle || (store.aisles.length ? 'No aisle assigned' : ''),
      items: atStore.filter((item) => (store.aisles.includes(item.aisle) ? item.aisle : '') === aisle)
        .map(({ name, amount, unit }) => ({ name, amount, unit }))
    })).filter(({ items }) => items.length);
    return { name: store.name, aisles };
  }).filter(({ aisles }) => aisles.length);
}

export function groceryItemLabel(item: GroceryItem, metric = false) {
  return [displayGroceryAmount(item.amount, item.unit, metric), item.name].filter(Boolean).join(' ');
}
