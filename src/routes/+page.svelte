<script lang="ts">
  import { onMount } from 'svelte';
  import { BookOpen, CalendarDays, ChefHat, CloudOff, Download, ExternalLink, ForkKnife, LogOut, PanelTop, Plus, ShoppingBasket, Wifi, X } from '@lucide/svelte';
  import { applyOffline, isOfflineChange } from '$lib/client/optimistic';
  import { api, loadView, RequestFailure, sendCommand } from '$lib/client/requests';
  import { exportRecipes, importRecipes, type ImportRow } from '$lib/client/recipe-csv';
  import { loadOffline, storeOffline, updateOffline, type OfflineRecord } from '$lib/client/storage';
  import Groceries from '$lib/components/Groceries.svelte';
  import CookMode from '$lib/components/CookMode.svelte';
  import PlanTools from '$lib/components/PlanTools.svelte';
  import Planner from '$lib/components/Planner.svelte';
  import RecipeEditor from '$lib/components/RecipeEditor.svelte';
  import Recipes from '$lib/components/Recipes.svelte';
  import type { Change, Command } from '$lib/domain/commands';
  import { addDays, localDay, weekStart } from '$lib/domain/dates';
  import { displayGroceryAmount } from '$lib/domain/groceries';
  import { slots, type MealSlot, type PlanEntry, type Recipe, type RecipeContent } from '$lib/domain/model';
  import { divide, formatQuantity, multiply, parseQuantity, type Quantity } from '$lib/domain/quantities';
  import './fork-it.css';

  type Session = { configured?: boolean; accountId: string | null; email: string | null };
  type Panel = 'recipes' | 'plan' | 'groceries';
  type Dialog = 'recipe-editor' | 'recipe-detail' | 'add-plan' | 'edit-plan' | 'range' | 'pantry' | 'copy' | 'paste' | 'csv' | 'settings' | 'plan-tools' | 'cook' | null;
  let panel: Panel = $state('plan');
  let dialog: Dialog = $state(null);
  let record: OfflineRecord | null = $state(null);
  let email = $state('');
  let password = $state('');
  let account = $state<string | null>(null);
  let configured = $state(true);
  let ready = $state(false);
  let isOnline = $state(false);
  let busy = $state(false);
  let syncing = $state(false);
  let message = $state('');
  let authMode: 'signin' | 'signup' = $state('signin');
  let focus = $state(localDay());
  let selected: Recipe | undefined = $state(undefined);
  let editingRecipe: Recipe | undefined = $state(undefined);
  let initialRecipe: RecipeContent | undefined = $state(undefined);
  let originalNew = () => ({ title: '', description: '', sourceUrl: '', imageUrl: '', servings: null, yieldText: '', prepMinutes: null, cookMinutes: null, ingredients: [], steps: [], prepNotes: '' });
  let targetStart = $state('');
  let targetEnd = $state('');
  let editEntry: PlanEntry | undefined = $state(undefined);
  let editDay = $state('');
  let editSlot: MealSlot = $state('Dinner');
  let editKind: 'recipe' | 'leftover' | 'ingredient' | 'note' = $state('recipe');
  let entryTitle = $state('');
  let chooseRecipe = $state('');
  let servings = $state('');
  let scaleText = $state('');
  let useLatest = $state(false);
  let pasteUrl = $state('');
  let csvRows: ImportRow[] = $state([]);
  let stapleText = $state('');
  let storeName = $state('');
  let aisles = $state('');
  let placementIngredient = $state('');
  let placementStore = $state('');
  let placementAisle = $state('');
  let cooking: { key: string; recipe: RecipeContent; servings: Quantity | null }[] = $state([]);
  let cookingKey = $state('');

  const optimisticView = (value: OfflineRecord | null) => value?.pending.reduce((current, command) => applyOffline(current, command.change), value.view);
  const view = $derived(optimisticView(record));
  const currentDate = $derived(localDay(new Date(), view?.timeZone));
  const tabItems = [{ id: 'recipes', label: 'Recipes', Icon: BookOpen }, { id: 'plan', label: 'Plan', Icon: CalendarDays }, { id: 'groceries', label: 'Groceries', Icon: ShoppingBasket }] as const;

  function describe(cause: unknown) { return cause instanceof Error ? cause.message : 'Something went wrong. Try again.'; }
  function close() { dialog = null; }
  function showDialog(node: HTMLDialogElement) { node.showModal(); }

  async function persist(next: OfflineRecord | null) {
    await storeOffline(next);
    record = next;
  }

  async function refresh() {
    if (syncing) return;
    syncing = true;
    try {
      const latest = await loadOffline();
      if (latest) record = latest;
      const session = await api<Session>('/api/session');
      configured = session.configured ?? true;
      if (!session.accountId) {
        isOnline = false;
        account = null;
        if (record) message = 'Sign back into the same account to sync this device.';
        return;
      }
      if (record && record.view.accountId !== session.accountId) {
        if (record.pending.length) {
          message = 'Offline changes belong to a different account. Sign out and return to that account to sync them.';
          account = session.accountId;
          isOnline = false;
          return;
        }
        await persist(null);
      }
      account = session.accountId;
      for (const command of record?.pending.slice() ?? []) {
        try {
          const result = await sendCommand(command);
          if (result.status === 'review') message = result.message ?? 'A pending edit needs review.';
        } catch (cause) {
          if (!(cause instanceof RequestFailure) || cause.status >= 500 || cause.status === 401) throw cause;
          message = describe(cause);
        }
        record = await updateOffline((draft) => draft?.view.accountId === session.accountId && draft
          ? { ...draft, pending: draft.pending.filter((item) => item.operationId !== command.operationId) } : draft);
      }
      const loaded = await loadView(focus);
      record = await updateOffline((draft) => {
        if (draft && draft.view.accountId !== loaded.accountId && draft.pending.length) return draft;
        return { view: loaded, pending: draft?.view.workspaceId === loaded.workspaceId ? draft.pending : [], syncedAt: Date.now() };
      });
      isOnline = true;
    } catch (cause) {
      isOnline = false;
      if (cause instanceof RequestFailure || !record) message = describe(cause);
    } finally { syncing = false; ready = true; }
  }

  onMount(() => {
    void (async () => {
      try { record = await loadOffline(); if (record) account = record.view.accountId; }
      catch { message = 'Offline storage could not be opened on this device.'; }
      await refresh();
    })();
    const gone = () => { isOnline = false; };
    const visible = () => { if (document.visibilityState === 'visible') void refresh(); };
    window.addEventListener('online', refresh);
    window.addEventListener('offline', gone);
    document.addEventListener('visibilitychange', visible);
    return () => { window.removeEventListener('online', refresh); window.removeEventListener('offline', gone); document.removeEventListener('visibilitychange', visible); };
  });

  async function authenticate(event: SubmitEvent) {
    event.preventDefault(); message = ''; busy = true;
    try {
      const session = await api<Session>('/api/session', 'POST', { action: authMode, email, password });
      password = '';
      if (session.accountId) await refresh();
      else message = 'Check your email to confirm the account, then sign in.';
    } catch (cause) { message = describe(cause); }
    finally { busy = false; }
  }

  async function signOut() {
    if (record?.pending.length && !window.confirm('This device has unsynced shopping changes. Clear them and sign out?')) return;
    try {
      await api('/api/session', 'DELETE');
      if (record) localStorage.removeItem(`fork-it-cooking:${record.view.accountId}:${record.view.workspaceId}`);
      await persist(null); account = null; isOnline = false; close();
    }
    catch (cause) { message = describe(cause); }
  }

  async function dispatch(change: Change): Promise<boolean> {
    if (!record || account !== record.view.accountId || busy || syncing) return false;
    const command: Command = { operationId: crypto.randomUUID(), change: $state.snapshot(change) };
    message = '';
    busy = true;
    try {
      if (isOfflineChange(change)) {
        const owner = record.view.accountId;
        const workspace = record.view.workspaceId;
        record = await updateOffline((stored) => {
          if (!stored || stored.view.accountId !== owner || stored.view.workspaceId !== workspace) throw new Error('This device changed accounts. Reload before editing.');
          return { ...stored, pending: [...stored.pending, command] };
        });
        if (isOnline) await refresh();
        return true;
      }
      if (!isOnline) { message = 'Reconnect to make this change.'; return false; }
      const result = await sendCommand(command);
      if (result.status === 'review') { message = result.message ?? 'This edit needs review.'; return false; }
      await refresh();
      return true;
    } catch (cause) { message = describe(cause); return false; }
    finally { busy = false; }
  }

  function showEditor(recipe?: Recipe, draft?: RecipeContent) { editingRecipe = recipe; initialRecipe = draft; dialog = 'recipe-editor'; }
  function openRecipe(recipe: Recipe) { selected = recipe; scaleText = recipe.servings ? formatQuantity(recipe.servings) : ''; dialog = 'recipe-detail'; }

  function addPlan(day: string, slot: MealSlot, recipe?: Recipe) {
    editDay = day; editSlot = slot; editKind = 'recipe'; entryTitle = ''; chooseRecipe = recipe?.id ?? view?.recipes[0]?.id ?? '';
    servings = recipe ? scaleText : ''; dialog = 'add-plan';
  }

  function updatePlan(entry: PlanEntry) {
    editEntry = entry; editDay = entry.day; editSlot = entry.slot; useLatest = false;
    servings = entry.kind === 'recipe' && entry.servings ? formatQuantity(entry.servings) : '';
    dialog = 'edit-plan';
  }

  function openCooking(recipe: RecipeContent, key: string, planned?: PlanEntry) {
    cookingKey = key;
    cooking = planned ? (view?.plan ?? []).flatMap((entry) => entry.day === planned.day && entry.slot === planned.slot && 'recipe' in entry
      ? [{ key: entry.id, recipe: entry.recipe, servings: entry.servings }] : [])
      : [{ key, recipe, servings: parseQuantity(scaleText) ?? recipe.servings }];
    dialog = 'cook';
  }

  async function savePlan(event: SubmitEvent) {
    event.preventDefault();
    const amount = servings.trim() ? parseQuantity(servings) : null;
    if (servings.trim() && (!amount || amount.numerator < 1)) { message = 'Enter a positive serving quantity.'; return; }
    const change: Change = dialog === 'edit-plan' && editEntry
      ? { type: 'plan-edit', id: editEntry.id, day: editDay, slot: editSlot, expectedVersion: editEntry.version, servings: amount, useLatestRecipe: useLatest }
      : { type: 'plan-add', id: crypto.randomUUID(), day: editDay, slot: editSlot, kind: editKind,
          ...(['recipe', 'leftover'].includes(editKind) ? { recipeId: chooseRecipe || undefined } : { title: entryTitle }),
          ...(editKind === 'recipe' ? { servings: amount } : {}) };
    if (await dispatch(change)) close();
  }

  async function paste(event: SubmitEvent) {
    event.preventDefault(); busy = true; message = '';
    try { showEditor(undefined, await api<RecipeContent>('/api/recipe-import', 'POST', { url: pasteUrl })); }
    catch (cause) { message = describe(cause); }
    finally { busy = false; }
  }

  async function selectCsv(event: Event) {
    const file = (event.currentTarget as HTMLInputElement).files?.[0];
    if (!file) return;
    try {
      if (file.size > 5_000_000) throw new Error('Choose a CSV smaller than 5 MB.');
      csvRows = importRecipes(await file.text(), view?.recipes.map((row) => row.sourceUrl));
    } catch (cause) { message = describe(cause); }
  }

  function download() {
    if (!view) return;
    const url = URL.createObjectURL(new Blob([exportRecipes(view.recipes)], { type: 'text/csv' }));
    const link = document.createElement('a'); link.href = url; link.download = 'fork-it-recipes.csv'; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1_000);
  }

  function jump(day: string) { focus = day; if (isOnline) void refresh(); }
</script>

<svelte:head><title>Fork It — Meal planning and recipes</title><meta name="description" content="Plan your meals, save your recipes, and shop from one list." /></svelte:head>

{#if !view || !account || account !== view.accountId}
  <main class="welcome">
    <div class="welcome-art"><div class="welcome-brand"><ForkKnife size={34} strokeWidth={1.6} /> Fork It</div><div class="welcome-copy"><h1>Why subscribe<br />when you can<br /><em>build it?</em></h1><p>Recipes, meal plans, and groceries in one kitchen.</p></div><div class="welcome-decoration" aria-hidden="true"><ChefHat size={170} strokeWidth={0.55} /></div></div>
    <section class="welcome-content"><div class="auth-box"><h2>{authMode === 'signup' ? 'Create your account' : 'Welcome to Fork It'}</h2>
      {#if !ready}<p>Opening your kitchen…</p>{:else}
        <form class="stack" onsubmit={authenticate}><label>Email<input type="email" autocomplete="email" bind:value={email} required /></label><label>Password<input type="password" autocomplete={authMode === 'signin' ? 'current-password' : 'new-password'} minlength="8" bind:value={password} required /></label><button class="primary" disabled={busy || !configured}>{authMode === 'signup' ? 'Create account' : 'Sign in'}</button></form>
        <button class="quiet auth-toggle" onclick={() => authMode = authMode === 'signin' ? 'signup' : 'signin'}>{authMode === 'signin' ? 'Create an account' : 'Already have an account? Sign in'}</button>
        {#if !configured}<p class="notice" role="status">This installation is waiting for its Supabase sign-in settings.</p>{/if}
      {/if}
      {#if message}<p class="notice" role="status">{message}</p>{/if}
    </div></section>
  </main>
{:else}
  <div class="app-shell">
    <aside class="navigation"><div class="brand"><ForkKnife size={29} /> <strong>Fork It</strong></div><nav aria-label="Main navigation">{#each tabItems as item (item.id)}<button class:active={panel === item.id} aria-current={panel === item.id ? 'page' : undefined} onclick={() => panel = item.id}><item.Icon size={21} /><span>{item.label}</span></button>{/each}</nav><button class="settings-link" onclick={() => dialog = 'settings'}><PanelTop size={20} /><span>Settings</span></button></aside>
    <main class="workspace" id="main-content">
      <div class="app-bar"><span class="mobile-brand"><ForkKnife size={18} /> Fork It</span><span class="connection">{#if view && (!isOnline || record?.pending.length)}<CloudOff size={16} /> {record?.pending.length ? `${record.pending.length} pending` : 'Offline'}{:else}<Wifi size={16} /> Synced{/if}</span></div>
      {#if message && !dialog}<div class="notice app-message" role="status">{message}<button class="icon-button" aria-label="Dismiss message" onclick={() => message = ''}><X size={17} /></button></div>{/if}
      {#if panel === 'plan'}<Planner {view} day={focus} today={currentDate} changeDay={jump} add={(day, slot) => addPlan(day, slot)} edit={updatePlan} tools={() => dialog = 'plan-tools'} copy={() => { targetStart = addDays(weekStart(focus), 7); dialog = 'copy'; }} />
      {:else if panel === 'recipes'}<Recipes recipes={view.recipes} open={openRecipe} add={() => showEditor()} paste={() => { pasteUrl = ''; message = ''; dialog = 'paste'; }} importCsv={() => { csvRows = []; dialog = 'csv'; }} online={isOnline} />
      {:else}<Groceries {view} {dispatch} online={isOnline} editRange={() => { targetStart = view.groceries.start; targetEnd = view.groceries.end; dialog = 'range'; }} manage={() => dialog = 'pantry'} />{/if}
    </main>
  </div>
{/if}

{#if dialog && view}
  <dialog use:showDialog oncancel={close} aria-label={dialog.replaceAll('-', ' ')}>
    {#if dialog === 'plan-tools'}
      <PlanTools {view} day={focus} {dispatch} {close} {jump} />
    {:else if dialog === 'cook'}
      <CookMode recipes={cooking} activeKey={cookingKey} storageKey={`fork-it-cooking:${view.accountId}:${view.workspaceId}`} {close} />
    {:else if dialog === 'recipe-editor'}
      <RecipeEditor recipe={editingRecipe} initial={initialRecipe} save={(content, labels, personalNotes) => dispatch({ type: 'recipe-save', id: editingRecipe?.id ?? crypto.randomUUID(), expectedRevision: editingRecipe?.revisionId ?? null, content, labels, personalNotes })} {close} />
    {:else if dialog === 'recipe-detail' && selected}
      <div class="dialog-heading"><h2>{selected.title}</h2><button class="icon-button" aria-label="Close" onclick={close}><X size={20} /></button></div>
      {#if selected.imageUrl}<img class="detail-image" src={selected.imageUrl} alt="" referrerpolicy="no-referrer" />{/if}
      {#if selected.description}<p>{selected.description}</p>{/if}
      {#if selected.sourceUrl}<a href={selected.sourceUrl} target="_blank" rel="noreferrer">Original recipe <ExternalLink size={14} /></a>{/if}
      <div class="controls"><button class="primary" disabled={!isOnline} onclick={() => addPlan(focus, 'Dinner', selected)}><Plus size={17} /> Add to plan</button><button class="secondary" disabled={!isOnline} onclick={() => showEditor(selected)}>Edit</button><button class="secondary" disabled={!isOnline} onclick={() => showEditor(undefined, selected)}>Duplicate</button><button class="secondary" disabled={!isOnline} onclick={async () => { if (selected && await dispatch({ type: 'recipe-queue', id: selected.id, queued: !selected.queued })) selected = { ...selected, queued: !selected.queued }; }}>{selected.queued ? 'Remove from queue' : 'Add to queue'}</button></div>
      {#if selected.servings}<label>Preview servings<input bind:value={scaleText} /><small>Original: {formatQuantity(selected.servings)}</small></label>{/if}
      {@const requested = parseQuantity(scaleText)}
      <h3>Ingredients</h3><ul>{#each selected.ingredients as ingredient, index (ingredient.id)}
        {#if ingredient.section && ingredient.section !== selected.ingredients[index - 1]?.section}<li class="ingredient-section">{ingredient.section}</li>{/if}
        <li>{ingredient.amount && selected.servings && requested && requested.numerator > 0 ? `${displayGroceryAmount(multiply(ingredient.amount, divide(requested, selected.servings)), ingredient.unit)} ${ingredient.name}` : ingredient.original}</li>
      {/each}</ul><h3>Directions</h3><ol>{#each selected.steps as step}<li>{step}</li>{/each}</ol>
      {#if selected.prepNotes}<h3>Prep notes</h3><p>{selected.prepNotes}</p>{/if}{#if selected.personalNotes}<h3>Personal notes</h3><p>{selected.personalNotes}</p>{/if}
      <button class="secondary" onclick={() => selected && openCooking(selected, selected.revisionId)}><ChefHat size={17} /> Start cooking</button>
      <button class="quiet" disabled={!isOnline} onclick={async () => { if (selected && confirm(`Archive ${selected.title}?`) && await dispatch({ type: 'recipe-archive', id: selected.id, expectedRevision: selected.revisionId })) close(); }}>Archive recipe</button>
    {:else}
      <div class="dialog-heading"><h2>{({ 'add-plan': 'Add to plan', 'edit-plan': editEntry?.title ?? 'Edit plan', range: 'Shopping dates', pantry: 'Stores & staples', copy: 'Copy week', paste: 'Import from a link', csv: 'Import recipes from CSV', settings: 'Settings' } as Record<string, string>)[dialog]}</h2><button class="icon-button" aria-label="Close" onclick={close}><X size={20} /></button></div>
      {#if dialog === 'add-plan' || dialog === 'edit-plan'}
        {#if dialog === 'edit-plan' && editEntry}<div class="controls">
          {#if 'recipe' in editEntry}<button class="secondary" onclick={() => { if (editEntry && 'recipe' in editEntry) openCooking(editEntry.recipe, editEntry.id, editEntry); }}><ChefHat size={17} /> Start cooking</button>{/if}
          <button class="secondary" disabled={busy || !isOnline} onclick={async () => { if (editEntry && await dispatch({ type: 'plan-complete', id: editEntry.id, expectedVersion: editEntry.version, completed: !editEntry.completed })) close(); }}>{editEntry.completed ? 'Undo completion' : 'Mark as done'}</button>
        </div>{/if}
        <form class="stack" onsubmit={savePlan}>
          {#if dialog === 'add-plan'}<label>Type<select bind:value={editKind}><option value="recipe">Recipe</option><option value="leftover">Leftover</option><option value="ingredient">Ingredient</option><option value="note">Note</option></select></label>
            {#if ['recipe', 'leftover'].includes(editKind)}<label>Recipe<select bind:value={chooseRecipe} required><option value="">Choose a recipe</option>{#each view.recipes as recipe (recipe.id)}<option value={recipe.id}>{recipe.title}</option>{/each}</select></label>{:else}<label>{editKind === 'note' ? 'Note' : 'Ingredient'}<input bind:value={entryTitle} required maxlength="250" /></label>{/if}
          {/if}
          <div class="form-grid"><label>Date<input type="date" bind:value={editDay} required /></label><label>Mealtime<select bind:value={editSlot}>{#each slots as slot}<option>{slot}</option>{/each}</select></label></div>
          {#if dialog === 'add-plan' ? editKind === 'recipe' : editEntry?.kind === 'recipe'}<label>Servings<input bind:value={servings} placeholder="Recipe yield" /></label>{/if}
          {#if dialog === 'edit-plan' && (editEntry?.kind === 'recipe' || editEntry?.kind === 'leftover')}<label class="check-label"><input type="checkbox" bind:checked={useLatest} /> Use the latest saved recipe version</label>{/if}
          <div class="dialog-actions">{#if dialog === 'edit-plan' && editEntry}<button type="button" class="quiet" disabled={busy || !isOnline} onclick={async () => { if (editEntry && await dispatch({ type: 'plan-remove', id: editEntry.id, expectedVersion: editEntry.version })) close(); }}>Remove meal</button>{/if}<button class="primary" disabled={busy || !isOnline}>Save</button></div>
        </form>
      {:else if dialog === 'paste'}
        <form class="stack" onsubmit={paste}><label>Recipe link<input type="url" bind:value={pasteUrl} placeholder="https://…" required /></label><p>Review the title, ingredients, and directions before saving.</p><div class="dialog-actions"><button type="button" class="secondary" onclick={() => showEditor(undefined, { ...originalNew(), sourceUrl: pasteUrl })}>Add by hand</button><button class="primary" disabled={busy}>Import link</button></div></form>
      {:else if dialog === 'csv'}
        <label>Recipe CSV<input type="file" accept=".csv,text/csv" onchange={selectCsv} /></label>
        {#if csvRows.length}<ul class="import-rows">{#each csvRows as item (item.index)}<li><label class="check-label"><input type="checkbox" bind:checked={item.selected} disabled={!!item.error && !item.error.startsWith('Source URL')} /> {item.recipe.title || `Row ${item.index}`}</label>{#if item.error}<small>{item.error}</small>{/if}</li>{/each}</ul><button class="primary" disabled={busy || !csvRows.some((item) => item.selected)} onclick={async () => {
          for (const row of csvRows.filter((item) => item.selected)) if (await dispatch({ type: 'recipe-save', id: crypto.randomUUID(), expectedRevision: null, content: $state.snapshot(row.recipe), labels: [...row.labels], personalNotes: '' })) row.selected = false;
          if (!csvRows.some((item) => item.selected)) close();
        }}>Import selected recipes</button>{/if}
      {:else if dialog === 'range'}
        <form class="stack" onsubmit={async (event) => { event.preventDefault(); if (await dispatch({ type: 'list-range', start: targetStart, end: targetEnd })) close(); }}><div class="form-grid"><label>From<input type="date" bind:value={targetStart} required /></label><label>To<input type="date" bind:value={targetEnd} min={targetStart} required /></label></div><button class="primary" disabled={busy}>Update dates</button></form>
      {:else if dialog === 'copy'}
        <form class="stack" onsubmit={async (event) => { event.preventDefault(); if (await dispatch({ type: 'plan-copy-week', sourceStart: weekStart(focus), targetStart })) { jump(targetStart); close(); } }}><label>Destination start date<input type="date" bind:value={targetStart} required /></label><p>Recipes, ingredients, leftovers, and notes will be added to the destination alongside any existing meals.</p><button class="primary" disabled={busy || !isOnline}>Copy week</button></form>
      {:else if dialog === 'pantry'}
        <h3>Staples</h3><form class="quick-add" onsubmit={async (event) => { event.preventDefault(); if (await dispatch({ type: 'staple-add', id: crypto.randomUUID(), name: stapleText, storeId: '', aisle: '' })) stapleText = ''; }}><label class="sr-only" for="new-staple">New staple</label><input id="new-staple" bind:value={stapleText} required maxlength="250" placeholder="Save a frequent purchase" /><button class="primary" disabled={busy}>Save staple</button></form>
        {#each view.staples as staple (staple.id)}<div class="controls"><strong>{staple.name}</strong><button class="secondary small" onclick={() => dispatch({ type: 'manual-add', listId: view.groceries.id, id: crypto.randomUUID(), input: staple.name, storeId: staple.storeId, aisle: staple.aisle })}>Add to list</button><button class="quiet" onclick={() => dispatch({ type: 'staple-remove', id: staple.id })}>Remove</button></div>{/each}
        <h3>Stores</h3><form class="stack" onsubmit={async (event) => { event.preventDefault(); if (await dispatch({ type: 'store-save', id: crypto.randomUUID(), name: storeName, aisles: aisles.split(',').map((item) => item.trim()).filter(Boolean) })) { storeName = ''; aisles = ''; } }}><div class="form-grid"><label>Store name<input bind:value={storeName} required maxlength="250" /></label><label>Aisles<input bind:value={aisles} placeholder="Produce, Pantry, Dairy" /></label></div><button class="secondary" disabled={busy}>Add store</button></form>
        {#if view.stores.length}<h3>Ingredient placement</h3><form class="stack" onsubmit={async (event) => { event.preventDefault(); if (await dispatch({ type: 'preference-save', ingredient: placementIngredient, storeId: placementStore, aisle: placementAisle })) placementIngredient = ''; }}><label>Ingredient<input bind:value={placementIngredient} required maxlength="250" /></label><div class="form-grid"><label>Store<select bind:value={placementStore} onchange={() => placementAisle = ''} required><option value="">Select store</option>{#each view.stores as store (store.id)}<option value={store.id}>{store.name}</option>{/each}</select></label><label>Aisle<select bind:value={placementAisle}><option value="">Unassigned</option>{#each view.stores.find((store) => store.id === placementStore)?.aisles ?? [] as aisle}<option>{aisle}</option>{/each}</select></label></div><button class="secondary">Save placement</button></form>{/if}
      {:else if dialog === 'settings'}
        <div class="stack"><button class="secondary" disabled={!isOnline} onclick={download}><Download size={17} /> Export recipes</button><div><h3>Install on iPhone</h3><p>Open Fork It in Safari, tap Share, then Add to Home Screen. Open your groceries while online before heading to the store.</p></div><button class="secondary" onclick={signOut}><LogOut size={17} /> Sign out</button></div>
      {/if}
    {/if}
    {#if message}<p class="notice" role="status">{message}</p>{/if}
  </dialog>
{/if}
