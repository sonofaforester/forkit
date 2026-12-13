<script lang="ts">
  import { tick } from 'svelte';
  import ArchivedRecipes from './ArchivedRecipes.svelte';
  import RecipeFilterChoices from './RecipeFilterChoices.svelte';
  import { BookOpen, Bookmark, Camera, Clock3, Link2, Plus, Search, Snowflake, Star, Upload } from '@lucide/svelte';
  import type { RecipeDraft } from '$lib/client/storage';
  import type { Change } from '$lib/domain/commands';
  import { ingredientCountLimits, lastPlannedMonthMinimums, planningCountMinimums } from '$lib/domain/model';
  import type { Recipe, RecipeFilters, SavedSearch } from '$lib/domain/model';
  import { categoryFields, categoryLabels, recipeCategoryOptions, type CategoryField } from '$lib/domain/recipe-categories';
  import { categoriesInSearch, defaultRecipeFilters, discoverRecipes, labelsInSearch, totalRecipeMinutes } from '$lib/domain/recipe-discovery';
  import { addDays, localDay, weekStart } from '$lib/domain/dates';
  import { nutrientKeys } from '$lib/domain/nutrition';

  const nutrientLabels = { calories: 'Calories', protein: 'Protein', carbs: 'Carbs', fat: 'Fat' };
  type Nutrient = typeof nutrientKeys[number];

  let { recipes, workspace, today, weekStartsOn, open, add, paste, scan, importCsv, samples, freezer, online, canEdit, savedSearches, recipeDrafts, reviewDraft, discardDraft, dispatch }: {
    recipes: Recipe[]; workspace: string; today: string; open: (recipe: Recipe) => void; add: () => void; paste: () => void; scan: () => void; importCsv: () => void; samples: () => void; freezer: () => void; online: boolean; canEdit: boolean;
    weekStartsOn?: number;
    recipeDrafts: RecipeDraft[]; reviewDraft: (draft: RecipeDraft) => void; discardDraft: (draft: RecipeDraft) => void;
    savedSearches: SavedSearch[]; dispatch: (change: Change) => Promise<boolean>;
  } = $props();
  let filters: RecipeFilters = $state({ ...defaultRecipeFilters });
  let showFilters = $state(false);
  let showArchive = $state(false);
  let archiveTrigger = $state<HTMLButtonElement>();

  async function closeArchive() {
    showArchive = false;
    await tick();
    archiveTrigger?.focus();
  }
  let searchName = $state('');
  let selectedSavedSearch = $state('');
  let queueFilter = $state<HTMLButtonElement>();
  let showQueueActions = $state(false);
  let clearingQueue = $state(false);
  let queueStart = $state('');
  let queueEnd = $state('');
  const queuedIds = $derived(recipes.filter(({ queued }) => queued).map(({ id }) => id));
  const labels = $derived([...new Set(recipes.flatMap((recipe) => recipe.labels))].sort());
  const categoryOptions = $derived(recipeCategoryOptions(recipes));
  const visible = $derived(discoverRecipes(recipes, filters, today));
  const active = $derived([
    filters.query.trim() && `Title matches “${filters.query.trim()}”`,
    labelsInSearch(filters).length && `Labels ${labelsInSearch(filters).join(' or ')}`,
    filters.queued && 'Queue',
    ...categoryFields.map((field) => {
      const selected = categoriesInSearch(filters, field);
      return selected.length && `${categoryLabels[field]} ${selected.join(' or ')}`;
    }),
    filters.includes.trim() && `Includes ${filters.includes.trim()}`,
    filters.includesAny?.trim() && `Includes any of ${filters.includesAny.trim()}`,
    filters.excludes.trim() && `Excludes ${filters.excludes.trim()}`,
    filters.minimumRating > 0 && `${filters.minimumRating}+ stars`,
    filters.minimumMinutes !== undefined && `Total time ≥ ${filters.minimumMinutes} min`,
    filters.maximumMinutes !== undefined && `Total time ≤ ${filters.maximumMinutes} min`,
    filters.maximumPrepMinutes !== undefined && `Prep time ≤ ${filters.maximumPrepMinutes} min`,
    filters.maximumIngredients !== undefined && `${filters.maximumIngredients} ingredients or fewer`,
    ...nutrientKeys.map((key) => {
      const range = filters.nutrition?.[key];
      if (range?.min === undefined && range?.max === undefined) return '';
      const bounds = [range.min !== undefined && `≥ ${range.min}`, range.max !== undefined && `≤ ${range.max}`].filter(Boolean);
      return `${nutrientLabels[key]} ${bounds.join(' and ')} ${key === 'calories' ? 'kcal' : 'g'}`;
    }),
    filters.minimumTimesPlanned !== undefined && `Planned ${filters.minimumTimesPlanned}+ times`,
    filters.lastPlannedMonthsAgo !== undefined && `Last planned ${filters.lastPlannedMonthsAgo}+ mo ago`,
    filters.hideRecentlyPlanned && 'Hide recent and upcoming meals',
    filters.neverPlanned && 'Never planned'
  ].filter((value): value is string => typeof value === 'string' && !!value));

  const invalidFilters = $derived(
    [filters.minimumMinutes, filters.maximumMinutes, filters.maximumPrepMinutes]
      .some((value) => value !== undefined && (!Number.isInteger(value) || value < 0 || value > 20_160))
    || (filters.minimumMinutes ?? 0) > (filters.maximumMinutes ?? Infinity)
    || nutrientKeys.some((key) => {
      const range = filters.nutrition?.[key];
      return (range?.min ?? 0) < 0 || (range?.max ?? 0) < 0 || (range?.min ?? 0) > (range?.max ?? Infinity);
    })
  );

  function setNutritionBound(key: Nutrient, bound: 'min' | 'max', value: number) {
    filters.nutrition = { ...filters.nutrition, [key]: { ...filters.nutrition?.[key], [bound]: Number.isFinite(value) ? value : undefined } };
  }

  function setCategory(field: CategoryField, values: string[]) {
    filters.categorySelections = { ...filters.categorySelections, [field]: values };
  }

  function setLastPlanned(value: string) {
    filters.neverPlanned = value === 'never';
    filters.lastPlannedMonthsAgo = lastPlannedMonthMinimums.find((months) => String(months) === value);
  }

  function openSavedSearch(id: string) {
    const saved = savedSearches.find((item) => item.id === id);
    if (saved) filters = { ...defaultRecipeFilters, ...saved.filters };
  }

  function clearFilters() {
    filters = { ...defaultRecipeFilters, sort: filters.sort };
    selectedSavedSearch = '';
  }

  function toggleBookmark(recipe: Recipe, button: HTMLButtonElement) {
    if (filters.queued && recipe.queued && document.activeElement === button) queueFilter?.focus();
    void dispatch({ type: 'recipe-queue', id: recipe.id, queued: !recipe.queued });
  }

  function openQueueActions() {
    if (!showQueueActions) {
      queueStart = weekStart(localDay(), weekStartsOn);
      queueEnd = addDays(queueStart, 6);
    }
    showQueueActions = !showQueueActions;
  }

  async function clearQueue(planned: { start: string; end: string } | null) {
    const ids = [...queuedIds];
    if (!ids.length || clearingQueue) return;
    if (!confirm(planned ? `Remove recipes scheduled ${planned.start} through ${planned.end} from your Queue?` : `Clear all ${ids.length} recipes from your Queue?`)) return;
    clearingQueue = true;
    try {
      if (await dispatch({ type: 'recipe-queue-clear', ids, planned })) showQueueActions = false;
    } finally { clearingQueue = false; }
  }
</script>

{#if showArchive}
  <ArchivedRecipes {workspace} {online} {canEdit} {dispatch} back={closeArchive} />
{:else}
<header class="page-heading"><div><h1>Recipes</h1><p>{recipes.length} {recipes.length === 1 ? 'recipe' : 'recipes'} in your library</p></div><div class="controls"><button class="secondary" disabled={!online} onclick={() => paste()}><Link2 size={16} /> Paste link</button><button class="primary" disabled={!canEdit} onclick={add}><Plus size={19} /> New recipe</button></div></header>
{#if recipeDrafts.length}
  <section class="recipe-filters stack" aria-labelledby="offline-recipe-drafts">
    <h2 id="offline-recipe-drafts">Offline recipe drafts</h2>
    {#each recipeDrafts as draft (draft.id)}
      <div class="controls"><strong>{draft.content.title}</strong>
        <button class="secondary small" aria-label={`Review draft for ${draft.content.title}`} disabled={!canEdit} onclick={() => reviewDraft(draft)}>Review draft</button>
        <button class="quiet" aria-label={`Discard draft for ${draft.content.title}`} disabled={!canEdit} onclick={() => discardDraft(draft)}>Discard draft</button>
      </div>
    {/each}
  </section>
{/if}
<div class="library-controls">
  <div class="library-search">
  <label class="search"><Search size={19} /><span class="sr-only">Search recipes</span><input placeholder="Search your recipes" bind:value={filters.query} maxlength="250" /></label>
  <button class="secondary" class:selected={filters.queued} bind:this={queueFilter} aria-pressed={filters.queued} onclick={() => filters.queued = !filters.queued}><Bookmark size={16} /> Queue</button>
  <label class="label-filter"><span class="sr-only">Sort recipes</span><select aria-label="Sort recipes" bind:value={filters.sort}><option value="title">Title</option><option value="rating">Highest rated</option><option value="recently-planned">Most recently planned</option><option value="most-planned">Most planned</option><option value="ingredient-match">Most ingredients matched</option></select></label>
  <button class="secondary" aria-expanded={showFilters} onclick={() => showFilters = !showFilters}>Filters</button>
  </div>
  <div class="library-tools controls">
    <button class="secondary" type="button" disabled={!canEdit} onclick={scan}><Camera size={17} /> Scan recipe</button>
    <button class="quiet" disabled={!online} onclick={importCsv}><Upload size={16} /> Import CSV</button>
    <button class="quiet" type="button" onclick={samples}>Sample recipes</button>
    <button class="quiet" type="button" onclick={freezer}><Snowflake size={16} /> Freezer</button>
    <button class="quiet" type="button" bind:this={archiveTrigger} disabled={!online} onclick={() => showArchive = true}>Archived recipes</button>
  </div>
</div>
{#if active.length}<div class="active-recipe-filters controls"><ul class="tags" aria-label="Active recipe filters">{#each active as filter}<li>{filter}</li>{/each}</ul><button class="quiet" onclick={clearFilters}>Clear filters</button></div>{/if}
{#if filters.queued && queuedIds.length && online}
  <button class="secondary" type="button" aria-expanded={showQueueActions} onclick={openQueueActions}>Manage Queue</button>
  {#if showQueueActions}
    <form class="recipe-filters stack" aria-label="Manage Queue" onsubmit={(event) => { event.preventDefault(); void clearQueue({ start: queueStart, end: queueEnd }); }}>
      <div class="form-grid">
        <label>Planned from<input type="date" bind:value={queueStart} required /></label>
        <label>Planned through<input type="date" bind:value={queueEnd} min={queueStart} required /></label>
      </div>
      <div class="controls">
        <button class="secondary" disabled={clearingQueue}>Remove planned recipes</button>
        <button class="quiet" type="button" disabled={clearingQueue} onclick={() => clearQueue(null)}>Clear entire Queue</button>
      </div>
    </form>
  {/if}
{/if}
{#if showFilters}<section class="recipe-filters stack" aria-label="Recipe filters">
  <div class="form-grid"><label>Include all ingredients<input bind:value={filters.includes} placeholder="Rice, lemon" maxlength="250" /></label><label>Include any ingredient<input bind:value={filters.includesAny} placeholder="Spinach, kale" maxlength="250" /></label><label>Exclude ingredients<input bind:value={filters.excludes} placeholder="Mushroom, milk" maxlength="250" /></label><label>Minimum rating<select aria-label="Minimum rating" bind:value={filters.minimumRating}><option value={0}>Any rating</option>{#each [1,2,3,4,5] as star}<option value={star}>{star} {star === 1 ? 'star' : 'stars'}</option>{/each}</select></label><label>Maximum ingredients<select bind:value={filters.maximumIngredients}><option value={undefined}>Any number</option>{#each ingredientCountLimits as count (count)}<option value={count}>{count} or fewer</option>{/each}</select></label></div>
  <div class="form-grid">
    <label>Minimum total minutes<input type="number" min="0" max="20160" bind:value={filters.minimumMinutes} /></label>
    <label>Maximum total minutes<input type="number" min="0" max="20160" bind:value={filters.maximumMinutes} /></label>
    <label>Maximum prep minutes<input type="number" min="0" max="20160" bind:value={filters.maximumPrepMinutes} /></label>
  </div>
  <details class="planning-filters">
    <summary>Recipe categories</summary>
    <div class="form-grid">
      {#each categoryFields as field (field)}
        <RecipeFilterChoices label={categoryLabels[field]} options={categoryOptions[field]} selected={categoriesInSearch(filters, field)}
          change={(values) => setCategory(field, values)} />
      {/each}
    </div>
  </details>
  <details class="planning-filters">
    <summary>Recipe labels</summary>
    <RecipeFilterChoices label="Recipe label" options={labels} selected={labelsInSearch(filters)} change={(values) => filters.labels = values} />
  </details>
  <details class="planning-filters">
    <summary>Planning history</summary>
    <div class="form-grid">
      <label>Times planned<select bind:value={filters.minimumTimesPlanned}>
        <option value={undefined}>Any number</option>{#each planningCountMinimums as count (count)}<option value={count}>{count} or more</option>{/each}
      </select></label>
      <label>Last planned<select value={filters.neverPlanned ? 'never' : String(filters.lastPlannedMonthsAgo ?? '')}
        onchange={(event) => setLastPlanned(event.currentTarget.value)}>
        <option value="">Any time</option><option value="never">Never planned</option>
        {#each lastPlannedMonthMinimums as months (months)}<option value={String(months)}>{months} {months === 1 ? 'month' : 'months'} ago or earlier</option>{/each}
      </select></label>
    </div>
    <label class="check-label touch-check"><input type="checkbox" bind:checked={filters.hideRecentlyPlanned} /> Hide recipes planned in the last two weeks or coming up</label>
  </details>
  <details class="nutrition-filters">
    <summary>Nutrition per serving</summary>
    <div class="form-grid">
      {#each nutrientKeys as key (key)}
        <fieldset class="form-grid">
          <legend>{nutrientLabels[key]} ({key === 'calories' ? 'kcal' : 'g'})</legend>
          <label>Minimum<input type="number" min="0" step="any" aria-label={`Minimum ${key}`} value={filters.nutrition?.[key]?.min ?? ''}
            oninput={(event) => setNutritionBound(key, 'min', event.currentTarget.valueAsNumber)} /></label>
          <label>Maximum<input type="number" min="0" step="any" aria-label={`Maximum ${key}`} value={filters.nutrition?.[key]?.max ?? ''}
            oninput={(event) => setNutritionBound(key, 'max', event.currentTarget.valueAsNumber)} /></label>
        </fieldset>
      {/each}
    </div>
  </details>
  {#if invalidFilters}<p role="status">Enter valid nonnegative limits with each maximum at or above the minimum.</p>{/if}
  <div class="form-grid"><label>Saved search<select aria-label="Saved search" bind:value={selectedSavedSearch} onchange={(event) => openSavedSearch(event.currentTarget.value)}><option value="">Choose a search</option>{#each savedSearches as saved (saved.id)}<option value={saved.id}>{saved.name}</option>{/each}</select></label><label>New search name<input bind:value={searchName} maxlength="250" placeholder="Weeknight staples" /></label></div>
  <div class="controls"><button class="secondary" disabled={!online || !searchName.trim() || invalidFilters} onclick={async () => { if (await dispatch({ type: 'search-save', id: crypto.randomUUID(), name: searchName, filters: $state.snapshot(filters) })) searchName = ''; }}>Save current search</button>{#if selectedSavedSearch}<button class="quiet" disabled={!online} onclick={async () => { if (await dispatch({ type: 'search-remove', id: selectedSavedSearch })) selectedSavedSearch = ''; }}>Remove saved search</button>{/if}</div>
</section>{/if}
{#if visible.length}
  <div class="recipe-grid">
    {#each visible as recipe, index (recipe.id)}
      {@const totalMinutes = totalRecipeMinutes(recipe)}
      <div class="recipe-card-shell">
        <button class="recipe-card" onclick={() => open(recipe)}>
          <div class="recipe-picture" data-tone={index % 3}>
            {#if recipe.imageUrl}<img loading="lazy" src={recipe.imageUrl} alt="" referrerpolicy="no-referrer" />{:else}<BookOpen size={42} strokeWidth={1.25} />{/if}
          </div>
          <div class="recipe-card-text"><h2>{recipe.title}</h2>
            {#if totalMinutes !== null}<small><Clock3 size={14} /> {totalMinutes} min</small>{/if}
            {#if recipe.rating}<small class="recipe-card-rating"><Star size={14} fill="currentColor" /> {recipe.rating} of 5 stars</small>{/if}
            {#if recipe.labels.length}<div class="tags">{#each recipe.labels.slice(0, 3) as label (label)}<span>{label}</span>{/each}</div>{/if}
          </div>
        </button>
        <button class="recipe-bookmark" type="button" aria-label={`Bookmark ${recipe.title}`} aria-pressed={recipe.queued}
          title={recipe.queued ? 'Remove from Queue' : 'Add to Queue'} disabled={!canEdit} onclick={(event) => toggleBookmark(recipe, event.currentTarget)}>
          <Bookmark size={19} fill={recipe.queued ? 'currentColor' : 'none'} />
        </button>
      </div>
    {/each}
  </div>
{:else}
  {@const emptyQueue = filters.queued && !recipes.some((recipe) => recipe.queued)}
  <div class="empty"><BookOpen size={32} /><h2>{emptyQueue ? 'The queue is empty' : recipes.length ? 'No matching recipes' : 'Your recipe book is empty'}</h2><p>{emptyQueue ? 'Queue a recipe to keep it handy for later.' : recipes.length ? 'Adjust or clear your filters.' : 'Add a recipe by hand, paste a link, import a CSV, or try a sample recipe.'}</p></div>
{/if}
{/if}
