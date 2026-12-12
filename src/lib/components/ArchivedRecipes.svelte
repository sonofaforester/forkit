<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { api } from '$lib/client/requests';
  import type { Change } from '$lib/domain/commands';
  import type { ArchivedRecipe, ArchivedRecipeCursor, ArchivedRecipePage } from '$lib/domain/model';

  let { workspace, online, canEdit, back, dispatch }: {
    workspace: string; online: boolean; canEdit: boolean; back: () => void; dispatch: (change: Change) => Promise<boolean>;
  } = $props();
  let recipes = $state<ArchivedRecipe[]>([]);
  let next = $state<ArchivedRecipeCursor | null>(null);
  let loading = $state(false);
  let failure = $state('');
  let status = $state('');
  let heading = $state<HTMLHeadingElement>();
  const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

  async function load(cursor?: ArchivedRecipeCursor) {
    const query = new URLSearchParams({ workspace });
    if (cursor) {
      query.set('before', cursor.archivedAt);
      query.set('beforeId', cursor.id);
    }
    loading = true;
    failure = '';
    try {
      const page = await api<ArchivedRecipePage>(`/api/archived-recipes?${query}`);
      recipes = cursor ? [...recipes, ...page.recipes] : page.recipes;
      next = page.next;
    } catch (cause) {
      failure = cause instanceof Error ? cause.message : 'Archived recipes could not be loaded.';
    } finally { loading = false; }
  }

  async function restore(recipe: ArchivedRecipe, button: HTMLButtonElement) {
    status = '';
    const focused = document.activeElement === button;
    const restored = await dispatch({ type: 'recipe-unarchive', id: recipe.id, expectedRevision: recipe.revisionId, archivedAt: recipe.archivedAt });
    if (restored) {
      recipes = recipes.filter(({ id }) => id !== recipe.id);
      status = `${recipe.title} returned to your library.`;
    } else if (online) await load();
    if (focused) {
      await tick();
      heading?.focus();
    }
  }

  onMount(() => {
    heading?.focus();
    void load();
  });
</script>

<header class="page-heading">
  <h1 tabindex="-1" bind:this={heading}>Archived recipes</h1>
  <button class="secondary" type="button" onclick={back}>Back to recipes</button>
</header>
{#if !online}<p class="notice" role="status">Reconnect to load or restore archived recipes.</p>{/if}
{#if status}<p class="notice" role="status">{status}</p>{/if}
{#if loading}<p role="status">Loading archived recipes…</p>{/if}
{#if failure}
  <p class="notice" role="status">{failure}</p>
  <button class="secondary" type="button" disabled={!online || loading} onclick={() => load()}>Refresh archive</button>
{/if}
{#if recipes.length}
  <ul class="archived-recipe-list">
    {#each recipes as recipe (recipe.id)}
      <li>
        <div><h2>{recipe.title}</h2><small>Archived <time datetime={recipe.archivedAt}>{dateFormat.format(new Date(recipe.archivedAt))}</time></small></div>
        <button class="secondary" type="button" aria-label={`Restore ${recipe.title}`} disabled={!online || !canEdit || loading}
          onclick={(event) => restore(recipe, event.currentTarget)}>Restore</button>
      </li>
    {/each}
  </ul>
{:else if !loading && !failure && !next && online}
  <p>No archived recipes.</p>
{/if}
{#if next}
  <button class="secondary" type="button" disabled={!online || loading} onclick={() => { if (next) void load(next); }}>Load more</button>
{/if}
