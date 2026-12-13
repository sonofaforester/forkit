<script lang="ts">
  import { planEntryKinds, planKindLabels, slots, type MealSlot, type PlanEntrySelection } from '$lib/domain/model';

  let { mealSlots = slots, includeFrozen = false, disabled = false, slotNames = $bindable([]), entryKinds = $bindable([]), change }: {
    mealSlots?: readonly MealSlot[]; includeFrozen?: boolean; disabled?: boolean;
    slotNames: PlanEntrySelection['slotNames']; entryKinds: PlanEntrySelection['entryKinds']; change?: () => void;
  } = $props();
  const kinds = $derived(planEntryKinds.filter((kind) => includeFrozen || kind !== 'frozen'));
  const selectedCount = $derived(slotNames.length + entryKinds.length);
</script>

<details class="planning-filters">
  <summary>Filter entries{#if selectedCount} ({selectedCount}){/if}</summary>
  <div class="form-grid">
    <fieldset {disabled}>
      <legend>Mealtimes</legend>
      {#each mealSlots as slot (slot)}
        <label class="check-label touch-check"><input type="checkbox" value={slot} bind:group={slotNames} onchange={change} /> {slot}</label>
      {/each}
    </fieldset>
    <fieldset {disabled}>
      <legend>Entry types</legend>
      {#each kinds as kind (kind)}
        <label class="check-label touch-check"><input type="checkbox" value={kind} bind:group={entryKinds} onchange={change} /> {planKindLabels[kind]}</label>
      {/each}
    </fieldset>
  </div>
  <small>Leave a group empty to include all its options.</small>
</details>

<style>
  fieldset { min-width: 0; margin: 0; padding: .35rem .6rem .55rem; border: 1px solid var(--line); border-radius: 8px; }
</style>
