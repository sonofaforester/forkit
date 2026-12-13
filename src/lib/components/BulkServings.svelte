<script lang="ts">
  import { tick } from 'svelte';
  import { api } from '$lib/client/requests';
  import { amount, type Change } from '$lib/domain/commands';
  import { addDays, dateRangeLength, displayDay } from '$lib/domain/dates';
  import { slots, type BulkServingPreview, type MealSlot } from '$lib/domain/model';
  import { compare, formatExactQuantity, parseQuantity } from '$lib/domain/quantities';
  import MealSlotLabel from './MealSlotLabel.svelte';

  let { workspaceId, startDay, mealSlots = slots, colors, online, disabled, dispatch, applied }: {
    workspaceId: string; startDay: string; mealSlots?: readonly MealSlot[]; colors?: Record<string, string>;
    online: boolean; disabled: boolean; dispatch: (change: Change) => Promise<boolean>; applied: (day: string) => void;
  } = $props();
  const initialDay = () => startDay;
  let start = $state(initialDay());
  let end = $state(addDays(initialDay(), 6));
  let slot = $state('');
  let servingText = $state('');
  const servings = $derived(parseQuantity(servingText));
  const rangeValid = $derived(dateRangeLength(start, end) !== null);
  const amountValid = $derived(amount.safeParse(servings).success);
  let preview: BulkServingPreview | undefined = $state();
  let selected = $state<string[]>([]);
  let heading: HTMLHeadingElement | undefined = $state();
  let previewButton: HTMLButtonElement | undefined = $state();
  let loading = $state(false);
  let saving = $state(false);
  let issue = $state('');
  const selectedIds = $derived(new Set(selected));
  const changes = $derived.by(() => {
    if (!preview || !servings || !amountValid) return [];
    const next = servings;
    return preview.meals.filter((meal) => selectedIds.has(meal.id) && compare(meal.servings, next) !== 0);
  });

  function clearPreview() {
    preview = undefined;
    selected = [];
    issue = '';
  }

  async function review(event: SubmitEvent) {
    event.preventDefault();
    if (!online || disabled || loading || saving || !rangeValid || !amountValid) return;
    const selection = { start, end, slot };
    loading = true;
    clearPreview();
    try {
      const params = new URLSearchParams({ workspace: workspaceId, start, end });
      if (slot) params.set('slot', slot);
      const result = await api<BulkServingPreview>(`/api/bulk-serving-preview?${params}`);
      if (start === selection.start && end === selection.end && slot === selection.slot) {
        preview = result;
        selected = result.meals.map(({ id }) => id);
        await tick();
        heading?.focus();
      }
    } catch (cause) {
      if (start === selection.start && end === selection.end && slot === selection.slot) {
        issue = cause instanceof Error ? cause.message : 'The servings preview could not be loaded.';
      }
    } finally { loading = false; }
  }

  async function save() {
    if (!preview || !servings || !amountValid || !changes.length || !online || disabled || saving) return;
    const day = start;
    saving = true;
    try {
      if (await dispatch({ type: 'plan-bulk-servings', start, end, slot: slot || undefined, servings,
        mealIds: changes.map(({ id }) => id), previewFingerprint: preview.fingerprint })) {
        applied(day);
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
    <label>New servings<input bind:value={servingText} maxlength="60" placeholder="4 or 1 1/2" required disabled={saving} /></label>
  </div>
  {#if servingText && !amountValid}<small>Enter a positive number, such as 4 or 1 1/2.</small>{/if}
  {#if !online}<p>Reconnect to update servings for multiple meals.</p>{/if}
  <button class="secondary" bind:this={previewButton} disabled={!online || disabled || loading || saving || !rangeValid || !amountValid}>
    {loading ? 'Loading preview…' : 'Preview servings'}
  </button>
</form>
{#if issue}<p role="alert" class="notice">{issue}</p>{/if}
{#if preview}
  <section class="recipe-filters stack" aria-labelledby="bulk-servings-title">
    <h3 id="bulk-servings-title" tabindex="-1" bind:this={heading}>Servings preview</h3>
    {#if preview.meals.length}
      <fieldset>
        <legend>Meals to update</legend>
        {#each preview.meals as meal (meal.id)}
          <label class="check-label touch-check">
            <input type="checkbox" value={meal.id} bind:group={selected} disabled={saving} />
            <span>{meal.title}<br /><small>{displayDay(meal.day, { month: 'short', day: 'numeric' })} ·
              <MealSlotLabel slot={meal.slot} color={colors?.[meal.slot]} /> · {formatExactQuantity(meal.servings)}
              {#if servings && amountValid} → {formatExactQuantity(servings)}{/if} servings</small></span>
          </label>
        {/each}
      </fieldset>
      <button class="primary" type="button" disabled={!online || disabled || saving || !amountValid || !changes.length} onclick={save}>
        {saving ? 'Updating…' : `Update ${changes.length} ${changes.length === 1 ? 'meal' : 'meals'}`}
      </button>
    {:else}
      <p>No planned recipes with a saved yield in these dates and mealtimes.</p>
    {/if}
  </section>
{/if}
