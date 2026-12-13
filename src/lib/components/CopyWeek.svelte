<script lang="ts">
  import { tick } from 'svelte';
  import { api } from '$lib/client/requests';
  import type { Change } from '$lib/domain/commands';
  import { addDays, displayDay, matchingDateRange } from '$lib/domain/dates';
  import PlanEntryFilters from './PlanEntryFilters.svelte';
  import MealSlotLabel from './MealSlotLabel.svelte';
  import type { CopyWeekPreview, MealSlot, PlanCopyDates, PlanEntrySelection } from '$lib/domain/model';

  let { workspaceId, sourceStart: weekStart, online, dispatch, copied, colors, mealSlots }: {
    workspaceId: string; sourceStart: string; online: boolean; dispatch: (change: Change) => Promise<boolean>; copied: (day: string) => void; colors?: Record<string, string>; mealSlots?: readonly MealSlot[];
  } = $props();
  const weekEnd = () => addDays(weekStart, 6);
  const initialWeek = () => weekStart;
  let sourceStart = $state(initialWeek());
  let sourceEnd = $state(weekEnd());
  let targetStart = $state(addDays(initialWeek(), 7));
  let slotNames = $state<PlanEntrySelection['slotNames']>([]);
  let entryKinds = $state<PlanEntrySelection['entryKinds']>([]);
  const isCurrentWeek = $derived(sourceStart === weekStart && sourceEnd === weekEnd());
  const actionLabel = $derived(isCurrentWeek ? 'Copy week' : 'Copy dates');
  const validDates = $derived(sourceStart !== targetStart && matchingDateRange(sourceStart, sourceEnd, targetStart));
  let preview: CopyWeekPreview | undefined = $state();
  let previewHeading: HTMLHeadingElement | undefined = $state();
  let previewButton: HTMLButtonElement | undefined = $state();
  let loading = $state(false);
  let saving = $state(false);
  let issue = $state('');
  let previewEpoch = 0;

  function matches(selection: Pick<PlanCopyDates, 'sourceStart' | 'sourceEnd' | 'targetStart'>) {
    return selection.sourceStart === sourceStart && selection.sourceEnd === sourceEnd && selection.targetStart === targetStart;
  }

  function clearPreview() {
    previewEpoch++;
    preview = undefined;
    issue = '';
  }

  async function loadPreview(event: SubmitEvent) {
    event.preventDefault();
    if (!online || loading || saving || !validDates) return;
    const chosen = { sourceStart, sourceEnd, targetStart };
    loading = true;
    clearPreview();
    const epoch = previewEpoch;
    try {
      const params = new URLSearchParams({ workspace: workspaceId, source: chosen.sourceStart, through: chosen.sourceEnd, target: chosen.targetStart });
      for (const slot of slotNames) params.append('slot', slot);
      for (const kind of entryKinds) params.append('kind', kind);
      const result = await api<CopyWeekPreview>(`/api/copy-week-preview?${params}`);
      if (epoch === previewEpoch && matches(chosen)) { preview = result; await tick(); previewHeading?.focus(); }
    } catch (cause) {
      if (epoch === previewEpoch && matches(chosen)) issue = cause instanceof Error ? cause.message : 'The copy preview could not be loaded.';
    } finally { loading = false; }
  }

  async function confirmCopy() {
    if (!preview?.additions.length || !matches(preview) || !online || saving) return;
    const { sourceStart, sourceEnd, targetStart: target, fingerprint } = preview;
    saving = true;
    try {
      if (await dispatch({ type: 'plan-copy-week', sourceStart, sourceEnd, targetStart: target, slotNames, entryKinds, previewFingerprint: fingerprint })) {
        copied(target);
        return;
      }
      preview = undefined;
    } finally { saving = false; }
    await tick();
    previewButton?.focus();
  }
</script>

<form class="stack" onsubmit={loadPreview}>
  <details class="planning-filters">
    <summary>Change source dates</summary>
    <div class="form-grid">
      <label>Source start date<input type="date" bind:value={sourceStart} required disabled={saving} oninput={clearPreview} /></label>
      <label>Source end date<input type="date" bind:value={sourceEnd} min={sourceStart} required disabled={saving} oninput={clearPreview} /></label>
    </div>
  </details>
  <label>Destination start date<input type="date" bind:value={targetStart} required disabled={saving} oninput={clearPreview} /></label>
  {#if !validDates && sourceStart && sourceEnd && targetStart}
    <p role="status">Choose a valid source range and a different destination start date.</p>
  {/if}
  <PlanEntryFilters {mealSlots} bind:slotNames bind:entryKinds disabled={saving} change={clearPreview} />
  <p>Copies include recipes, ingredients, leftovers, and notes. Freezer reservations and thaw reminders stay with their original meals.</p>
  <button class="secondary" bind:this={previewButton} disabled={!online || loading || saving || !validDates}>{loading ? 'Loading preview…' : 'Preview copy'}</button>
</form>
{#if issue}<p class="notice" role="alert">{issue}</p>{/if}
{#if preview && matches(preview)}
  <section class="recipe-filters stack" aria-labelledby="copy-preview-title">
    <h3 id="copy-preview-title" tabindex="-1" bind:this={previewHeading}>{actionLabel} preview</h3>
    <p>{displayDay(preview.targetStart, { dateStyle: 'medium' })} to {displayDay(preview.targetEnd, { dateStyle: 'medium' })}</p>
    {#if preview.additions.length}
      <p>{preview.additions.length} {preview.additions.length === 1 ? 'entry will' : 'entries will'} be copied. The destination has {preview.destinationCount} existing {preview.destinationCount === 1 ? 'entry' : 'entries'}.</p>
      {#if preview.overlaps.length}
        <h4>Already in these meal slots</h4>
        <ul>{#each preview.overlaps as entry (entry.id)}<li>{displayDay(entry.day, { weekday: 'short', month: 'short', day: 'numeric' })} · <MealSlotLabel slot={entry.slot} color={colors?.[entry.slot]} /> · {entry.title}</li>{/each}</ul>
        <p>Copies will be added alongside the existing entries.</p>
      {:else}<p>No existing entries overlap these meal slots.</p>{/if}
    {:else}<p>These dates have no entries to copy.</p>{/if}
    <button class="primary" disabled={!online || saving || !preview.additions.length} onclick={confirmCopy}>{actionLabel}</button>
  </section>
{/if}
