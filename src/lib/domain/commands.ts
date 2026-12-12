import { z } from 'zod';
import { slots } from './model';

const id = z.uuid();
const text = z.string().trim().max(8_000);
const name = z.string().trim().min(1).max(250);
const day = z.iso.date();
const version = z.number().int().nonnegative().max(2_147_483_646);
const amount = z.object({ numerator: z.number().int().min(1).max(100_000_000), denominator: z.number().int().min(1).max(1_000_000) });
const densitySafeAmount = z.object({ numerator: z.number().int().positive(), denominator: z.number().int().positive() });
const slot = z.enum(slots);
const store = z.union([id, z.literal('')]);
const webUrl = z.union([z.url({ protocol: /^https?$/ }), z.literal('')]);
const ingredient = z.object({ id, original: name, name, section: z.string().max(250), amount: amount.nullable(), unit: z.string().max(60) });

export const recipeContent = z.object({
  title: name, description: text, sourceUrl: webUrl, imageUrl: webUrl,
  servings: amount.nullable(), yieldText: z.string().max(250),
  prepMinutes: z.number().int().nonnegative().max(10_080).nullable(),
  cookMinutes: z.number().int().nonnegative().max(10_080).nullable(),
  ingredients: z.array(ingredient).max(250), steps: z.array(text).max(200), prepNotes: text
});

export const commandSchema = z.object({
  operationId: id,
  change: z.discriminatedUnion('type', [
    z.object({ type: z.literal('recipe-save'), id, expectedRevision: id.nullable(), content: recipeContent, labels: z.array(name).max(30), personalNotes: text }),
    z.object({ type: z.literal('recipe-archive'), id, expectedRevision: id }),
    z.object({ type: z.literal('recipe-queue'), id, queued: z.boolean() }),
    z.object({ type: z.literal('plan-add'), id, day, slot, kind: z.enum(['recipe', 'leftover', 'note', 'ingredient']), recipeId: id.optional(), title: name.optional(), servings: amount.nullable().optional() }),
    z.object({ type: z.literal('plan-edit'), id, day, slot, expectedVersion: version, servings: amount.nullable().optional(), useLatestRecipe: z.boolean().optional() }),
    z.object({ type: z.literal('plan-remove'), id, expectedVersion: version }),
    z.object({ type: z.literal('plan-copy-week'), sourceStart: day, targetStart: day }),
    z.object({ type: z.literal('plan-complete'), id, expectedVersion: version, completed: z.boolean() }),
    z.object({ type: z.literal('plan-bulk'), sourceStart: day, targetStart: day, action: z.enum(['move', 'swap']) }),
    z.object({ type: z.literal('menu-save'), id, name, start: day }),
    z.object({ type: z.literal('menu-apply'), id, start: day }),
    z.object({ type: z.literal('menu-remove'), id }),
    z.object({ type: z.literal('freezer-prep'), id, recipeId: id, day, slot, portions: z.number().int().min(1).max(1000), addPrepMeal: z.boolean() }),
    z.object({ type: z.literal('freezer-plan'), id, batchId: id, day, slot, portions: z.number().int().min(1).max(1000) }),
    z.object({ type: z.literal('list-range'), start: day, end: day }),
    z.object({ type: z.literal('grocery-intent'), listId: id, rangeRevision: version, rowKey: z.string().min(1).max(1_000), intent: z.object({ action: z.enum(['check', 'uncheck', 'skip']), version, sourceSignature: z.string().max(32_000), demandSignature: z.string().max(64_000), amount: densitySafeAmount.nullable() }) }),
    z.object({ type: z.literal('manual-add'), listId: id, id, input: name, storeId: store, aisle: z.string().max(100) }),
    z.object({ type: z.literal('manual-state'), listId: id, id, expectedVersion: version, status: z.enum(['needed', 'checked', 'skipped', 'removed']) }),
    z.object({ type: z.literal('staple-add'), id, name, storeId: store, aisle: z.string().max(100) }),
    z.object({ type: z.literal('staple-remove'), id }),
    z.object({ type: z.literal('store-save'), id, name, aisles: z.array(z.string().trim().min(1).max(100)).max(40) }),
    z.object({ type: z.literal('preference-save'), ingredient: name, storeId: id, aisle: z.string().max(100) })
  ])
});

export type Command = z.infer<typeof commandSchema>;
export type Change = Command['change'];
export type CommandResult = { status: 'applied' | 'review'; message?: string };
