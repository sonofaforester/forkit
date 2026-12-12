<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { api } from '$lib/client/requests';
  import type { RecipeVersionPage, RecipeVersionPreview } from '$lib/domain/recipe-history';
  import RecipeSections from './RecipeSections.svelte';

  let { workspace, recipeId, online, metric, restoreDisabled, back, restore }: {
    workspace: string; recipeId: string; online: boolean; metric: boolean; restoreDisabled: boolean;
    back: () => void; restore: (sourceRevision: string, expectedRevision: string) => Promise<void>;
  } = $props();
  let page: RecipeVersionPage | undefined = $state();
  let preview: RecipeVersionPreview | undefined = $state();
  let cursors: (string | null)[] = $state([null]);
  let loading = $state(false);
  let failure = $state('');
  let heading = $state<HTMLElement>();
  const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'medium' });

  function request<T>(extra: Record<string, string>) {
    return api<T>(`/api/recipe-history?${new URLSearchParams({ workspace, recipe: recipeId, ...extra })}`);
  }

  async function focusContent() {
    await tick();
    heading?.focus();
  }

  async function loadPage(path: (string | null)[], moveFocus = true) {
    loading = true;
    failure = '';
    const before = path.at(-1);
    try {
      page = await request<RecipeVersionPage>(before ? { before } : {});
      cursors = path;
      if (moveFocus) void focusContent();
    } catch (cause) {
      failure = cause instanceof Error ? cause.message : 'Recipe versions could not be loaded.';
    } finally { loading = false; }
  }

  async function showVersion(revision: string) {
    loading = true;
    failure = '';
    try {
      preview = await request<RecipeVersionPreview>({ revision });
      void focusContent();
    } catch (cause) {
      failure = cause instanceof Error ? cause.message : 'The recipe version could not be loaded.';
    } finally { loading = false; }
  }

  onMount(() => { void loadPage([null], false); });
</script>

<div class="controls"><button class="quiet" type="button" onclick={back}>Back to recipe</button></div>
{#if failure}<p class="notice" role="status">{failure}</p>{/if}
{#if loading}<p role="status">Loading recipe versions…</p>{/if}
{#if preview}
  <button class="secondary" type="button" onclick={() => { preview = undefined; void focusContent(); }}>Back to versions</button>
  <h3 tabindex="-1" bind:this={heading}>{preview.title}</h3>
  <p><time datetime={preview.createdAt}>{dateFormat.format(new Date(preview.createdAt))}</time>{preview.current ? ' · Current version' : ''}</p>
  {#if !preview.current}
    <button class="primary" type="button" disabled={!online || restoreDisabled}
      onclick={() => { if (preview) void restore(preview.id, preview.currentRevision); }}>Restore this version</button>
  {/if}
  {#if preview.content.imageUrl}<img class="detail-image" src={preview.content.imageUrl} alt="" referrerpolicy="no-referrer" />{/if}
  <RecipeSections recipe={preview.content} servings={preview.content.servings} {metric} printed />
{:else if page}
  <h3 tabindex="-1" bind:this={heading}>Saved versions</h3>
  <ul class="recipe-versions">
    {#each page.versions as version (version.id)}
      <li><button class="secondary" type="button" disabled={!online || loading} onclick={() => showVersion(version.id)}>
        <strong>{version.title}</strong>
        <span><time datetime={version.createdAt}>{dateFormat.format(new Date(version.createdAt))}</time>{version.current ? ' · Current version' : ''}</span>
      </button></li>
    {/each}
  </ul>
  {#if page.next || cursors.length > 1}
    <div class="controls">
      <button class="secondary" type="button" disabled={!online || loading || cursors.length < 2} onclick={() => loadPage(cursors.slice(0, -1))}>Newer versions</button>
      <button class="secondary" type="button" disabled={!online || loading || !page.next}
        onclick={() => { if (page?.next) void loadPage([...cursors, page.next]); }}>Older versions</button>
    </div>
  {/if}
{:else if failure}
  <button class="secondary" type="button" disabled={!online || loading} onclick={() => loadPage([null])}>Try again</button>
{/if}
