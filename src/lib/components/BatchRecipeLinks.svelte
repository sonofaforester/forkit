<script lang="ts">
  import { onDestroy, tick } from 'svelte';
  import { maxRecipeLinks, parseRecipeLinks, recipeLinkKey } from '$lib/client/recipe-links';
  import { api } from '$lib/client/requests';
  import { recipeContent } from '$lib/domain/commands';
  import type { Recipe, RecipeContent } from '$lib/domain/model';

  type Draft = {
    input: string;
    url: string | null;
    id: string;
    candidates: RecipeContent[];
    choice: number | undefined;
    selected: boolean;
    issue: string;
  };
  let { initialLink, recipes, online, disabled, saving = $bindable(false), save, finished, back }: {
    initialLink: string; recipes: Recipe[]; online: boolean; disabled: boolean; saving?: boolean;
    save: (id: string, content: RecipeContent) => Promise<boolean>; finished: (count: number) => void; back: () => void;
  } = $props();

  const initialText = () => initialLink;
  let text = $state(initialText());
  let drafts = $state<Draft[]>([]);
  let controller: AbortController | undefined;
  let active = true;
  let reading = $state(false);
  let completed = $state(0);
  let total = $state(0);
  let savedCount = $state(0);
  let issue = $state('');
  let previewHeading: HTMLHeadingElement | undefined = $state();
  const knownSources = $derived(new Set(recipes.map(({ sourceUrl }) => recipeLinkKey(sourceUrl)).filter(Boolean)));
  const selected = $derived(drafts.filter((draft) => draft.selected && draft.choice !== undefined));

  onDestroy(() => {
    active = false;
    controller?.abort();
    if (saving) saving = false;
  });

  function duplicate(recipe: RecipeContent | undefined) {
    return !!recipe && knownSources.has(recipeLinkKey(recipe.sourceUrl));
  }

  function choose(draft: Draft, index: number | undefined) {
    if (draft.choice !== index) draft.id = crypto.randomUUID();
    draft.choice = index;
    draft.selected = index !== undefined && !duplicate(draft.candidates[index]);
  }

  async function readRecipeLink(url: string, signal?: AbortSignal): Promise<RecipeContent[]> {
    const { recipes } = await api<{ recipes: unknown[] }>('/api/recipe-import', 'POST', { url, candidates: true }, signal);
    const candidates = (Array.isArray(recipes) ? recipes : []).flatMap((recipe) => {
      const parsed = recipeContent.safeParse(recipe);
      return parsed.success ? [parsed.data] : [];
    });
    if (!candidates.length) throw new Error('The page did not contain a recipe that could be saved.');
    return candidates;
  }

  async function read(pending: Draft[]) {
    if (!pending.length) { await tick(); previewHeading?.focus(); return; }
    const request = new AbortController();
    controller = request;
    reading = true;
    completed = 0;
    total = pending.length;
    let next = 0;

    async function readNext() {
      while (!request.signal.aborted && next < pending.length) {
        const draft = pending[next++];
        if (!draft.url) continue;
        try {
          const candidates = await readRecipeLink(draft.url, request.signal);
          if (request.signal.aborted) return;
          draft.candidates = candidates;
          draft.issue = '';
          choose(draft, candidates.length === 1 ? 0 : undefined);
        } catch (cause) {
          if (request.signal.aborted) return;
          draft.issue = cause instanceof Error ? cause.message : 'The recipe page could not be opened.';
        }
        completed++;
      }
    }

    try { await Promise.all(Array.from({ length: Math.min(3, pending.length) }, readNext)); }
    finally {
      if (!request.signal.aborted) {
        controller = undefined;
        reading = false;
        await tick();
        previewHeading?.focus();
      }
    }
  }

  async function preview(event: SubmitEvent) {
    event.preventDefault();
    if (!online || disabled || reading || saving) return;
    const links = parseRecipeLinks(text);
    if (!links.length || links.length > maxRecipeLinks) {
      issue = `Enter between 1 and ${maxRecipeLinks} links, one per line.`;
      return;
    }
    issue = '';
    drafts = links.map((link) => ({
      ...link, id: crypto.randomUUID(), candidates: [], choice: undefined, selected: false,
      issue: link.url ? '' : 'Enter a valid HTTP or HTTPS recipe link.'
    }));
    await read(drafts.filter(({ url }) => url));
  }

  async function importSelected() {
    if (!online || disabled || reading || saving || !selected.length) return;
    saving = true;
    try {
      for (const draft of selected) {
        const recipe = draft.choice === undefined ? undefined : draft.candidates[draft.choice];
        if (!recipe) continue;
        if (!active) return;
        const imported = await save(draft.id, $state.snapshot(recipe));
        if (!active || !imported) return;
        drafts = drafts.filter((entry) => entry !== draft);
        savedCount++;
      }
      if (!drafts.length) finished(savedCount);
    } finally { if (active) saving = false; }
  }
</script>

<form class="stack" onsubmit={preview}>
  <label>Recipe links<textarea bind:value={text} rows="5" maxlength="210000" required disabled={reading || saving} aria-describedby="recipe-link-limit"></textarea></label>
  <small id="recipe-link-limit">Paste up to {maxRecipeLinks} links, one per line.</small>
  <div class="controls">
    <button type="button" class="quiet" disabled={saving} onclick={back}>Back to single link</button>
    <button class="secondary" disabled={!online || disabled || reading || saving}>Find recipes</button>
  </div>
</form>
{#if issue}<p role="alert" class="notice">{issue}</p>{/if}
{#if reading}<p role="status">Reading recipe pages. {completed} of {total} checked.</p>{/if}
{#if drafts.length && !reading}
  <section aria-labelledby="recipe-links-preview" class="stack">
    <h3 id="recipe-links-preview" tabindex="-1" bind:this={previewHeading}>Review recipe links</h3>
    <p role="status">{selected.length} selected{#if savedCount} · {savedCount} imported{/if}</p>
    <div class="controls">
      {#if drafts.some(({ url, issue: rowIssue }) => url && rowIssue)}
        <button type="button" class="secondary" disabled={!online || disabled || saving} onclick={() => read(drafts.filter(({ url, issue: rowIssue }) => url && rowIssue))}>Retry failed links</button>
      {/if}
      {#if savedCount && !selected.length}
        <button type="button" class="secondary" disabled={saving} onclick={() => finished(savedCount)}>Done</button>
      {/if}
      <button type="button" class="primary" disabled={!online || disabled || saving || !selected.length} onclick={importSelected}>
        {saving ? 'Importing recipes…' : 'Import selected recipes'}
      </button>
    </div>
    <ul class="recipe-link-list">
      {#each drafts as draft (draft)}
        {@const recipe = draft.choice === undefined ? undefined : draft.candidates[draft.choice]}
        <li>
          <small class="recipe-link-address">{draft.input}</small>
          {#if draft.issue}<p>{draft.issue}</p>{/if}
          {#if draft.candidates.length > 1}
            <label>Recipe from this page
              <select value={draft.choice} disabled={saving} onchange={(event) => {
                const value = event.currentTarget.value;
                choose(draft, value === '' ? undefined : Number(value));
              }}>
                <option value="">Choose a recipe</option>
                {#each draft.candidates as item, index}<option value={index}>{item.title}</option>{/each}
              </select>
            </label>
          {/if}
          {#if recipe}
            <label class="check-label touch-check"><input type="checkbox" bind:checked={draft.selected} disabled={saving} /> {recipe.title}</label>
            {#if duplicate(recipe)}<small>A recipe already uses this source. Select this draft to save a separate copy.</small>{/if}
          {/if}
        </li>
      {/each}
    </ul>
  </section>
{/if}

<style>
  .recipe-link-list { display: grid; gap: .6rem; list-style: none; padding: 0; margin: 0; }
  .recipe-link-list li { min-width: 0; padding: .65rem .8rem; border: 1px solid var(--line); border-radius: 8px; }
  .recipe-link-address { overflow-wrap: anywhere; }
</style>
