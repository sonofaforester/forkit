<script lang="ts">
  import type { SavedSearch } from '$lib/domain/model';

  let { query, collection, searches, change }: {
    query: string; collection: string; searches: SavedSearch[];
    change: (query: string, collection: string) => void;
  } = $props();
</script>

<div class="form-grid">
  <label>Find recipes<input type="search" value={query} maxlength="250" oninput={(event) => change(event.currentTarget.value, collection)}
    onkeydown={(event) => { if (event.key === 'Enter' && !event.isComposing) event.preventDefault(); }} /></label>
  <label>Recipe collection<select value={collection} onchange={(event) => change(query, event.currentTarget.value)}>
    <option value="all">All recipes</option><option value="queue">Queue</option>
    {#if searches.length}
      <optgroup label="Saved searches">
        {#each searches as search (search.id)}<option value={search.id}>{search.name}</option>{/each}
      </optgroup>
    {/if}
  </select></label>
</div>
