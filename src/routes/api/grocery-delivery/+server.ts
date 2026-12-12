import { groceryStatus } from '$lib/domain/groceries';
import { groceryRows } from '$lib/domain/model';
import { transaction } from '$lib/server/database';
import { findWorkspace, loadWorkspace } from '$lib/server/workspace';
import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals, platform, request, url }) => {
  if (request.headers.get('origin') !== url.origin) error(403, 'This request must come from Fork It.');
  const user = await locals.getVerifiedUser();
  if (!user) error(401, 'Sign in to create a grocery delivery link.');
  const key = platform?.env.INSTACART_API_KEY ?? process.env.INSTACART_API_KEY;
  if (!key) error(503, 'Grocery delivery is not configured. You can still share or print the list.');
  const input = z.object({ workspace: z.uuid(), revision: z.number().int().nonnegative() }).safeParse(await request.json().catch(() => null));
  if (!input.success) error(400, 'Reload the grocery list and try again.');
  const view = await transaction(platform, async (db) => loadWorkspace(db, await findWorkspace(db, user.id, undefined, input.data.workspace), user.id));
  if (view.groceries.revision !== input.data.revision) error(409, 'Your grocery list changed. Reload it before creating a delivery link.');
  const items = groceryRows(view).flatMap((row) => {
    const state = groceryStatus(row, view.groceries.generatedState[row.key]);
    return state.status === 'checked' || state.status === 'skipped' ? [] : [{ name: row.name, amount: state.remaining, unit: row.unit }];
  });
  items.push(...view.groceries.manual.filter((row) => row.status === 'needed').map(({ name, amount, unit }) => ({ name, amount, unit })));
  if (!items.length) error(400, 'There are no unchecked items to send.');
  if (items.length > 100) error(400, 'Choose a shorter shopping date range before sending more than 100 items.');
  const supportedUnits = new Set(['tsp', 'tbsp', 'cup', 'ml', 'l', 'g', 'kg']);
  const line_items = items.map(({ name, amount, unit }) => ({ name,
    ...(amount && amount.numerator > 0 && supportedUnits.has(unit) ? { line_item_measurements: [{ quantity: amount.numerator / amount.denominator, unit }] } : {}) }));
  const response = await fetch('https://connect.instacart.com/idp/v1/products/products_link', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(7_000),
    headers: { Accept: 'application/json', Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Fork It groceries', link_type: 'shopping_list', expires_in: 1, line_items })
  }).catch(() => null);
  if (!response?.ok) error(502, 'Instacart could not create the shopping list. Try sharing the list instead.');
  const data = z.object({ products_link_url: z.url({ protocol: /^https$/, hostname: /^(?:[a-z0-9-]+\.)?instacart\.com$/ }) }).safeParse(await response.json().catch(() => null));
  if (!data.success) error(502, 'Instacart did not return a valid shopping link.');
  return json({ url: data.data.products_link_url });
};
