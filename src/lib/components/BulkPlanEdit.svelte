<script lang="ts">
  import { tick } from 'svelte';
  import { api } from '$lib/client/requests';
  import { amount, type Change } from '$lib/domain/commands';
  import { addDays, dateRangeLength, displayDay } from '$lib/domain/dates';
  import { planEntryKinds, slots, type BulkRemovalPreview, type BulkServingPreview, type MealSlot } from '$lib/domain/model';
  import { compare, formatExactQuantity, parseQuantity } from '$lib/domain/quantities';
  import MealSlotLabel from './MealSlotLabel.svelte';

  let { mode, workspaceId, startDay, mealSlots = slots, colors, online, disabled, dispatch, applied }: {
    mode: 'servings' | 'remove'; workspaceId: string; startDay: string; mealSlots?: readonly MealSlot[]; colors?: Record<string, string>;
    online: boolean; disabled: boolean; dispatch: (change: Change) => Promise<boolean>; applied: (day: string) => void;
  } = $props();
  const kindLabels = { recipe: 'Recipe', ingredient: 'Ingredient', note: 'Note', leftover: 'Leftover', frozen: 'Freezer meal' };
  const initialDay = () => startDay;
  const removing = $derived(mode === 'remove');
  let start = $state(initialDay());
  let end = $state(addDays(initialDay(), 6));
  let slot = $state('');
  let kind: typeof planEntryKinds[number] | '' = $state('');
  let servingText = $state('');
  const servings = $derived(parseQuantity(servingText));
  const rangeValid = $derived(dateRangeLength(start, end) !== null);
  const amountValid = $derived(amount.safeParse(servings).success);
  let preview: BulkServingPreview | BulkRemovalPreview | undefined = $state();
  let selected = $state<string[]>([]);
  let heading: HTMLHeadingElement | undefined = $state();
  let previewButton: HTMLButtonElement | undefined = $state();
  let loading = $state(false);
  let saving = $state(false);
  let issue = $state('');
  const selectedIds = $derived(new Set(selected));
  const changes = $derived.by(() => {
    if (!preview) return [];
    const next = servings;
    return preview.meals.filter((meal) => selectedIds.has(meal.id)
      && (removing || (next && amountValid && 'servings' in meal && compare(meal.servings, next) !== 0)));
  });
  const allSelected = $derived(!!preview?.meals.length && selected.length === preview.meals.length);
  const reservedPortions = $derived(changes.reduce((total, meal) => total + ('reservedPortions' in meal ? meal.reservedPortions ?? 0 : 0), 0));
  const actionLabel = $derived(removing
    ? `Remove ${changes.length} ${changes.length === 1 ? 'entry' : 'entries'}`
    : `Update ${changes.length} ${changes.length === 1 ? 'meal' : 'meals'}`);

  function clearPreview() {
    preview = undefined;
    selected = [];
    issue = '';
  }

  async function review(event: SubmitEvent) {
    event.preventDefault();
    if (!online || disabled || loading || saving || !rangeValid || (!removing && !amountValid)) return;
    const selection = { start, end, slot, kind };
    const matches = () => start === selection.start && end === selection.end && slot === selection.slot && kind === selection.kind;
    loading = true;
    clearPreview();
    try {
      const params = new URLSearchParams({ workspace: workspaceId, start, end });
      if (slot) params.set('slot', slot);
      if (removing && kind) params.set('kind', kind);
      const endpoint = removing ? '/api/bulk-removal-preview' : '/api/bulk-serving-preview';
      const result = await api<BulkServingPreview | BulkRemovalPreview>(`${endpoint}?${params}`);
      if (matches()) {
        preview = result;
        selected = removing ? [] : result.meals.map(({ id }) => id);
        await tick();
        heading?.focus();
      }
    } catch (cause) {
      if (matches()) issue = cause instanceof Error ? cause.message : 'The plan preview could not be loaded.';
    } finally { loading = false; }
  }

  async function save() {
    if (!preview || !changes.length || !online || disabled || saving) return;
    const common = { start, end, slot: slot || undefined, mealIds: changes.map(({ id }) => id), previewFingerprint: preview.fingerprint };
    let change: Change;
    if (removing) {
      const freezerMessage = reservedPortions ? ` This returns ${reservedPortions} ${reservedPortions === 1 ? 'portion' : 'portions'} to the freezer.` : '';
      if (!confirm(`${actionLabel} from your calendar?${freezerMessage}`)) return;
      change = { ...common, type: 'plan-bulk-remove', kind: kind || undefined };
    } else {
      if (!servings || !amountValid) return;
      change = { ...common, type: 'plan-bulk-servings', servings };
    }
    saving = true;
    try {
      if (await dispatch(change)) {
        applied(common.start);
        return;
      }
      clearPreview();
    } finally { saving = false; }
    await tick();
    previewButton?.focus();
  }
</script>

<form class="stack" onsubmit={review}>
  <div class="form-grid">
    <label>First date<input type="date" bind:value={start} required disabled={saving} oninput={clearPreview} /></label>
    <label>Last date<input type="date" bind:value={end} min={start} required disabled={saving} oninput={clearPreview} /></label>
  </div>
  <div class="form-grid">
    <label>Mealtime<select bind:value={slot} disabled={saving} onchange={clearPreview}>
      <option value="">All mealtimes</option>
      {#each mealSlots as value (value)}<option>{value}</option>{/each}
    </select></label>
    {#if removing}
      <label>Entry type<select bind:value={kind} disabled={saving} onchange={clearPreview}>
        <option value="">All entry types</option>
        {#each planEntryKinds as value (value)}<option value={value}>{kindLabels[value]}</option>{/each}
      </select></label>
    {:else}
      <label>New servings<input bind:value={servingText} maxlength="60" placeholder="4 or 1 1/2" required disabled={saving} /></label>
    {/if}
  </div>
  {#if !removing && servingText && !amountValid}<small>Enter a positive number, such as 4 or 1 1/2.</small>{/if}
  {#if !online}<p>{removing ? 'Reconnect to remove multiple entries.' : 'Reconnect to update servings for multiple meals.'}</p>{/if}
  <button class="secondary" bind:this={previewButton} disabled={!online || disabled || loading || saving || !rangeValid || (!removing && !amountValid)}>
    {loading ? 'Loading preview…' : removing ? 'Preview removal' : 'Preview servings'}
  </button>
</form>
{#if issue}<p role="alert" class="notice">{issue}</p>{/if}
{#if preview}
  <section class="recipe-filters stack" aria-labelledby="bulk-plan-title">
    <h3 id="bulk-plan-title" tabindex="-1" bind:this={heading}>{removing ? 'Removal preview' : 'Servings preview'}</h3>
    {#if preview.meals.length}
      <button type="button" class="secondary" disabled={saving} onclick={() => selected = allSelected ? [] : preview?.meals.map(({ id }) => id) ?? []}>
        {allSelected ? 'Clear selection' : 'Select all'}
      </button>
      <fieldset>
        <legend>{removing ? 'Entries to remove' : 'Meals to update'}</legend>
        {#each preview.meals as meal (meal.id)}
          <label class="check-label touch-check">
            <input type="checkbox" value={meal.id} bind:group={selected} disabled={saving} />
            <span>{meal.title}<br /><small>{displayDay(meal.day, { month: 'short', day: 'numeric' })} ·
              <MealSlotLabel slot={meal.slot} color={colors?.[meal.slot]} />
              {#if 'servings' in meal}
                · {formatExactQuantity(meal.servings)}{#if servings && amountValid} → {formatExactQuantity(servings)}{/if} servings
              {:else}
                · {kindLabels[meal.kind]}{#if meal.reservedPortions} · Returns {meal.reservedPortions} to freezer{/if}
              {/if}
            </small></span>
          </label>
        {/each}
      </fieldset>
      <button class="primary" type="button" disabled={!online || disabled || saving || !changes.length} onclick={save}>
        {saving ? (removing ? 'Removing…' : 'Updating…') : actionLabel}
      </button>
    {:else}
      <p>{removing ? 'No removable entries in these dates and mealtimes.' : 'No planned recipes with a saved yield in these dates and mealtimes.'}</p>
    {/if}
  </section>
{/if}
