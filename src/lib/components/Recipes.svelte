<script lang="ts">
  import { BookOpen, Bookmark, Clock3, Link2, Plus, Search, Upload } from '@lucide/svelte';
  import type { Change } from '$lib/domain/commands';
  import type { Recipe, RecipeFilters, SavedSearch } from '$lib/domain/model';

  let { recipes, open, add, paste, importCsv, online, savedSearches, dispatch }: {
    recipes: Recipe[]; open: (recipe: Recipe) => void; add: () => void; paste: () => void; importCsv: () => void; online: boolean;
    savedSearches: SavedSearch[]; dispatch: (change: Change) => Promise<boolean>;
  } = $props();
  let filters: RecipeFilters = $state({ query: '', label: '', queued: false, includes: '', excludes: '', minimumRating: 0, neverPlanned: false });
  let showFilters = $state(false);
  let searchName = $state('');
  let selectedSavedSearch = $state('');
  const labels = $derived([...new Set(recipes.flatMap((recipe) => recipe.labels))].sort());
  const queryTerms = (words: string) => words.toLowerCase().split(',').map((word) => word.trim()).filter(Boolean);
  const visible = $derived(recipes.filter((recipe) => {
    const ingredients = recipe.ingredients.map((ingredient) => ingredient.name.toLowerCase());
    return (!filters.queued || recipe.queued) && (!filters.label || recipe.labels.includes(filters.label)) && recipe.title.toLowerCase().includes(filters.query.trim().toLowerCase()) &&
      (!filters.neverPlanned || !recipe.lastPlanned) && (recipe.rating ?? 0) >= filters.minimumRating &&
      queryTerms(filters.includes).every((word) => ingredients.some((ingredient) => ingredient.includes(word))) &&
      queryTerms(filters.excludes).every((word) => !ingredients.some((ingredient) => ingredient.includes(word)));
  }));
</script>

<header class="page-heading"><div><h1>Recipes</h1><p>Your favorite things to cook, all in one place.</p></div><button class="primary" disabled={!online} onclick={add}><Plus size={19} /> New recipe</button></header>
<div class="library-controls">
  <label class="search"><Search size={19} /><span class="sr-only">Search recipes</span><input placeholder="Search your recipes" bind:value={filters.query} /></label>
  <button class="secondary" class:selected={filters.queued} aria-pressed={filters.queued} onclick={() => filters.queued = !filters.queued}><Bookmark size={16} /> Queue</button>
  {#if labels.length}<label class="label-filter"><span class="sr-only">Recipe label</span><select bind:value={filters.label}><option value="">All labels</option>{#each labels as label (label)}<option>{label}</option>{/each}</select></label>{/if}
  <button class="secondary" aria-expanded={showFilters} onclick={() => showFilters = !showFilters}>Filters</button>
  <button class="secondary" disabled={!online} onclick={paste}><Link2 size={16} /> Paste link</button><button class="secondary" disabled={!online} onclick={importCsv}><Upload size={16} /> Import CSV</button>
</div>
{#if showFilters}<section class="recipe-filters stack" aria-label="Recipe filters">
  <div class="form-grid"><label>Include ingredients<input bind:value={filters.includes} placeholder="Rice, lemon" maxlength="250" /></label><label>Exclude ingredients<input bind:value={filters.excludes} placeholder="Mushroom, milk" maxlength="250" /></label><label>Minimum rating<select bind:value={filters.minimumRating}><option value={0}>Any rating</option>{#each [1,2,3,4,5] as star}<option value={star}>{star} stars</option>{/each}</select></label><label class="check-label"><input type="checkbox" bind:checked={filters.neverPlanned} /> Never planned</label></div>
  <div class="form-grid"><label>Saved search<select bind:value={selectedSavedSearch} onchange={() => { const saved = savedSearches.find((item) => item.id === selectedSavedSearch); if (saved) filters = { ...saved.filters }; }}><option value="">Choose a search</option>{#each savedSearches as saved (saved.id)}<option value={saved.id}>{saved.name}</option>{/each}</select></label><label>New search name<input bind:value={searchName} maxlength="250" placeholder="Weeknight staples" /></label></div>
  <div class="controls"><button class="secondary" disabled={!online || !searchName.trim()} onclick={async () => { if (await dispatch({ type: 'search-save', id: crypto.randomUUID(), name: searchName, filters: $state.snapshot(filters) })) searchName = ''; }}>Save current search</button>{#if selectedSavedSearch}<button class="quiet" disabled={!online} onclick={async () => { if (await dispatch({ type: 'search-remove', id: selectedSavedSearch })) selectedSavedSearch = ''; }}>Remove saved search</button>{/if}</div>
</section>{/if}
{#if visible.length}
  <div class="recipe-grid">
    {#each visible as recipe, index (recipe.id)}
      <button class="recipe-card" onclick={() => open(recipe)}>
        <div class="recipe-picture" data-tone={index % 3}>
          {#if recipe.imageUrl}<img loading="lazy" src={recipe.imageUrl} alt="" referrerpolicy="no-referrer" />{:else}<BookOpen size={42} strokeWidth={1.25} />{/if}
          {#if recipe.queued}<span class="queued-marker" aria-label="Queued"><Bookmark size={17} fill="currentColor" /></span>{/if}
        </div>
        <div class="recipe-card-text"><h2>{recipe.title}</h2>
          {#if recipe.prepMinutes || recipe.cookMinutes}<small><Clock3 size={14} /> {(recipe.prepMinutes ?? 0) + (recipe.cookMinutes ?? 0)} min</small>{/if}
          {#if recipe.labels.length}<div class="tags">{#each recipe.labels.slice(0, 3) as label (label)}<span>{label}</span>{/each}</div>{/if}
        </div>
      </button>
    {/each}
  </div>
{:else}
  <div class="empty"><BookOpen size={32} /><h2>{filters.queued ? 'The queue is empty' : recipes.length ? 'No matching recipes' : 'Your recipe book is empty'}</h2><p>{filters.queued ? 'Queue a recipe to keep it handy for later.' : recipes.length ? 'Try another search or label.' : 'Add a recipe by hand, paste a link, or bring your recipes over with a CSV.'}</p></div>
{/if}
