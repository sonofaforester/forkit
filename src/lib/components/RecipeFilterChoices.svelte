<script lang="ts">
  import { X } from '@lucide/svelte';
  import { tick } from 'svelte';
  import { normalizeCategory } from '$lib/domain/recipe-categories';

  let { label, options, selected, change }: { label: string; options: string[]; selected: string[]; change: (values: string[]) => void } = $props();
  let picker = $state<HTMLSelectElement>();
  const selectedValues = $derived(new Set(selected.map(normalizeCategory)));
  const choices = $derived(Array.from(new Map(options.map((value) => [normalizeCategory(value), value])).values()));

  function add(input: HTMLSelectElement) {
    const value = input.value;
    input.value = '';
    if (value && !selectedValues.has(normalizeCategory(value))) change([...selected, value]);
  }

  async function remove(value: string) {
    change(selected.filter((item) => normalizeCategory(item) !== normalizeCategory(value)));
    await tick();
    picker?.focus();
  }
</script>

<div class="recipe-filter-choices">
  <label>{label}<select bind:this={picker} aria-label={label} disabled={selected.length >= 30} onchange={(event) => add(event.currentTarget)}>
    <option value="">{selected.length ? 'Add another' : 'Any'}</option>
    {#each choices as option (option)}<option value={option} disabled={selectedValues.has(normalizeCategory(option))}>{option}</option>{/each}
  </select></label>
  {#if selected.length}
    <ul aria-label={`Selected ${label.toLowerCase()} filters`}>
      {#each selected as value, index (index)}
        <li><button type="button" class="secondary small" aria-label={`Remove ${label.toLowerCase()} filter ${value}`} onclick={() => remove(value)}>{value}<X size={14} aria-hidden="true" /></button></li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  ul { display: flex; flex-wrap: wrap; gap: .35rem; padding: 0; margin: .45rem 0 0; list-style: none; }
  li { max-width: 100%; min-width: 0; }
  button { max-width: 100%; overflow-wrap: anywhere; }
</style>
