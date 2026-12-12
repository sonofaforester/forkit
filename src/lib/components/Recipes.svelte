<script lang="ts">
  import { BookOpen, Bookmark, Clock3, Link2, Plus, Search, Upload } from '@lucide/svelte';
  import type { Recipe } from '$lib/domain/model';

  let { recipes, open, add, paste, importCsv, online }: {
    recipes: Recipe[]; open: (recipe: Recipe) => void; add: () => void; paste: () => void; importCsv: () => void; online: boolean;
  } = $props();
  let search = $state('');
  let filter = $state('');
  let queue = $state(false);
  const labels = $derived([...new Set(recipes.flatMap((recipe) => recipe.labels))].sort());
  const visible = $derived(recipes.filter((recipe) => (!queue || recipe.queued) && (!filter || recipe.labels.includes(filter)) && recipe.title.toLowerCase().includes(search.trim().toLowerCase())));
</script>

<header class="page-heading"><div><h1>Recipes</h1><p>Your favorite things to cook, all in one place.</p></div><button class="primary" disabled={!online} onclick={add}><Plus size={19} /> New recipe</button></header>
<div class="library-controls">
  <label class="search"><Search size={19} /><span class="sr-only">Search recipes</span><input placeholder="Search your recipes" bind:value={search} /></label>
  <button class="secondary" class:selected={queue} aria-pressed={queue} onclick={() => queue = !queue}><Bookmark size={16} /> Queue</button>
  {#if labels.length}<label class="label-filter"><span class="sr-only">Recipe label</span><select bind:value={filter}><option value="">All labels</option>{#each labels as label (label)}<option>{label}</option>{/each}</select></label>{/if}
  <button class="secondary" disabled={!online} onclick={paste}><Link2 size={16} /> Paste link</button><button class="secondary" disabled={!online} onclick={importCsv}><Upload size={16} /> Import CSV</button>
</div>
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
  <div class="empty"><BookOpen size={32} /><h2>{queue ? 'The queue is empty' : search || filter ? 'No matching recipes' : 'Your recipe book is empty'}</h2><p>{queue ? 'Queue a recipe to keep it handy for later.' : search || filter ? 'Try another search or label.' : 'Add a recipe by hand, paste a link, or bring your recipes over with a CSV.'}</p></div>
{/if}
