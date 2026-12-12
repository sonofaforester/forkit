<script lang="ts">
  import { tick } from 'svelte';
  import { api } from '$lib/client/requests';
  import type { Change } from '$lib/domain/commands';
  import { addDays, displayDay } from '$lib/domain/dates';
  import MealSlotLabel from './MealSlotLabel.svelte';
  import type { CopyWeekPreview } from '$lib/domain/model';

  let { workspaceId, sourceStart, online, dispatch, copied, colors }: {
    workspaceId: string; sourceStart: string; online: boolean; dispatch: (change: Change) => Promise<boolean>; copied: (day: string) => void; colors?: Record<string, string>;
  } = $props();
  const proposedDestination = () => addDays(sourceStart, 7);
  let targetStart = $state(proposedDestination());
  let preview: CopyWeekPreview | undefined = $state();
  let previewHeading: HTMLHeadingElement | undefined = $state();
  let previewButton: HTMLButtonElement | undefined = $state();
  let loading = $state(false);
  let saving = $state(false);
  let issue = $state('');

  async function loadPreview(event: SubmitEvent) {
    event.preventDefault();
    const chosen = targetStart;
    loading = true; preview = undefined; issue = '';
    try {
      const params = new URLSearchParams({ workspace: workspaceId, source: sourceStart, target: chosen });
      const result = await api<CopyWeekPreview>(`/api/copy-week-preview?${params}`);
      if (targetStart === chosen) { preview = result; await tick(); previewHeading?.focus(); }
    } catch (cause) { if (targetStart === chosen) issue = cause instanceof Error ? cause.message : 'The week preview could not be loaded.'; }
    finally { loading = false; }
  }

  async function confirmCopy() {
    if (!preview?.additions.length || preview.targetStart !== targetStart || !online || saving) return;
    const { sourceStart, targetStart: target, fingerprint } = preview;
    saving = true;
    try {
      if (await dispatch({ type: 'plan-copy-week', sourceStart, targetStart: target, previewFingerprint: fingerprint })) copied(target);
      else { preview = undefined; previewButton?.focus(); }
    } finally { saving = false; }
  }
</script>

<form class="stack" onsubmit={loadPreview}>
  <label>Destination start date<input type="date" bind:value={targetStart} required disabled={saving} oninput={() => { preview = undefined; issue = ''; }} /></label>
  <p>Copies include recipes, ingredients, leftovers, and notes. Freezer reservations and thaw reminders stay with their original meals.</p>
  <button class="secondary" bind:this={previewButton} disabled={!online || loading || saving}>{loading ? 'Loading preview…' : 'Preview copy'}</button>
</form>
{#if issue}<p class="notice" role="alert">{issue}</p>{/if}
{#if preview && preview.targetStart === targetStart}
  <section class="recipe-filters stack" aria-labelledby="copy-preview-title">
    <h3 id="copy-preview-title" tabindex="-1" bind:this={previewHeading}>Copy week preview</h3>
    <p>{displayDay(preview.targetStart, { dateStyle: 'medium' })} to {displayDay(addDays(preview.targetStart, 6), { dateStyle: 'medium' })}</p>
    {#if preview.additions.length}
      <p>{preview.additions.length} {preview.additions.length === 1 ? 'entry will' : 'entries will'} be copied. The destination has {preview.destinationCount} existing {preview.destinationCount === 1 ? 'entry' : 'entries'}.</p>
      {#if preview.overlaps.length}
        <h4>Already in these meal slots</h4>
        <ul>{#each preview.overlaps as entry (entry.id)}<li>{displayDay(entry.day, { weekday: 'short', month: 'short', day: 'numeric' })} · <MealSlotLabel slot={entry.slot} color={colors?.[entry.slot]} /> · {entry.title}</li>{/each}</ul>
        <p>Copies will be added alongside the existing entries.</p>
      {:else}<p>No existing entries overlap these meal slots.</p>{/if}
    {:else}<p>This week has no entries to copy.</p>{/if}
    <button class="primary" disabled={!online || saving || !preview.additions.length} onclick={confirmCopy}>Copy week</button>
  </section>
{/if}
