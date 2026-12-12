import { groupGroceryItems, remainingGroceries } from '$lib/domain/grocery-output';
import { groceryRows } from '$lib/domain/model';
import { transaction } from '$lib/server/database';
import { tokenHash } from '$lib/server/sharing';
import { loadAccountPreferences, loadGroceryView } from '$lib/server/workspace';
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params }) => {
  if (!/^[a-f0-9]{64}$/.test(params.token)) error(404, 'This grocery list is unavailable.');
  const hash = await tokenHash(params.token);
  return transaction(async (db) => {
    const { rows: [shared] } = await db.query<{ workspace_id: string; user_id: string }>(
      'select workspace_id,user_id from fork_it.grocery_shares where token_hash=$1', [hash]);
    if (!shared) error(404, 'This grocery list is unavailable.');
    const view = await loadGroceryView(db, shared.workspace_id);
    const { metricUnits } = await loadAccountPreferences(db, shared.user_id);
    return {
      start: view.groceries.start, end: view.groceries.end, metric: metricUnits,
      groups: groupGroceryItems(remainingGroceries(groceryRows(view), view.groceries), view.stores, view.groceries.defaultStoreId)
    };
  });
};
