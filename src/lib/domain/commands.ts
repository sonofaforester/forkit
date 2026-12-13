import { z } from 'zod';
import { ingredientCountLimits, lastPlannedMonthMinimums, manualBatchLimit, planningCountMinimums, planEntryKinds, recipeSorts } from './model.ts';
import { mealColors } from './meal-colors.ts';
import { categoryFields, categoryLengthLimit } from './recipe-categories.ts';
import { maxPrepDays } from './prep-reminders.ts';
import { nutrientKeys } from './nutrition.ts';
import { plannerDisplaySettings } from './planner-display.ts';

const id = z.uuid();
const text = z.string().trim().max(8_000);
const name = z.string().trim().min(1).max(250);
const day = z.iso.date();
const version = z.number().int().nonnegative().max(2_147_483_646);
const previewFingerprint = z.string().regex(/^[a-f0-9]{64}$/).optional();
export const amount = z.object({ numerator: z.number().int().min(1).max(100_000_000), denominator: z.number().int().min(1).max(1_000_000) });
const densitySafeAmount = z.object({ numerator: z.number().int().positive(), denominator: z.number().int().positive() });
const slot = z.string().trim().min(1).max(40);
export const planEntryScope = z.object({ slotNames: z.array(slot).optional(), entryKinds: z.array(z.enum(planEntryKinds)).optional() });
export const bulkPlanRange = z.object({ start: day, end: day, slot: slot.optional() });
export const bulkRemovalRange = bulkPlanRange.extend({ kind: z.enum(planEntryKinds).optional() });
const store = z.union([id, z.literal('')]);
const aisleNames = z.array(z.string().trim().min(1).max(100)).max(40);
const stapleFields = { name, storeId: store, aisle: z.string().max(100) };
const stapleSelection = z.object({ id, ...stapleFields });
const groceryDestination = z.object({ storeId: store, aisle: z.string().max(100) });
const groceryRowKey = z.string().min(1).max(1_000);
const webUrl = z.union([z.url({ protocol: /^https?$/ }), z.literal('')]);
const recipeImage = z.union([webUrl, z.string().regex(/^\/api\/recipe-photo\?workspace=[a-f0-9-]{36}&id=[a-f0-9-]{36}$/i)]);
const ingredient = z.object({ id, original: name, name, section: z.string().max(250), amount: amount.nullable(), unit: z.string().max(60) });
const nutrients = z.object({ calories: z.number().nonnegative().max(100_000), protein: z.number().nonnegative().max(10_000), carbs: z.number().nonnegative().max(10_000), fat: z.number().nonnegative().max(10_000) });
const durationFilter = z.number().int().min(0).max(20_160).optional();
const nutritionBound = z.number().nonnegative().optional();
const nutritionRange = z.object({ min: nutritionBound, max: nutritionBound })
  .refine(({ min, max }) => min === undefined || max === undefined || min <= max, 'Choose a maximum at or above the minimum.');
const recipeCategories = z.partialRecord(z.enum(categoryFields), z.string().trim().min(1).max(categoryLengthLimit)).optional();
const recipeFilters = z.object({
  query: z.string().max(250), label: z.string().max(250), queued: z.boolean(), includes: z.string().max(250), excludes: z.string().max(250),
  minimumRating: z.number().int().min(0).max(5), neverPlanned: z.boolean(), sort: z.enum(recipeSorts).optional(),
  minimumTimesPlanned: z.literal(planningCountMinimums).optional(), lastPlannedMonthsAgo: z.literal(lastPlannedMonthMinimums).optional(),
  hideRecentlyPlanned: z.boolean().optional(), categories: recipeCategories,
  categorySelections: z.partialRecord(z.enum(categoryFields), z.array(z.string().trim().min(1).max(categoryLengthLimit)).max(30)).optional(),
  labels: z.array(name).max(30).optional(), includesAny: z.string().max(250).optional(),
  minimumMinutes: durationFilter, maximumMinutes: durationFilter, maximumPrepMinutes: durationFilter,
  maximumIngredients: z.literal(ingredientCountLimits).optional(), nutrition: z.partialRecord(z.enum(nutrientKeys), nutritionRange).optional()
}).refine(({ minimumMinutes, maximumMinutes }) => minimumMinutes === undefined || maximumMinutes === undefined || minimumMinutes <= maximumMinutes,
  'Choose a maximum total time at or above the minimum.');
export const recipeLabels = z.array(name).max(30);

export const recipeContent = z.object({
  title: name, description: text, sourceUrl: webUrl, imageUrl: recipeImage,
  servings: amount.nullable(), yieldText: z.string().max(250),
  prepMinutes: z.number().int().nonnegative().max(10_080).nullable(),
  cookMinutes: z.number().int().nonnegative().max(10_080).nullable(),
  totalMinutes: z.number().int().nonnegative().max(20_160).nullable().optional(),
  ingredients: z.array(ingredient).max(250), steps: z.array(text).max(200), prepNotes: text,
  prepReminders: z.array(z.object({ id, text: name, daysBefore: z.number().int().min(0).max(maxPrepDays) }))
    .refine((items) => new Set(items.map(({ id }) => id.toLowerCase())).size === items.length, 'Give each prep reminder a distinct identifier.').optional(),
  nutrition: nutrients.extend({ source: name }).nullable().optional(), categories: recipeCategories
});

export const commandSchema = z.object({
  operationId: id,
  workspaceId: id.optional(),
  after: z.array(id).optional(),
  change: z.discriminatedUnion('type', [
    z.object({ type: z.literal('unit-display'), metric: z.boolean() }),
    z.object({ type: z.literal('week-start'), day: z.number().int().min(0).max(6) }),
    z.object({ type: z.literal('planner-display'), setting: z.enum(plannerDisplaySettings), enabled: z.boolean() }),
    z.object({ type: z.literal('recipe-save'), id, expectedRevision: id.nullable(), revisionId: id.optional(), content: recipeContent, labels: recipeLabels, personalNotes: text,
      initialRating: z.number().int().min(1).max(5).nullable().optional(), initiallyPrivate: z.boolean().optional() }),
    z.object({ type: z.literal('recipe-restore'), id, expectedRevision: id, sourceRevision: id }),
    z.object({ type: z.literal('recipe-archive'), id, expectedRevision: id }),
    z.object({ type: z.literal('recipe-unarchive'), id, expectedRevision: id, archivedAt: z.iso.datetime() }),
    z.object({ type: z.literal('recipe-queue'), id, queued: z.boolean() }),
    z.object({ type: z.literal('recipe-queue-clear'), ids: z.array(id).min(1), planned: z.object({ start: day, end: day }).nullable() }),
    z.object({ type: z.literal('recipe-rate'), id, rating: z.number().int().min(1).max(5).nullable() }),
    z.object({ type: z.literal('recipe-privacy'), id, onlyMe: z.boolean() }),
    z.object({ type: z.literal('search-save'), id, name, filters: recipeFilters }),
    z.object({ type: z.literal('search-remove'), id }),
    z.object({ type: z.literal('meal-slot-add'), name: slot }),
    z.object({ type: z.literal('meal-slot-color'), slot, color: z.enum(Object.values(mealColors)).nullable() }),
    z.object({ type: z.literal('meal-slot-color-reset') }),
    z.object({ type: z.literal('plan-add'), id, day, slot, kind: z.enum(['recipe', 'leftover', 'note', 'ingredient']), recipeId: id.optional(), recipeRevisionId: id.optional(), title: name.optional(), servings: amount.nullable().optional() }),
    z.object({ type: z.literal('plan-add-recipes'), day,
      items: z.array(z.object({ id, slot, recipeId: id, recipeRevisionId: id, servings: amount.nullable().optional() })).min(1) }),
    z.object({ type: z.literal('plan-edit'), id, day, slot, expectedVersion: version, servings: amount.nullable().optional(), title: name.optional(), useLatestRecipe: z.boolean().optional(), recipeRevisionId: id.optional() }),
    z.object({ type: z.literal('plan-copy-entry'), id, sourceId: id, expectedVersion: version, day, slot, asLeftover: z.boolean() }),
    z.object({ type: z.literal('prep-reminder-edit'), mealId: id, reminderId: id, expectedVersion: version,
      note: z.object({ id, day, title: name }).nullable() }),
    z.object({ type: z.literal('plan-remove'), id, expectedVersion: version }),
    planEntryScope.extend({ type: z.literal('plan-copy-week'), sourceStart: day, sourceEnd: day.optional(), targetStart: day, previewFingerprint }),
    z.object({ type: z.literal('plan-complete'), id, expectedVersion: version, completed: z.boolean() }),
    planEntryScope.extend({ type: z.literal('plan-bulk'), sourceStart: day, sourceEnd: day.optional(), targetStart: day, action: z.enum(['move', 'swap']) }),
    bulkPlanRange.extend({ type: z.literal('plan-bulk-servings'), servings: amount, mealIds: z.array(id).min(1),
      previewFingerprint: z.string().regex(/^[a-f0-9]{64}$/) }),
    bulkRemovalRange.extend({ type: z.literal('plan-bulk-remove'), mealIds: z.array(id).min(1),
      previewFingerprint: z.string().regex(/^[a-f0-9]{64}$/) }),
    planEntryScope.extend({ type: z.literal('menu-save'), id, name, start: day, end: day.optional() }),
    z.object({ type: z.literal('menu-apply'), id, start: day, previewFingerprint }),
    z.object({ type: z.literal('menu-remove'), id }),
    z.object({ type: z.literal('freezer-prep'), id, recipeId: id, day, slot, portions: z.number().int().min(1).max(1000), addPrepMeal: z.boolean() }),
    z.object({ type: z.literal('freezer-prep-from-plan'), id, sourceId: id, expectedVersion: version, portions: z.number().int().min(1).max(1000) }),
    z.object({ type: z.literal('freezer-plan'), id, batchId: id, day, slot, portions: z.number().int().min(1).max(1000) }),
    z.object({ type: z.literal('freezer-adjust'), batchId: id, available: z.number().int().min(0).max(1000), expectedAvailable: z.number().int().min(0).max(10_000).optional() }),
    z.object({ type: z.literal('food-log-add'), id, day, slot, label: name, nutrients }),
    z.object({ type: z.literal('food-log-remove'), id }),
    z.object({ type: z.literal('nutrition-goals'), nutrients }),
    z.object({ type: z.literal('list-range'), start: day, end: day }),
    z.object({ type: z.literal('list-reset'), listId: id, revision: version, removeManual: z.boolean() }),
    z.object({ type: z.literal('grocery-intent'), listId: id, rangeRevision: version, rowKey: z.string().min(1).max(1_000), intent: z.object({ action: z.enum(['check', 'uncheck', 'skip']), version, sourceSignature: z.string().max(32_000), demandSignature: z.string().max(64_000), amount: densitySafeAmount.nullable() }) }),
    z.object({ type: z.literal('grocery-item-edit'), listId: id, rangeRevision: version, rowKey: groceryRowKey,
      sourceSignature: z.string().max(32_000), demandSignature: z.string().max(64_000),
      edit: z.object({ name, amount: densitySafeAmount.nullable(), unit: z.string().trim().max(60) }).nullable() }),
    z.object({ type: z.literal('grocery-place'), listId: id, rangeRevision: version, rowKey: groceryRowKey, sourceSignature: z.string().max(32_000), destination: groceryDestination.nullable() }),
    z.object({ type: z.literal('grocery-bulk'), listId: id, revision: version, items: z.array(z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('generated'), key: groceryRowKey }), z.object({ kind: z.literal('manual'), id })
    ])).min(1), action: z.discriminatedUnion('type', [
      z.object({ type: z.literal('move'), destination: groceryDestination }), z.object({ type: z.literal('remove') }), z.object({ type: z.literal('staples') })
    ]) }),
    z.object({ type: z.literal('manual-add'), listId: id, id, input: name, storeId: store, aisle: z.string().max(100) }),
    z.object({ type: z.literal('manual-add-batch'), listId: id,
      items: z.array(groceryDestination.extend({ id, input: name })).min(1).max(manualBatchLimit) }),
    z.object({ type: z.literal('manual-merge'), listId: id, items: z.array(z.object({ id, expectedVersion: version })).min(2).max(manualBatchLimit) }),
    z.object({ type: z.literal('manual-state'), listId: id, id, expectedVersion: version, status: z.enum(['needed', 'checked', 'skipped', 'removed']) }),
    z.object({ type: z.literal('manual-edit'), listId: id, id, expectedVersion: version, input: name.optional(), storeId: store, aisle: z.string().max(100) }),
    z.object({ type: z.literal('manual-restore'), listId: id, id, expectedVersion: version }),
    z.object({ type: z.literal('staple-add'), id, ...stapleFields }),
    z.object({ type: z.literal('staple-edit'), id, ...stapleFields, previous: z.object(stapleFields) }),
    z.object({ type: z.literal('staple-remove'), id }),
    z.object({ type: z.literal('staple-copy'), listId: id, items: z.array(stapleSelection.extend({ copyId: id })).min(1), destination: groceryDestination.nullable() }),
    z.object({ type: z.literal('staple-bulk'), items: z.array(stapleSelection).min(1), action: z.discriminatedUnion('type', [
      z.object({ type: z.literal('move'), destination: groceryDestination }), z.object({ type: z.literal('remove') })
    ]) }),
    z.object({ type: z.literal('store-save'), id, name, aisles: aisleNames, retainedAisles: aisleNames.optional(),
      previous: z.object({ name, aisles: aisleNames }).optional() }),
    z.object({ type: z.literal('store-default'), storeId: store, previousStoreId: store }),
    z.object({ type: z.literal('store-remove'), id, expectedName: name, expectedDestination: store }),
    z.object({ type: z.literal('preference-save'), ingredient: name, storeId: id, aisle: z.string().max(100) })
  ])
});

export type Command = z.infer<typeof commandSchema>;
export type Change = Command['change'];
export type CommandResult = { status: 'applied' | 'review'; message?: string };
