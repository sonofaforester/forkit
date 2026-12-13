<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { ArrowDown, ArrowUp, BookOpen, CalendarDays, ChefHat, CloudOff, Download, ExternalLink, ForkKnife, LogOut, PanelTop, Plus, ShoppingBasket, Snowflake, Wifi, X } from '@lucide/svelte';
  import { applyOffline, canCopyPlannedEntry, canPlanOffline, isOfflineChange, pendingDependencies } from '$lib/client/optimistic';
  import { api, loadView, RequestFailure, sendCommand } from '$lib/client/requests';
  import { readRecipeInBrowser } from '$lib/client/recipe-browser';
  import { clipperAddress, readRecipeClip, type RecipeClip } from '$lib/client/recipe-clipper';
  import { downloadCsv } from '$lib/client/csv';
  import { exportRecipes, importRecipes, type ImportRow } from '$lib/client/recipe-csv';
  import { loadOffline, storeOffline, updateOffline, type GroceryBatchDraft, type OfflineRecord, type RecipeDraft } from '$lib/client/storage';
  import { watchSessionTabs } from '$lib/client/session-tabs';
  import { visibleRecipePhotos } from '$lib/client/recipe-photo-cache';
  import Groceries from '$lib/components/Groceries.svelte';
  import BatchRecipeLinks from '$lib/components/BatchRecipeLinks.svelte';
  import AppUpdate from '$lib/components/AppUpdate.svelte';
  import MetricToggle from '$lib/components/MetricToggle.svelte';
  import MealSlotLabel from '$lib/components/MealSlotLabel.svelte';
  import CalendarSharing from '$lib/components/CalendarSharing.svelte';
  import CopyWeek from '$lib/components/CopyWeek.svelte';
  import CookMode from '$lib/components/CookMode.svelte';
  import FoodLog from '$lib/components/FoodLog.svelte';
  import Household from '$lib/components/Household.svelte';
  import ShareContent from '$lib/components/ShareContent.svelte';
  import Staples from '$lib/components/Staples.svelte';
  import FreezerInventory from '$lib/components/FreezerInventory.svelte';
  import PlanTools from '$lib/components/PlanTools.svelte';
  import Planner from '$lib/components/Planner.svelte';
  import PlanRecipeBatch from '$lib/components/PlanRecipeBatch.svelte';
  import PrintButton from '$lib/components/PrintButton.svelte';
  import RecipeEditor from '$lib/components/RecipeEditor.svelte';
  import RecipePhoto from '$lib/components/RecipePhoto.svelte';
  import RecipeScan from '$lib/components/RecipeScan.svelte';
  import RecipeSections from '$lib/components/RecipeSections.svelte';
  import OfflineReadiness from '$lib/components/OfflineReadiness.svelte';
  import PlannerRecipeFilters from '$lib/components/PlannerRecipeFilters.svelte';
  import { currentGroceryStates } from '$lib/domain/grocery-volume-state';
  import { withRecipePlanningHistory } from '$lib/domain/recipe-planning-history';
  import RecipeHistory from '$lib/components/RecipeHistory.svelte';
  import Recipes from '$lib/components/Recipes.svelte';
  import type { Change, Command } from '$lib/domain/commands';
  import { addDays, defaultWeekStartsOn, displayDay, localDay, weekStart, weekdays } from '$lib/domain/dates';
  import { slots, type MealSlot, type PlanEntry, type Recipe, type RecipeContent, type Store } from '$lib/domain/model';
  import { mealColors } from '$lib/domain/meal-colors';
  import { plannerNutrientLabels, plannerNutrients, type PlannerDisplaySetting } from '$lib/domain/planner-display';
  import type { ScheduledPrepReminder } from '$lib/domain/prep-reminders';
  import { add as addQuantities, formatExactQuantity, formatQuantity, parseQuantity, type Quantity } from '$lib/domain/quantities';
  import { recipeCategoryOptions } from '$lib/domain/recipe-categories';
  import { recipesForPlanning, totalRecipeMinutes } from '$lib/domain/recipe-discovery';
  import { recipeFromText } from '$lib/domain/recipe-text';
  import { sampleRecipeDraft, sampleRecipes } from '$lib/domain/sample-recipes';
  import type { SharedContent } from '$lib/domain/shared-content';
  import './fork-it.css';

  type Session = { configured?: boolean; accountId: string | null; email: string | null; deliveryAvailable?: boolean; googleAvailable?: boolean; geminiScanAvailable?: boolean };
  type PlannedRecipe = Extract<PlanEntry, { recipe: RecipeContent }>;
  type Panel = 'recipes' | 'plan' | 'groceries';
  type Dialog = 'recipe-editor' | 'recipe-detail' | 'recipe-history' | 'add-plan' | 'add-frozen-plan' | 'edit-plan' | 'copy-plan-entry' | 'prep-reminder' | 'range' | 'reset-list' | 'pantry' | 'copy' | 'paste' | 'scan' | 'batch-links' | 'csv' | 'samples' | 'settings' | 'plan-tools' | 'freezer' | 'freezer-prep-meal' | 'cook' | 'food-log' | 'shared-menu' | null;
  let panel: Panel = $state('plan');
  let dialog: Dialog = $state(null);
  let dialogElement: HTMLDialogElement | undefined = $state();
  let recipePrintDocument: HTMLElement | undefined = $state();
  let record: OfflineRecord | null = $state(null);
  let email = $state('');
  let password = $state('');
  let account = $state<string | null>(null);
  let configured = $state(true);
  let ready = $state(false);
  let isOnline = $state(false);
  let browserConnected = $state(true);
  let canStoreOffline = $state(true);
  let googleAvailable = $state(false);
  let authReturning = false;
  let sessionTabs: ReturnType<typeof watchSessionTabs> | undefined;
  let deliveryAvailable = $state(false);
  let geminiScanAvailable = $state(false);
  let busy = $state(false);
  let syncing = $state(false);
  let message = $state('');
  let authMode: 'signin' | 'signup' = $state('signin');
  let focus = $state(localDay());
  let selectedRecipeId = $state('');
  let recipeMealId = $state('');
  let editingRecipe: Recipe | undefined = $state(undefined);
  let initialRecipe: RecipeContent | undefined = $state(undefined);
  let recoveringRecipe: RecipeDraft | undefined = $state();
  let originalNew = () => ({ title: '', description: '', sourceUrl: '', imageUrl: '', servings: null, yieldText: '', prepMinutes: null, cookMinutes: null, ingredients: [], steps: [], prepNotes: '' });
  let targetStart = $state('');
  let targetEnd = $state('');
  let resetTarget = $state<{ id: string; revision: number; start: string; end: string }>();
  let resetManual = $state(false);
  let editEntry: PlanEntry | undefined = $state(undefined);
  let editDay = $state('');
  let editSlot: MealSlot = $state('Dinner');
  let editKind: 'recipe' | 'leftover' | 'ingredient' | 'note' = $state('recipe');
  let entryTitle = $state('');
  let chooseRecipe = $state('');
  let plannerRecipeCollection = $state('all');
  let plannerRecipeQuery = $state('');
  let batchPlanning = $state(false);
  let servings = $state('');
  let scaleText = $state('');
  let allowDuplicate = $state(false);
  let useLatest = $state(false);
  let copyAsLeftover = $state(false);
  let freezerExtraPortions = $state<number | undefined>();
  let editingPrep = $state<ScheduledPrepReminder>();
  let pasteUrl = $state('');
  let pastedRecipeText = $state('');
  let pasteCandidates: RecipeContent[] = $state([]);
  let pendingDraft: RecipeContent | undefined = $state(undefined);
  let importNotes: string[] = $state([]);
  let pasteEpoch = 0;
  let scanStatus = $state('');
  let clipper = $state('');
  let recipeClip: RecipeClip | undefined = $state();
  let csvRows: (ImportRow & { id: string })[] = $state([]);
  let csvImporting = $state(false);
  let batchLinkSaving = $state(false);
  const importSaving = $derived(dialog === 'csv' ? csvImporting : dialog === 'batch-links' && batchLinkSaving);
  const csvSelected = $derived(csvRows.filter((row) => row.selected).length);
  let storeName = $state('');
  let aisles = $state('');
  let editedStore: Store | undefined = $state();
  let editedAisles: { original: string; name: string }[] = $state([]);
  let defaultStoreChoice = $state('');
  let originalDefaultStore = $state('');
  let placementIngredient = $state('');
  let placementStore = $state('');
  let placementAisle = $state('');
  let cooking: { key: string; recipe: RecipeContent; servings: Quantity | null }[] = $state([]);
  let cookingKey = $state('');
  let requestedWorkspace = $state<string | undefined>(undefined);
  let joinToken = $state('');
  let shareToken = $state('');
  let incomingMenu: Extract<SharedContent, { kind: 'menu' }> | undefined = $state(undefined);
  let savingSharedMenu = $state(false);
  let sharedMenuIssue = $state('');

  function optimisticView(value: OfflineRecord | null) {
    if (!value) return;
    const base = { ...value.view, groceries: { ...value.view.groceries, generatedState: currentGroceryStates(value.view.groceries.generatedState) } };
    const optimistic = value.pending.reduce((current, command) => applyOffline(current, command.change), base);
    if (!optimistic?.planningHistoryOutsideSnapshot || optimistic.plan === value?.view.plan) return optimistic;
    return { ...optimistic, recipes: withRecipePlanningHistory(optimistic.recipes, optimistic.plan, optimistic.planningHistoryOutsideSnapshot) };
  }
  const view = $derived(optimisticView(record));
  const currentDate = $derived(localDay(new Date(), view?.timeZone));
  const metricUnits = $derived(view?.metricUnits ?? false);
  const weekStartsOn = $derived(view?.weekStartsOn ?? defaultWeekStartsOn);
  const canShop = $derived.by(() => canStoreOffline || (isOnline && !record?.pending.length));
  const canSavePlan = $derived(canShop && (isOnline || dialog === 'add-plan' || (!!editEntry && canPlanOffline(editEntry))));
  const planRecipes = $derived(recipesForPlanning(view?.recipes ?? [], plannerRecipeQuery, plannerRecipeCollection, view?.savedSearches ?? [], currentDate));
  const hasAvailableFrozen = $derived(view?.freezer.some(({ available }) => available > 0) ?? false);
  const libraryRecipe = $derived(view?.recipes.find((recipe) => recipe.id === selectedRecipeId));
  const recipeMeal = $derived(view?.plan.find((entry): entry is PlannedRecipe => entry.id === recipeMealId && 'recipe' in entry && !!entry.recipe));
  const editRecipeId = $derived.by(() => editEntry && 'recipeId' in editEntry ? editEntry.recipeId : undefined);
  const editLibraryRecipe = $derived(view?.recipes.find((recipe) => recipe.id === editRecipeId && !recipe.onlyMe));
  const selected = $derived(recipeMeal?.recipe ?? libraryRecipe);
  const dialogTitle = $derived.by(() => ({
    'recipe-editor': editingRecipe ? 'Edit recipe' : initialRecipe ? 'Review recipe' : 'New recipe',
    'recipe-detail': selected?.title ?? 'Recipe unavailable',
    'recipe-history': 'Recipe version history',
    'add-frozen-plan': 'Plan frozen meal',
    'add-plan': batchPlanning ? 'Plan multiple recipes' : 'Add to plan',
    'edit-plan': editEntry?.title ?? 'Edit plan',
    'freezer-prep-meal': 'Prep for freezer',
    'copy-plan-entry': copyAsLeftover ? 'Plan as leftover' : 'Duplicate plan entry',
    'prep-reminder': 'Prep reminder', range: 'Shopping dates', 'reset-list': 'Reset grocery list',
    pantry: 'Stores & staples', copy: 'Copy week', paste: 'Import from a link', scan: 'Scan recipe', 'batch-links': 'Import multiple links', csv: 'Import recipes from CSV', samples: 'Sample recipes',
    settings: 'Settings', 'plan-tools': 'Planning tools', freezer: 'Freezer', 'food-log': 'Food log',
    cook: (cooking.find(({ key }) => key === cookingKey) ?? cooking[0])?.recipe.title ?? 'Cook mode',
    'shared-menu': incomingMenu?.title ?? 'Shared menu'
  })[dialog ?? 'settings']);
  const requestedServings = $derived(parseQuantity(scaleText));
  const previewServings = $derived(selected?.servings && requestedServings && requestedServings.numerator > 0 ? requestedServings : selected?.servings);
  const tabItems = [{ id: 'recipes', label: 'Recipes', Icon: BookOpen }, { id: 'plan', label: 'Plan', Icon: CalendarDays }, { id: 'groceries', label: 'Groceries', Icon: ShoppingBasket }] as const;

  function describe(cause: unknown) { return cause instanceof Error ? cause.message : 'Something went wrong. Try again.'; }
  function close() {
    pasteEpoch++;
    dialogElement?.close();
    dialog = null;
  }
  function showDialog(node: HTMLDialogElement) {
    node.showModal();
    node.querySelector<HTMLElement>('#active-dialog-title')?.focus({ preventScroll: true });
    const viewport = window.visualViewport;
    function fitViewport() {
      if (!viewport || viewport.scale !== 1) return;
      node.style.setProperty('--dialog-viewport-height', `${viewport.height}px`);
      node.style.setProperty('--dialog-viewport-top', `${viewport.offsetTop}px`);
    }
    fitViewport();
    viewport?.addEventListener('resize', fitViewport);
    viewport?.addEventListener('scroll', fitViewport);
    return { destroy() {
      viewport?.removeEventListener('resize', fitViewport);
      viewport?.removeEventListener('scroll', fitViewport);
    } };
  }

  async function focusDialogHeading() {
    await tick();
    dialogElement?.querySelector<HTMLElement>('.dialog-scroll')?.scrollTo({ top: 0 });
    dialogElement?.querySelector<HTMLElement>('#active-dialog-title')?.focus({ preventScroll: true });
  }

  async function persist(next: OfflineRecord | null) {
    await storeOffline(next);
    record = next;
  }

  async function lockOfflineAccess(reason?: string) {
    account = null;
    isOnline = false;
    close();
    try {
      if (record && !record.needsSignIn) {
        const { accountId, workspaceId } = record.view;
        record = { ...record, needsSignIn: true };
        record = await updateOffline((stored) => stored?.view.accountId === accountId && stored.view.workspaceId === workspaceId
          ? { ...stored, needsSignIn: true } : stored);
      }
      if (reason) message = reason;
    } catch (cause) { message = describe(cause); }
  }

  function hidePreviousSession() {
    account = null; record = null; isOnline = false; requestedWorkspace = undefined; message = '';
    close();
  }

  async function refresh(onRejected?: (operationId: string) => void, visibleBatchId?: string) {
    if (syncing) return;
    syncing = true;
    const stamp = sessionTabs?.current() ?? '';
    const isCurrent = () => stamp === (sessionTabs?.current() ?? '');
    if (record && (record.sessionStamp ?? '') !== stamp) hidePreviousSession();
    try {
      try {
        const saved = await loadOffline();
        if (!isCurrent()) return;
        record = saved;
        canStoreOffline = true;
      }
      catch { canStoreOffline = false; }
      const session = await api<Session>('/api/session');
      if (!isCurrent()) return;
      configured = session.configured ?? true;
      deliveryAvailable = session.deliveryAvailable ?? false;
      geminiScanAvailable = session.geminiScanAvailable ?? false;
      googleAvailable = session.googleAvailable ?? false;
      authReturning = false;
      if (!session.accountId) {
        await lockOfflineAccess(record ? 'Sign back into the same account to sync this device.' : undefined);
        return;
      }
      if (record && record.view.accountId !== session.accountId) {
        if (record.pending.length || record.recipeDrafts?.length || record.groceryBatchDrafts?.length) {
          await lockOfflineAccess('Offline changes belong to a different account. Sign out and return to that account to sync them.');
          account = session.accountId;
          return;
        }
        close();
        await persist(null);
        if (!isCurrent()) return;
      }
      account = session.accountId;
      const settled = new Set<string>();
      const rejectedRecipes = new Map<string, RecipeDraft>();
      const rejectedGroceryBatches = new Map<string, GroceryBatchDraft>();
      for (const command of canStoreOffline ? record?.pending.slice() ?? [] : []) {
        const reject = () => {
          onRejected?.(command.operationId);
          if (command.change.type === 'recipe-save') rejectedRecipes.set(command.change.id, $state.snapshot(command.change));
          if (command.change.type === 'manual-add-batch' && command.operationId !== visibleBatchId) {
            rejectedGroceryBatches.set(command.operationId, { id: command.operationId, inputs: command.change.items.map(({ input }) => input) });
          }
        };
        try {
          const result = await sendCommand(command, session.accountId);
          if (!isCurrent()) return;
          if (result.status === 'review') {
            reject();
            message = result.message ?? 'A pending edit needs review.';
          }
        } catch (cause) {
          if (!isCurrent()) return;
          if (!(cause instanceof RequestFailure) || cause.status >= 500 || cause.status === 401) throw cause;
          reject();
          message = describe(cause);
        }
        settled.add(command.operationId);
      }
      const preferred = requestedWorkspace ?? record?.view.workspaceId;
      const loaded = await loadView(focus, preferred).catch(async (cause) => {
        if (!isCurrent() || !(cause instanceof RequestFailure) || cause.status !== 403 || !preferred) throw cause;
        if (record?.view.workspaceId === preferred) await persist(null);
        requestedWorkspace = undefined;
        message = 'That kitchen is no longer available. Your default kitchen is open.';
        return loadView(focus);
      });
      if (!isCurrent()) return;
      if (loaded.accountId !== session.accountId) throw new RequestFailure(401, 'The signed-in account changed during sync.');
      const nextSnapshot = (draft: OfflineRecord | null) => {
        if (!isCurrent()) return draft;
        if (draft && draft.view.accountId !== loaded.accountId && draft.pending.length) return draft;
        const sameKitchen = draft?.view.accountId === loaded.accountId && draft.view.workspaceId === loaded.workspaceId;
        const recipeDrafts = sameKitchen ? new Map((draft.recipeDrafts ?? []).map((recipe) => [recipe.id, recipe])) : new Map<string, RecipeDraft>();
        if (sameKitchen) for (const [id, recipe] of rejectedRecipes) recipeDrafts.set(id, recipe);
        const groceryBatchDrafts = sameKitchen ? new Map((draft.groceryBatchDrafts ?? []).map((batch) => [batch.id, batch])) : new Map<string, GroceryBatchDraft>();
        if (sameKitchen) for (const [id, batch] of rejectedGroceryBatches) groceryBatchDrafts.set(id, batch);
        // Publish the server view and settle its queued edits together so the old
        // snapshot cannot briefly replace the optimistic shopping state.
        return { view: loaded, pending: sameKitchen ? draft.pending.filter((item) => !settled.has(item.operationId)) : [],
          photos: sameKitchen ? visibleRecipePhotos(draft.photos, loaded) : [], recipeDrafts: [...recipeDrafts.values()],
          groceryBatchDrafts: [...groceryBatchDrafts.values()], syncedAt: Date.now(), sessionStamp: stamp };
      };
      if (canStoreOffline) {
        try {
          const saved = await updateOffline(nextSnapshot);
          if (!isCurrent()) return;
          record = saved;
        }
        catch { canStoreOffline = false; record = nextSnapshot(record); }
      } else record = nextSnapshot(record);
      if (rejectedRecipes.size) message = `${message ? `${message} ` : ''}Your unsynced recipe changes are saved under Offline recipe drafts in Recipes.`;
      if (rejectedGroceryBatches.size) message = `${message ? `${message} ` : ''}Review the saved batch in Groceries.`;
      isOnline = true;
    } catch (cause) {
      if (!isCurrent()) return;
      isOnline = false;
      if (cause instanceof RequestFailure && cause.status === 401) {
        await lockOfflineAccess('Sign back into the same account to sync this device.');
      } else if (cause instanceof RequestFailure || (!record && browserConnected)) message = describe(cause);
      else if (!account && record && !record.needsSignIn && !authReturning && (record.sessionStamp ?? '') === stamp) account = record.view.accountId;
    } finally {
      syncing = false;
      ready = true;
      if (!isCurrent() && browserConnected) void refresh();
    }
  }

  onMount(() => {
    const link = new URL(location.href);
    const token = link.searchParams.get('join');
    const share = link.searchParams.get('share');
    const hasCapture = link.hash.startsWith('#recipe-source=') || link.searchParams.has('import');
    const authResult = link.searchParams.get('auth_result');
    browserConnected = navigator.onLine;
    sessionTabs = watchSessionTabs(() => {
      hidePreviousSession();
      if (browserConnected) void refresh();
    });
    if (authResult) {
      authReturning = true;
      if (authResult === 'signed-in') sessionTabs.changed();
      if (authResult === 'canceled') message = 'Google sign-in was canceled. You can try again.';
      if (authResult === 'failed') message = 'Sign-in could not be completed. Try again or use your email and password.';
      link.searchParams.delete('auth_result');
      history.replaceState(history.state, '', link);
    }
    clipper = clipperAddress(link.origin);
    if (hasCapture) {
      recipeClip = readRecipeClip(link);
      history.replaceState(history.state, '', link);
    }
    if (share && /^[a-f0-9]{64}$/.test(share)) {
      shareToken = share;
      link.searchParams.delete('share');
      history.replaceState(history.state, '', link);
    }
    if (token && /^[0-9a-f]{64}$/.test(token)) {
      joinToken = token;
      link.searchParams.delete('join');
      history.replaceState(history.state, '', link);
    }
    void refresh();
    const gone = () => { browserConnected = false; isOnline = false; };
    const connected = () => { browserConnected = true; void refresh(); };
    const visible = () => { if (document.visibilityState === 'visible') void refresh(); };
    window.addEventListener('online', connected);
    window.addEventListener('offline', gone);
    document.addEventListener('visibilitychange', visible);
    return () => { sessionTabs?.close(); window.removeEventListener('online', connected); window.removeEventListener('offline', gone); document.removeEventListener('visibilitychange', visible); };
  });

  async function authenticate(event: SubmitEvent) {
    event.preventDefault(); message = ''; busy = true;
    try {
      const session = await api<Session>('/api/session', 'POST', { action: authMode, email, password });
      password = '';
      if (session.accountId) { sessionTabs?.changed(); await refresh(); }
      else message = 'Check your email to confirm the account, then sign in.';
    } catch (cause) { message = describe(cause); }
    finally { busy = false; }
  }

  async function signOut() {
    if (!isOnline) { message = 'Reconnect to sign out.'; return; }
    if (busy || syncing) return;
    syncing = true;
    const active = record;
    try {
      try {
        const pending = await updateOffline((saved) => saved && (saved.pending.length || saved.recipeDrafts?.length || saved.groceryBatchDrafts?.length) ? saved : null);
        if (pending) {
          if (!window.confirm('This device has unsynced changes. Clear them and sign out?')) return;
          await persist(null);
        } else record = null;
      }
      catch { message = 'Browser storage must be available to clear private data before signing out.'; return; }
      await api('/api/session', 'DELETE');
      account = null; requestedWorkspace = undefined; isOnline = false; close();
      sessionTabs?.changed();
      const signedOutStamp = sessionTabs?.current();
      // Another tab could have refreshed the old session while sign-out was in flight.
      await updateOffline((saved) => sessionTabs?.current() === signedOutStamp ? null : saved);
      if (active) {
        try { localStorage.removeItem(`fork-it-cooking:${active.view.accountId}:${active.view.workspaceId}`); } catch { /* Cooking progress is unavailable if browser storage is blocked. */ }
      }
    }
    catch (cause) { message = describe(cause); }
    finally { syncing = false; }
    if (account && !record) await refresh();
  }

  async function switchSignedInAccount() {
    try {
      await api('/api/session', 'DELETE');
      account = null; isOnline = false; message = 'Sign back into the original account to sync this device.';
      sessionTabs?.changed();
      await refresh();
    } catch (cause) { message = describe(cause); }
  }

  async function signInWithGoogle() {
    busy = true; message = '';
    try {
      const { url } = await api<{ url: string }>('/auth/google', 'POST', { join: joinToken || undefined, share: shareToken || undefined });
      location.assign(url);
    } catch (cause) { message = describe(cause); busy = false; }
  }

  async function dispatch(change: Change, operationId: string = crypto.randomUUID(), recoveredBatchId?: string): Promise<boolean> {
    if (!record || record.needsSignIn || account !== record.view.accountId || busy || syncing) return false;
    const sessionStamp = sessionTabs?.current() ?? '';
    if ((record.sessionStamp ?? '') !== sessionStamp) return false;
    const command: Command = { operationId, workspaceId: record.view.workspaceId, change: $state.snapshot(change) };
    const offlineChange = !!view && isOfflineChange(view, change);
    message = '';
    busy = true;
    try {
      if (canStoreOffline && offlineChange) {
        const owner = record.view.accountId;
        const workspace = record.view.workspaceId;
        try {
          const queued = await updateOffline((stored) => {
            if (!stored || stored.needsSignIn || stored.view.accountId !== owner || stored.view.workspaceId !== workspace
              || (sessionTabs?.current() ?? '') !== sessionStamp || (stored.sessionStamp ?? '') !== sessionStamp) return stored;
            if (recoveredBatchId && !stored.groceryBatchDrafts?.some(({ id }) => id === recoveredBatchId)) return stored;
            const after = pendingDependencies(stored.view, stored.pending, command.change);
            return { ...stored, pending: [...stored.pending, after.length ? { ...command, after } : command],
              groceryBatchDrafts: recoveredBatchId ? stored.groceryBatchDrafts?.filter(({ id }) => id !== recoveredBatchId) : stored.groceryBatchDrafts };
          });
          if (!queued?.pending.some((item) => item.operationId === command.operationId)) {
            message = recoveredBatchId ? 'This saved batch changed. Reload Groceries and try again.' : 'This device changed accounts or kitchens. Reload before editing.';
            return false;
          }
          record = queued;
        } catch {
          canStoreOffline = false;
          message = isOnline ? 'Offline storage is unavailable. Try the edit again while online.' : 'Reconnect to make this change.';
          return false;
        }
        let accepted = true;
        if (isOnline) await refresh((rejected) => { if (rejected === operationId) accepted = false; },
          change.type === 'manual-add-batch' && !recoveredBatchId ? operationId : undefined);
        return accepted;
      }
      if (!isOnline) { message = 'Reconnect to make this change.'; return false; }
      if (offlineChange && !canStoreOffline && record.pending.length) { message = 'Sync pending edits before making another change.'; return false; }
      const result = await sendCommand(command, record.view.accountId);
      if (result.status === 'review') {
        message = result.message ?? 'This edit needs review.';
        if (change.type === 'freezer-adjust' || change.type === 'freezer-plan' || change.type === 'freezer-prep-from-plan') await refresh();
        return false;
      }
      if (recoveredBatchId) await discardGroceryBatch(recoveredBatchId);
      await refresh();
      return true;
    } catch (cause) {
      if (cause instanceof RequestFailure && cause.status === 401) {
        await lockOfflineAccess('Sign back into the same account to sync this device.');
      } else message = describe(cause);
      return false;
    }
    finally { busy = false; }
  }

  function showEditor(recipe?: Recipe, draft?: RecipeContent) {
    editingRecipe = recipe; initialRecipe = draft; recoveringRecipe = undefined; allowDuplicate = false; importNotes = []; dialog = 'recipe-editor';
  }

  function reviewRecipeDraft(draft: RecipeDraft) {
    const current = view?.recipes.find(({ id }) => id === draft.id);
    showEditor(current, draft.content);
    recoveringRecipe = draft;
    importNotes = [current ? 'Review your offline changes and save them as a new version of this recipe.' : 'Review your offline changes and save them as a new recipe.'];
    message = '';
  }

  async function clearRecipeDraft(draft: RecipeDraft) {
    const active = record;
    if (!active || active.needsSignIn) return;
    const matches = (saved: OfflineRecord | null): saved is OfflineRecord => !!saved && saved.sessionStamp === active.sessionStamp && !saved.needsSignIn
      && saved.view.accountId === active.view.accountId && saved.view.workspaceId === active.view.workspaceId;
    try {
      const saved = await updateOffline((snapshot) => matches(snapshot) ? {
        ...snapshot, recipeDrafts: snapshot.recipeDrafts?.filter((entry) => entry.id !== draft.id || entry.revisionId !== draft.revisionId)
      } : snapshot);
      if (matches(saved) && matches(record) && (sessionTabs?.current() ?? '') === (active.sessionStamp ?? '')) record = { ...record, recipeDrafts: saved.recipeDrafts };
    } catch { message = 'This device could not clear the offline recipe draft.'; }
  }

  async function discardGroceryBatch(id: string) {
    const active = record;
    if (!active || active.needsSignIn) return;
    const matches = (saved: OfflineRecord | null): saved is OfflineRecord => !!saved && saved.sessionStamp === active.sessionStamp && !saved.needsSignIn
      && saved.view.accountId === active.view.accountId && saved.view.workspaceId === active.view.workspaceId;
    try {
      const saved = await updateOffline((snapshot) => matches(snapshot) ? {
        ...snapshot, groceryBatchDrafts: snapshot.groceryBatchDrafts?.filter((batch) => batch.id !== id)
      } : snapshot);
      if (matches(saved) && matches(record) && (sessionTabs?.current() ?? '') === (active.sessionStamp ?? '')) record = { ...record, groceryBatchDrafts: saved.groceryBatchDrafts };
    } catch { message = 'This device could not clear the saved grocery batch.'; }
  }

  function startPaste(url = '') {
    pasteEpoch++;
    pasteUrl = url; pastedRecipeText = ''; pasteCandidates = []; pendingDraft = undefined; scanStatus = ''; message = '';
    dialog = 'paste';
  }

  async function reviewClip() {
    if (!recipeClip) return;
    const { sourceUrl, data } = recipeClip;
    recipeClip = undefined;
    startPaste(sourceUrl);
    if (!data) return;
    const epoch = pasteEpoch;
    busy = true;
    try { await reviewRecipeData(data, 'json', sourceUrl, epoch); }
    catch (cause) { if (epoch === pasteEpoch) message = describe(cause); }
    finally { busy = false; }
  }

  function reviewImported(recipe: RecipeContent, keepBoth = false) {
    pasteCandidates = [];
    if (!keepBoth && recipe.sourceUrl && view?.recipes.some((item) => item.sourceUrl === recipe.sourceUrl)) {
      pendingDraft = recipe;
      return;
    }
    pendingDraft = undefined;
    showEditor(undefined, recipe);
    allowDuplicate = keepBoth;
    importNotes = [
      !recipe.ingredients.length ? 'Ingredients could not be read.' : recipe.ingredients.some((ingredient) => !ingredient.amount) ? 'Review ingredient lines with no parsed quantity.' : '',
      !recipe.steps.length ? 'Directions could not be read.' : '',
      !recipe.servings ? 'Servings were not available.' : '',
      recipe.prepMinutes === null || recipe.cookMinutes === null ? 'Some cooking times were not available.' : ''
    ].filter(Boolean);
  }

  function showCandidates(recipes: RecipeContent[]) {
    if (recipes.length === 1) reviewImported(recipes[0]);
    else pasteCandidates = recipes;
  }

  function reviewScannedRecipe(recipe: RecipeContent, unreadable?: boolean) {
    reviewImported(recipe);
    if (unreadable) importNotes.unshift('Some text was hard to read. Compare the draft with your photos before saving.');
    if (!recipe.title) importNotes.unshift('Enter the recipe title before saving.');
    void focusDialogHeading();
  }
  async function saveViewedPhoto(source: string, image: Blob) {
    if (!record || !canStoreOffline) return;
    const { accountId, workspaceId } = record.view;
    const stamp = sessionTabs?.current() ?? '';
    const canSave = (draft: OfflineRecord | null): draft is OfflineRecord =>
      !!draft && !draft.needsSignIn && draft.view.accountId === accountId && draft.view.workspaceId === workspaceId
      && account === accountId && (draft.sessionStamp ?? '') === stamp && (sessionTabs?.current() ?? '') === stamp;
    try {
      const bytes = await image.arrayBuffer();
      const saved = await updateOffline((draft) => {
        if (!canSave(draft)) return draft;
        const photos = [{ source, bytes }, ...(draft.photos ?? []).filter((photo) => photo.source !== source)];
        return { ...draft, photos: visibleRecipePhotos(photos, draft.view) };
      });
      if (canSave(record) && canSave(saved)) record = { ...record, photos: saved.photos };
    } catch { /* A photo can still be shown when offline storage is unavailable. */ }
  }

  function setMetricUnits(metric: boolean) {
    return dispatch({ type: 'unit-display', metric });
  }

  function plannerDisplayEnabled(setting: PlannerDisplaySetting) {
    return view?.plannerDisplay?.[setting] ?? setting === 'servings';
  }

  function openRecipe(recipe: Recipe) {
    selectedRecipeId = recipe.id;
    recipeMealId = '';
    scaleText = recipe.servings ? formatQuantity(recipe.servings) : '';
    dialog = 'recipe-detail';
  }

  function returnToRecipe() {
    if (!libraryRecipe) { close(); return; }
    openRecipe(libraryRecipe);
    void focusDialogHeading();
  }

  async function restoreRecipe(sourceRevision: string, expectedRevision: string) {
    if (!view || !libraryRecipe) return;
    const { workspaceId } = view;
    const { id } = libraryRecipe;
    const restored = await dispatch({ type: 'recipe-restore', id, sourceRevision, expectedRevision });
    if (restored && dialog === 'recipe-history' && view?.workspaceId === workspaceId && selectedRecipeId === id) {
      message = 'Recipe version restored.';
      returnToRecipe();
    }
  }

  function openPlannedRecipe(entry: PlannedRecipe) {
    selectedRecipeId = '';
    recipeMealId = entry.id;
    const amount = entry.servings ?? entry.recipe.servings;
    scaleText = amount ? formatQuantity(amount) : '';
    dialog = 'recipe-detail';
    void focusDialogHeading();
  }

  function addPlan(day: string, slot: MealSlot, recipe?: Recipe) {
    plannerRecipeCollection = 'all';
    plannerRecipeQuery = '';
    batchPlanning = false;
    editDay = day; editSlot = slot; editKind = 'recipe'; entryTitle = ''; chooseRecipe = recipe?.id ?? view?.recipes.find((item) => !item.onlyMe)?.id ?? '';
    servings = recipe ? scaleText : ''; dialog = 'add-plan';
  }

  function changePlanRecipeFilters(query: string, collection: string) {
    plannerRecipeQuery = query;
    plannerRecipeCollection = collection;
    if (!planRecipes.some(({ id }) => id === chooseRecipe)) { chooseRecipe = ''; servings = ''; }
  }

  function updatePlan(entry: PlanEntry) {
    editEntry = entry; editDay = entry.day; editSlot = entry.slot; useLatest = false;
    entryTitle = entry.title;
    servings = entry.kind === 'recipe' && entry.servings ? formatExactQuantity(entry.servings) : '';
    dialog = 'edit-plan';
  }

  function openFreezerPrep() {
    freezerExtraPortions = 4;
    message = '';
    dialog = 'freezer-prep-meal';
    void focusDialogHeading();
  }

  function backToPrepMeal() {
    const entry = view?.plan.find(({ id }) => id === editEntry?.id);
    if (!entry) { close(); return; }
    updatePlan(entry);
    void focusDialogHeading();
  }

  async function saveFreezerPrep(event: SubmitEvent) {
    event.preventDefault();
    const entry = editEntry;
    const portions = freezerExtraPortions;
    if (!entry || entry.kind !== 'recipe' || !entry.recipe.servings || portions === undefined || !isOnline) return;
    if (await dispatch({ type: 'freezer-prep-from-plan', id: crypto.randomUUID(), sourceId: entry.id, expectedVersion: entry.version, portions })) {
      close();
      jump(entry.day);
      message = 'Freezer batch and prep meal added.';
    }
  }

  function openPlanCopy(entry: PlanEntry, asLeftover: boolean) {
    editEntry = entry;
    editDay = addDays(entry.day, 1);
    editSlot = entry.slot;
    copyAsLeftover = asLeftover;
    dialog = 'copy-plan-entry';
    void focusDialogHeading();
  }

  function openPrepReminder(reminder: ScheduledPrepReminder) {
    editingPrep = reminder;
    editDay = reminder.day;
    entryTitle = reminder.reminder.text;
    dialog = 'prep-reminder';
    void focusDialogHeading();
  }

  async function updatePrepReminder(remove: boolean) {
    if (!editingPrep || !canShop) return;
    const { mealId, reminder, mealVersion } = editingPrep;
    const day = editDay;
    const note = remove ? null : { id: crypto.randomUUID(), day, title: entryTitle };
    if (await dispatch({ type: 'prep-reminder-edit', mealId, reminderId: reminder.id, expectedVersion: mealVersion, note })) {
      close();
      if (note) jump(day);
    }
  }

  async function savePlanCopy(event: SubmitEvent) {
    event.preventDefault();
    if (!canShop || !editEntry || !canCopyPlannedEntry(editEntry, copyAsLeftover)) return;
    const day = editDay;
    if (await dispatch({ type: 'plan-copy-entry', id: crypto.randomUUID(), sourceId: editEntry.id, expectedVersion: editEntry.version,
      day, slot: editSlot, asLeftover: copyAsLeftover })) {
      close();
      jump(day);
    }
  }

  function openMeal(entry: PlanEntry) {
    panel = 'plan';
    jump(entry.day);
    updatePlan(entry);
    void focusDialogHeading();
  }

  function openCooking(recipe: RecipeContent, key: string, planned?: PlannedRecipe) {
    cookingKey = planned ? `${planned.id}/${planned.revisionId}` : key;
    cooking = planned ? (view?.plan ?? []).flatMap((entry) => entry.day === planned.day && entry.slot === planned.slot && 'recipe' in entry && entry.recipe
      ? [{ key: `${entry.id}/${entry.revisionId}`, recipe: entry.recipe, servings: entry.servings }] : [])
      : [{ key, recipe, servings: parseQuantity(scaleText) ?? recipe.servings }];
    dialog = 'cook';
  }

  async function savePlan(event: SubmitEvent) {
    event.preventDefault();
    if (!canSavePlan) return;
    const amount = servings.trim() ? parseQuantity(servings) : null;
    if (servings.trim() && (!amount || amount.numerator < 1)) { message = 'Enter a positive serving quantity.'; return; }
    const chosen = dialog === 'edit-plan' ? editLibraryRecipe : view?.recipes.find((recipe) => recipe.id === chooseRecipe && !recipe.onlyMe);
    if ((dialog === 'add-plan' && (editKind === 'recipe' || editKind === 'leftover')) || (dialog === 'edit-plan' && useLatest)) {
      if (!chosen) { message = 'Choose an available recipe first.'; return; }
    }
    const baseRecipe = dialog === 'edit-plan' && editEntry && 'recipe' in editEntry && !useLatest ? editEntry.recipe : chosen;
    if ((dialog === 'edit-plan' ? editEntry?.kind === 'recipe' : editKind === 'recipe') && amount && !baseRecipe?.servings) {
      message = 'Save the original servings on the recipe before scaling this meal.';
      return;
    }
    const change: Change = dialog === 'edit-plan' && editEntry
      ? { type: 'plan-edit', id: editEntry.id, day: editDay, slot: editSlot, expectedVersion: editEntry.version, servings: amount, useLatestRecipe: useLatest,
          ...(useLatest ? { recipeRevisionId: chosen?.revisionId } : {}),
          ...(editEntry.kind === 'note' || editEntry.kind === 'ingredient' ? { title: entryTitle } : {}) }
      : { type: 'plan-add', id: crypto.randomUUID(), day: editDay, slot: editSlot, kind: editKind,
          ...(['recipe', 'leftover'].includes(editKind) ? { recipeId: chosen?.id, recipeRevisionId: chosen?.revisionId } : { title: entryTitle }),
          ...(editKind === 'recipe' ? { servings: amount } : {}) };
    if (await dispatch(change)) close();
  }

  async function removePlan(entry: PlanEntry) {
    if (entry.kind === 'frozen' && !entry.completed) {
      const portions = entry.servings ? formatQuantity(entry.servings) : '';
      const reserve = portions === '1' ? '1 portion' : portions ? `${portions} portions` : 'the reserved portions';
      if (!confirm(`Remove this meal and its thaw reminder? This returns ${reserve} to the freezer.`)) return;
    }
    if (await dispatch({ type: 'plan-remove', id: entry.id, expectedVersion: entry.version })) close();
  }

  async function movePlan(entry: PlanEntry, day: string, slot: MealSlot) {
    if (await dispatch({ type: 'plan-edit', id: entry.id, expectedVersion: entry.version, day, slot })) {
      message = `Moved ${entry.title} to ${slot} on ${displayDay(day, { weekday: 'long', month: 'short', day: 'numeric' })}.`;
    }
  }

  function editStore(store?: Store) {
    editedStore = store;
    storeName = store?.name ?? '';
    editedAisles = (store?.aisles ?? []).map((name) => ({ original: name, name }));
    aisles = '';
  }

  function openPantry() {
    editStore();
    originalDefaultStore = view?.groceries.defaultStoreId ?? '';
    defaultStoreChoice = originalDefaultStore;
    dialog = 'pantry';
  }

  async function saveDefaultStore(event: SubmitEvent) {
    event.preventDefault();
    if (await dispatch({ type: 'store-default', storeId: defaultStoreChoice, previousStoreId: originalDefaultStore })) {
      originalDefaultStore = defaultStoreChoice;
      message = 'Default grocery store updated.';
    } else if (isOnline) {
      await refresh();
      originalDefaultStore = view?.groceries.defaultStoreId ?? '';
      defaultStoreChoice = originalDefaultStore;
    }
  }

  async function saveStore(event: SubmitEvent) {
    event.preventDefault();
    const previous = editedStore;
    const names = [...editedAisles.map(({ name }) => name), ...aisles.split(',').filter((name) => name.trim())].map((name) => name.trim());
    if (names.some((name) => !name) || new Set(names).size !== names.length) { message = 'Give each aisle a distinct name.'; return; }
    if (previous && editedAisles.length < previous.aisles.length && !confirm('Remove the selected aisles? Their groceries and staples will stay in this store without an assigned aisle.')) return;
    if (await dispatch({ type: 'store-save', id: previous?.id ?? crypto.randomUUID(), name: storeName, aisles: names,
      retainedAisles: previous && editedAisles.map(({ original }) => original),
      previous: previous && { name: previous.name, aisles: [...previous.aisles] } })) {
      if (previous?.id === placementStore) placementAisle = '';
      editStore();
    }
  }

  function moveAisle(index: number, offset: number) {
    const next = [...editedAisles];
    const [aisle] = next.splice(index, 1);
    next.splice(index + offset, 0, aisle);
    editedAisles = next;
  }

  async function removeAisle(index: number, button: HTMLButtonElement) {
    const form = button.form;
    editedAisles.splice(index, 1);
    await tick();
    const remaining = form?.querySelectorAll<HTMLInputElement>('.aisle-editor input');
    const next = remaining?.[index] ?? remaining?.[index - 1] ?? form?.querySelector<HTMLInputElement>('#store-add-aisles');
    next?.focus();
  }

  async function removeStore() {
    const store = editedStore;
    if (!store || !view) return;
    const defaultId = view.groceries.defaultStoreId;
    const destination = view.stores.find(({ id }) => id !== store.id && id === defaultId);
    const preferences = destination ? 'Saved ingredient placements move there too.' : 'Saved ingredient placements for this store will be cleared.';
    if (!confirm(`Remove ${store.name}? Its groceries and staples will move to ${destination?.name ?? 'Unassigned'} and their aisles will be cleared. ${preferences}`)) return;
    if (!await dispatch({ type: 'store-remove', id: store.id, expectedName: store.name, expectedDestination: destination?.id ?? '' })) {
      if (isOnline) await refresh();
      editStore(view?.stores.find(({ id }) => id === store.id));
      return;
    }
    if (placementStore === store.id) { placementStore = ''; placementAisle = ''; }
    originalDefaultStore = view?.groceries.defaultStoreId ?? '';
    defaultStoreChoice = originalDefaultStore;
    editStore();
    message = `${store.name} removed.`;
  }

  async function paste(event: SubmitEvent) {
    event.preventDefault(); busy = true; message = ''; pendingDraft = undefined; pasteCandidates = [];
    const epoch = pasteEpoch;
    const url = pasteUrl.trim();
    try {
      const data = await readRecipeInBrowser(url);
      if (epoch !== pasteEpoch) return;
      const input = data ? { file: data, format: 'json', sourceUrl: url, candidates: true } : { url, candidates: true };
      const { recipes } = await api<{ recipes: RecipeContent[] }>('/api/recipe-import', 'POST', input);
      if (epoch === pasteEpoch) showCandidates(recipes);
    }
    catch (cause) { if (epoch === pasteEpoch) message = describe(cause); }
    finally { busy = false; }
  }

  async function selectCsv(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    message = ''; csvRows = [];
    if (!file) return;
    try {
      if (file.size > 5_000_000) throw new Error('Choose a CSV smaller than 5 MB.');
      const data = await file.text();
      if (!input.isConnected || input.files?.[0] !== file) return;
      const rows = await importRecipes(data, view?.recipes.map((row) => row.sourceUrl));
      if (!input.isConnected || input.files?.[0] !== file) return;
      csvRows = rows.map((row) => ({ ...row, id: crypto.randomUUID() }));
      if (!csvRows.length) message = 'This CSV has no recipe rows.';
    } catch (cause) {
      if (input.isConnected && input.files?.[0] === file) message = describe(cause);
    }
  }

  async function saveCsv() {
    if (!view || csvImporting || busy || syncing) return;
    const { workspaceId, accountId } = view;
    csvImporting = true;
    try {
      let saved = 0;
      for (const row of csvRows.filter((item) => item.selected)) {
        if (dialog !== 'csv' || view?.workspaceId !== workspaceId || view.accountId !== accountId) return;
        const applied = await dispatch({ type: 'recipe-save', id: row.id, expectedRevision: null,
          content: $state.snapshot(row.recipe), labels: [...row.labels], personalNotes: '',
          initialRating: row.rating, initiallyPrivate: row.onlyMe }, row.id);
        if (!applied) {
          message = `Row ${row.index} couldn’t be imported. ${message || 'Try importing the remaining recipes again.'}`;
          return;
        }
        csvRows = csvRows.filter((item) => item.id !== row.id);
        saved += 1;
      }
      if (saved && dialog === 'csv') {
        close();
        message = `Imported ${saved} ${saved === 1 ? 'recipe' : 'recipes'}.`;
      }
    } finally { csvImporting = false; }
  }

  async function scan(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    if (!files.length) return;
    input.value = '';
    const epoch = pasteEpoch;
    busy = true; message = '';
    try {
      const { recognizePhotos } = await import('$lib/client/recipe-ocr');
      const text = await recognizePhotos(files, (status) => { if (epoch === pasteEpoch) scanStatus = status; });
      if (epoch === pasteEpoch) pastedRecipeText = text;
    } catch (cause) { if (epoch === pasteEpoch) message = describe(cause); }
    finally { busy = false; scanStatus = ''; }
  }

  async function loadRecipeFile(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    input.value = '';
    busy = true; message = '';
    const epoch = pasteEpoch;
    const sourceUrl = pasteUrl.trim();
    try {
      if (file.size > 1_750_000) throw new Error('Choose a recipe file smaller than 1.75 MB.');
      const text = await file.text();
      const format = file.name.split('.').pop()?.toLowerCase();
      if (epoch !== pasteEpoch) return;
      if (format === 'txt') { pastedRecipeText = text; return; }
      await reviewRecipeData(text, format === 'json' ? 'json' : 'html', sourceUrl, epoch);
    } catch (cause) { if (epoch === pasteEpoch) message = describe(cause); }
    finally { busy = false; }
  }

  async function reviewRecipeData(file: string, format: 'json' | 'html', sourceUrl: string, epoch: number) {
    const { recipes } = await api<{ recipes: RecipeContent[] }>('/api/recipe-import', 'POST', { file, format, sourceUrl: sourceUrl || undefined, candidates: true });
    if (epoch === pasteEpoch) showCandidates(recipes);
  }

  function download() {
    if (!view) return;
    downloadCsv('fork-it-recipes.csv', exportRecipes(view.recipes));
  }

  function jump(day: string) { focus = day; if (isOnline) void refresh(); }

  function useShoppingDates(start: string, days = 1) {
    targetStart = start;
    targetEnd = addDays(start, days - 1);
  }

  function openListReset() {
    if (!view || !isOnline) return;
    const { id, revision, start, end } = view.groceries;
    resetTarget = { id, revision, start, end };
    resetManual = false;
    message = '';
    dialog = 'reset-list';
  }

  async function resetGroceries(event: SubmitEvent) {
    event.preventDefault();
    if (!isOnline || !resetTarget || resetTarget.revision !== view?.groceries.revision) return;
    const { id, revision } = resetTarget;
    if (await dispatch({ type: 'list-reset', listId: id, revision, removeManual: resetManual })) {
      close();
      message = isOnline ? 'Grocery list reset.' : 'The grocery list reset will sync when you reconnect.';
    }
  }

  async function switchWorkspace(workspaceId: string) {
    if (record?.pending.length) { message = 'Sync this kitchen’s pending changes before switching.'; return; }
    if (record?.recipeDrafts?.length) { message = 'Review or discard this kitchen’s offline recipe drafts before switching.'; return; }
    if (record?.groceryBatchDrafts?.length) { message = 'Review or discard this kitchen’s saved grocery batches before switching.'; return; }
    requestedWorkspace = workspaceId;
    await refresh();
  }

  async function acceptHousehold() {
    if (!joinToken || record?.pending.length) { message = 'Sync pending changes before joining another kitchen.'; return; }
    if (record?.recipeDrafts?.length) { message = 'Review or discard this kitchen’s offline recipe drafts before joining another kitchen.'; return; }
    if (record?.groceryBatchDrafts?.length) { message = 'Review or discard this kitchen’s saved grocery batches before joining another kitchen.'; return; }
    try {
      const result = await api<{ workspace: string }>('/api/households', 'POST', { action: 'accept', token: joinToken });
      joinToken = '';
      await switchWorkspace(result.workspace);
    } catch (cause) { message = describe(cause); }
  }

  async function openShare() {
    if (!shareToken) return;
    try {
      const shared = await api<SharedContent>(`/api/shares?${new URLSearchParams({ token: shareToken })}`);
      if (shared.kind === 'recipe') { shareToken = ''; showEditor(undefined, shared.content); }
      else { incomingMenu = shared; sharedMenuIssue = ''; dialog = 'shared-menu'; }
    } catch (cause) { message = describe(cause); }
  }
</script>

<svelte:head><title>Fork It — Meal planning and recipes</title><meta name="description" content="Plan your meals, save your recipes, and shop from one list." /><meta name="referrer" content="no-referrer" /></svelte:head>

{#if !view || record?.needsSignIn || !account || account !== view.accountId}
  <main class="welcome">
    <div class="welcome-art">
      <div class="welcome-brand"><ForkKnife size={28} strokeWidth={1.6} /> Fork It</div>
      <div class="welcome-copy"><h1>Why subscribe when you can <em>build it?</em></h1></div>
    </div>
    <section class="welcome-content"><div class="auth-box"><h2>{authMode === 'signup' ? 'Create your account' : 'Welcome to Fork It'}</h2>
      {#if joinToken}<p>Sign in or create an account to accept a household invitation.</p>{/if}
      {#if shareToken}<p>Sign in to review a recipe or menu someone shared with you.</p>{/if}
      {#if !ready}<p>Opening your kitchen…</p>
      {:else if account && record && account !== record.view.accountId}
        <button class="secondary" disabled={!browserConnected} onclick={switchSignedInAccount}>Sign out and switch accounts</button>
      {:else}
        <form class="stack" onsubmit={authenticate}><label>Email<input type="email" autocomplete="email" bind:value={email} required /></label><label>Password<input type="password" autocomplete={authMode === 'signin' ? 'current-password' : 'new-password'} minlength="8" bind:value={password} required /></label><button class="primary" disabled={busy || syncing || !configured || !browserConnected}>{authMode === 'signup' ? 'Create account' : 'Sign in'}</button></form>
        {#if authMode === 'signin'}<a class="quiet" href="/auth/recovery">Forgot password?</a>{/if}
        {#if googleAvailable}<button class="secondary google-sign-in" disabled={busy || syncing || !browserConnected} onclick={signInWithGoogle}>Continue with Google</button>{/if}
        {#if !browserConnected && !message}<p class="notice" role="status">{record ? 'Connect to the internet to sign in.' : 'Connect to the internet to open your kitchen.'}</p>{/if}
        <button class="quiet auth-toggle" onclick={() => authMode = authMode === 'signin' ? 'signup' : 'signin'}>{authMode === 'signin' ? 'Create an account' : 'Already have an account? Sign in'}</button>
        {#if !configured}<p class="notice" role="status">This installation is waiting for its Supabase sign-in settings.</p>{/if}
      {/if}
      {#if message}<p class="notice" role="status">{message}</p>{/if}
      <a class="quiet" href="/install">Install on iPhone</a>
      <AppUpdate disabled={busy || syncing} />
    </div></section>
  </main>
{:else}
  <div class="app-shell">
    <header class="navigation"><div class="brand"><ForkKnife size={23} /> <strong>Fork It</strong></div><nav aria-label="Main navigation">{#each tabItems as item (item.id)}<button class:active={panel === item.id} aria-current={panel === item.id ? 'page' : undefined} onclick={() => panel = item.id}><item.Icon size={19} /><span>{item.label}</span></button>{/each}</nav><button class="settings-link" onclick={() => dialog = 'settings'}><PanelTop size={19} /><span>Settings</span></button></header>
    <main class="workspace" id="main-content">
      <div class="app-bar"><span class="mobile-brand"><ForkKnife size={18} /> Fork It</span><span class="connection">{#if view && (!isOnline || record?.pending.length)}<CloudOff size={16} /> {record?.pending.length ? `${record.pending.length} pending` : 'Offline'}{:else}<Wifi size={16} /> Synced{/if}</span></div>
      {#if !canStoreOffline}<div class="notice app-message" role="status">Offline storage is unavailable on this device. {#if record?.pending.length}Pending edits will sync when storage is available again.{:else}Stay online to make changes.{/if}</div>{/if}
      {#if joinToken}<div class="notice app-message"><span>You have a kitchen invitation.</span><button class="primary" disabled={!isOnline} onclick={acceptHousehold}>Accept invitation</button><button class="icon-button" aria-label="Dismiss invitation" onclick={() => joinToken = ''}><X size={17} /></button></div>{/if}
      {#if shareToken}<div class="notice app-message"><span>You received a recipe or menu link.</span><button class="primary" disabled={!isOnline} onclick={openShare}>Review shared item</button><button class="icon-button" aria-label="Dismiss shared item" onclick={() => shareToken = ''}><X size={17} /></button></div>{/if}
      {#if recipeClip}<div class="notice app-message"><span>{recipeClip.data ? 'A clipped recipe is ready.' : 'A recipe link is ready.'}</span><button class="primary" disabled={!isOnline || busy} onclick={reviewClip}>{recipeClip.data ? 'Review recipe' : 'Review link'}</button><button class="icon-button" aria-label="Dismiss recipe clip" onclick={() => recipeClip = undefined}><X size={17} /></button></div>{/if}
      {#if message && !dialog}<div class="notice app-message" role="status">{message}<button class="icon-button" aria-label="Dismiss message" onclick={() => message = ''}><X size={17} /></button></div>{/if}
      {#if panel === 'plan'}<Planner {view} online={isOnline} photos={record?.photos} day={focus} today={currentDate} changeDay={jump} add={(day, slot) => addPlan(day, slot)} edit={updatePlan} editPrep={openPrepReminder}
        move={movePlan} canMove={canShop && !busy && !syncing} tools={() => dialog = 'plan-tools'} nutrition={() => dialog = 'food-log'} copy={() => dialog = 'copy'} />
      {:else if panel === 'recipes'}{#key `${view.accountId}:${view.workspaceId}`}<Recipes recipes={view.recipes} workspace={view.workspaceId} today={currentDate} {weekStartsOn} savedSearches={view.savedSearches ?? []} recipeDrafts={record?.recipeDrafts ?? []} reviewDraft={reviewRecipeDraft}
        discardDraft={(draft) => { if (confirm('Discard this offline recipe draft?')) void clearRecipeDraft(draft); }}
        {dispatch} open={openRecipe} freezer={() => { message = ''; dialog = 'freezer'; }} add={() => showEditor()} paste={startPaste} scan={() => { message = ''; dialog = 'scan'; }} samples={() => { message = ''; dialog = 'samples'; }} importCsv={() => { csvRows = []; message = ''; dialog = 'csv'; }} online={isOnline} canEdit={canShop && !busy && !syncing} />{/key}
      {:else}<Groceries {view} {dispatch} {deliveryAvailable} {openMeal} online={isOnline} {canShop} wakeAllowed={!dialog} busy={busy || syncing} syncedAt={record?.syncedAt} editRange={() => { targetStart = view.groceries.start; targetEnd = view.groceries.end; dialog = 'range'; }} resetList={openListReset} manage={openPantry}
        groceryBatchDrafts={record?.groceryBatchDrafts ?? []} {discardGroceryBatch} />{/if}
    </main>
  </div>
{/if}

{#if dialog === 'recipe-detail' && selected && view && account === view.accountId && !record?.needsSignIn}
  <article class="print-document recipe-print" aria-label="Printable recipe" bind:this={recipePrintDocument}>
    <h1>{selected.title}</h1>
    <RecipeSections recipe={selected} servings={previewServings} metric={metricUnits} personalNotes={recipeMeal ? undefined : libraryRecipe?.personalNotes} printed />
  </article>
{/if}

{#if dialog && view && account === view.accountId && !record?.needsSignIn}
  <dialog class:quick-dialog={dialog === 'range' || dialog === 'reset-list'} class:wide-dialog={dialog === 'recipe-editor' || dialog === 'recipe-detail'} class:settings-dialog={dialog === 'settings'} bind:this={dialogElement} use:showDialog oncancel={(event) => { if (importSaving) event.preventDefault(); else close(); }} aria-labelledby="active-dialog-title">
    <header class="dialog-heading">
      <h2 id="active-dialog-title" tabindex="-1">{dialogTitle}</h2>
      <button class="icon-button" type="button" aria-label="Close" disabled={importSaving} onclick={close}><X size={20} /></button>
    </header>
    {#key dialog}
    {#if dialog === 'recipe-editor'}
      <RecipeEditor recipe={editingRecipe} initial={initialRecipe} recovered={recoveringRecipe} {importNotes} {message} categoryOptions={recipeCategoryOptions(view.recipes)} workspace={view.workspaceId} online={isOnline} canSave={canShop && !busy && !syncing} save={async (content, labels, personalNotes) => {
        if (!allowDuplicate && !editingRecipe && content.sourceUrl && view.recipes.some((recipe) => recipe.sourceUrl === content.sourceUrl)) {
          message = 'A recipe with this source link already exists. Select Save recipe again to keep both or close to skip the duplicate.'; allowDuplicate = true; return false;
        }
        const recovered = recoveringRecipe;
        const saved = await dispatch({ type: 'recipe-save', id: editingRecipe?.id ?? crypto.randomUUID(), expectedRevision: editingRecipe?.revisionId ?? null,
          revisionId: crypto.randomUUID(), ...(recovered && !editingRecipe ? { initiallyPrivate: true } : {}), content, labels, personalNotes });
        if (saved && recovered) await clearRecipeDraft(recovered);
        return saved;
      }} {close} />
    {:else}
    <div class="dialog-scroll">
    {#if dialog === 'scan'}
      <RecipeScan gemini={isOnline && geminiScanAvailable} review={reviewScannedRecipe} />
    {:else if dialog === 'recipe-history'}
      {#if libraryRecipe}
        {#key `${view.accountId}:${view.workspaceId}:${libraryRecipe.id}`}
          <RecipeHistory workspace={view.workspaceId} recipeId={libraryRecipe.id} online={isOnline} metric={metricUnits}
            restoreDisabled={!canShop || busy || syncing} back={returnToRecipe} restore={restoreRecipe} />
        {/key}
      {:else}<p>Recipe versions are unavailable.</p>{/if}
    {:else if dialog === 'plan-tools'}
      <PlanTools {view} day={focus} today={currentDate} online={isOnline} disabled={!canShop || busy || syncing} {dispatch} {close} {jump} />
    {:else if dialog === 'add-frozen-plan' || dialog === 'freezer'}
      {@const fromPlanner = dialog === 'add-frozen-plan'}
      <FreezerInventory {view} day={fromPlanner ? editDay : focus} today={currentDate} online={isOnline} disabled={!canShop || busy || syncing} {dispatch}
        planning={fromPlanner ? { slot: editSlot, back: () => { dialog = 'add-plan'; void focusDialogHeading(); } } : undefined}
        scheduled={(date) => { panel = 'plan'; jump(date); close(); }} />
    {:else if dialog === 'cook'}
      <CookMode recipes={cooking} bind:activeKey={cookingKey} storageKey={`fork-it-cooking:${view.accountId}:${view.workspaceId}`} metric={metricUnits} setMetric={setMetricUnits} unitControlDisabled={!canShop || busy || syncing} />
    {:else if dialog === 'food-log'}
      <FoodLog {view} startDay={focus} {dispatch} online={isOnline} busy={busy || syncing} />
    {:else if dialog === 'shared-menu' && incomingMenu}
      {#if incomingMenu.days}<p>{incomingMenu.days} {incomingMenu.days === 1 ? 'day' : 'days'}</p>{/if}
      <ul>{#each incomingMenu.content as entry}<li>Day {entry.day_offset + 1} · <MealSlotLabel slot={entry.slot} color={view.mealSlotColors?.[entry.slot]} /> · {entry.title}</li>{/each}</ul>
      {#if sharedMenuIssue}<p role="alert">{sharedMenuIssue}</p>{/if}
      <button class="primary" disabled={savingSharedMenu} onclick={async () => {
        const token = shareToken;
        savingSharedMenu = true;
        sharedMenuIssue = '';
        try {
          await api('/api/shares', 'POST', { action: 'save-menu', workspace: view.workspaceId, token });
          if (shareToken === token) shareToken = '';
          await refresh();
          if (dialog === 'shared-menu' && !shareToken) dialog = 'plan-tools';
        } catch (cause) {
          if (shareToken === token) sharedMenuIssue = describe(cause);
        } finally { savingSharedMenu = false; }
      }}>{savingSharedMenu ? 'Saving menu…' : 'Save menu and recipes'}</button>
    {:else if dialog === 'recipe-detail' && selected}
      {@const totalMinutes = totalRecipeMinutes(selected)}
      {@const imageSource = selected.imageUrl}
      {#if imageSource}
        {#key imageSource}
          <RecipePhoto source={imageSource} cached={record?.photos?.find((photo) => photo.source === imageSource)?.bytes}
            online={isOnline} save={saveViewedPhoto} />
        {/key}
      {/if}
      {#if selected.description}<p>{selected.description}</p>{/if}
      {#if totalMinutes !== null}<p>Total time {totalMinutes} min</p>{/if}
      {#if selected.sourceUrl}<a href={selected.sourceUrl} target="_blank" rel="noreferrer">Original recipe <ExternalLink size={14} /></a>{/if}
      {#if recipeMeal}
        <div class="controls"><button class="secondary" onclick={() => { if (recipeMeal) openMeal(recipeMeal); }}>Back to meal</button><small>{displayDay(recipeMeal.day, { weekday: 'long', month: 'short', day: 'numeric' })} · {recipeMeal.slot}</small></div>
      {:else if libraryRecipe}
      <div class="form-grid"><label>My rating<select value={libraryRecipe.rating ?? 0} disabled={!isOnline || busy || syncing} onchange={async (event) => {
        const input = event.currentTarget;
        if (libraryRecipe && !await dispatch({ type: 'recipe-rate', id: libraryRecipe.id, rating: Number(input.value) || null })) input.value = String(libraryRecipe?.rating ?? 0);
      }}><option value={0}>Unrated</option>{#each [1,2,3,4,5] as stars}<option value={stars}>{stars} {stars === 1 ? 'star' : 'stars'}</option>{/each}</select></label>{#if libraryRecipe.lastPlanned}<p>Last planned {libraryRecipe.lastPlanned}{#if libraryRecipe.timesPlanned}{' · '}{libraryRecipe.timesPlanned} {libraryRecipe.timesPlanned === 1 ? 'time' : 'times'} planned{/if}</p>{/if}</div>
      <div class="controls"><button class="primary" disabled={!canShop || busy || syncing || libraryRecipe.onlyMe} onclick={() => addPlan(focus, 'Dinner', libraryRecipe)}><Plus size={17} /> Add to plan</button><button class="secondary" disabled={!canShop || busy || syncing} onclick={() => showEditor(libraryRecipe)}>Edit</button><button class="secondary" disabled={!canShop || busy || syncing} onclick={() => showEditor(undefined, libraryRecipe)}>Duplicate</button><button class="secondary" disabled={!canShop || busy || syncing} onclick={() => { if (libraryRecipe) void dispatch({ type: 'recipe-queue', id: libraryRecipe.id, queued: !libraryRecipe.queued }); }}>{libraryRecipe.queued ? 'Remove from queue' : 'Add to queue'}</button></div>
      <label class="check-label"><input type="checkbox" checked={!!libraryRecipe.onlyMe} disabled={!isOnline || busy || syncing} onchange={async (event) => {
        const input = event.currentTarget;
        if (libraryRecipe && !await dispatch({ type: 'recipe-privacy', id: libraryRecipe.id, onlyMe: input.checked })) input.checked = !!libraryRecipe?.onlyMe;
      }} /> Only me</label>{#if libraryRecipe.onlyMe}<small>Make this recipe visible to your kitchen before adding it to a shared plan.</small>{/if}
      {/if}
      {#if selected.servings}<label>Preview servings<input bind:value={scaleText} /><small>Original: {formatQuantity(selected.servings)}</small></label>{/if}
      <MetricToggle metric={metricUnits} disabled={!canShop || busy || syncing} change={setMetricUnits} />
      <PrintButton label="Print recipe" getSource={() => recipePrintDocument} filename="fork-it-recipe.pdf" />
      <RecipeSections recipe={selected} servings={previewServings} metric={metricUnits} personalNotes={recipeMeal ? undefined : libraryRecipe?.personalNotes} />
      {#if recipeMeal}
        <button class="secondary" onclick={() => { if (recipeMeal) openCooking(recipeMeal.recipe, recipeMeal.id, recipeMeal); }}><ChefHat size={17} /> Start cooking</button>
      {:else if libraryRecipe}
        <button class="secondary" onclick={() => { if (libraryRecipe) openCooking(libraryRecipe, libraryRecipe.revisionId); }}><ChefHat size={17} /> Start cooking</button>
        <button class="secondary" type="button" disabled={!isOnline || busy || syncing}
          onclick={() => { message = ''; dialog = 'recipe-history'; void focusDialogHeading(); }}>Version history</button>
        {#if isOnline && !libraryRecipe.onlyMe}<ShareContent workspace={view.workspaceId} kind="recipe" id={libraryRecipe.id} />{/if}
        <button class="quiet" disabled={!isOnline} onclick={async () => { if (libraryRecipe && confirm(`Archive ${libraryRecipe.title}? You can restore it from Archived recipes.`) && await dispatch({ type: 'recipe-archive', id: libraryRecipe.id, expectedRevision: libraryRecipe.revisionId })) close(); }}>Archive recipe</button>
      {/if}
    {:else}
      {#if dialog === 'add-plan' || dialog === 'edit-plan'}
        {#if dialog === 'edit-plan' && editEntry}<div class="controls">
          {#if 'recipe' in editEntry && editEntry.recipe}
            <button class="secondary" onclick={() => { if (editEntry && 'recipe' in editEntry && editEntry.recipe) openPlannedRecipe(editEntry); }}>View recipe</button>
            <button class="secondary" onclick={() => { if (editEntry && 'recipe' in editEntry && editEntry.recipe) openCooking(editEntry.recipe, editEntry.id, editEntry); }}><ChefHat size={17} /> Start cooking</button>
            {#if editEntry.kind === 'recipe'}<button class="secondary" type="button" disabled={!isOnline || !canShop || busy || syncing} onclick={openFreezerPrep}><Snowflake size={17} /> Prep for freezer</button>{/if}
          {/if}
          <button class="secondary" disabled={busy || syncing || !canSavePlan} onclick={async () => { if (editEntry && await dispatch({ type: 'plan-complete', id: editEntry.id, expectedVersion: editEntry.version, completed: !editEntry.completed })) close(); }}>{editEntry.completed ? 'Undo completion' : 'Mark as done'}</button>
          {#if canCopyPlannedEntry(editEntry, false)}<button class="secondary" disabled={busy || syncing || !canShop}
            onclick={() => { if (editEntry) openPlanCopy(editEntry, false); }}>Duplicate</button>{/if}
          {#if canCopyPlannedEntry(editEntry, true)}<button class="secondary" disabled={busy || syncing || !canShop}
            onclick={() => { if (editEntry) openPlanCopy(editEntry, true); }}>Plan as leftover</button>{/if}
        </div>{/if}
        {#if dialog === 'edit-plan' && editEntry?.kind === 'note' && editEntry.thawFor}
          <p>This reminder moves with the scheduled freezer meal.</p>
        {:else if dialog === 'add-plan' && batchPlanning}
          <PlanRecipeBatch recipes={view.recipes} today={currentDate} searches={view.savedSearches ?? []} initialDay={editDay} initialSlot={editSlot} slots={view.mealSlots ?? slots}
            disabled={busy || syncing || !canSavePlan} back={() => { batchPlanning = false; void focusDialogHeading(); }}
            save={async (command) => { const saved = await dispatch(command); if (saved) close(); return saved; }} />
        {:else}
        {#if !isOnline && dialog === 'edit-plan' && editEntry?.kind === 'frozen'}<p>Reconnect to change this freezer meal.</p>{/if}
        {#if dialog === 'add-plan' && (view.recipes.some(({ onlyMe }) => !onlyMe) || hasAvailableFrozen)}
          <div class="controls">
            {#if view.recipes.some(({ onlyMe }) => !onlyMe)}
              <button class="secondary" type="button" disabled={busy || syncing || !canSavePlan}
                onclick={() => { batchPlanning = true; void focusDialogHeading(); }}>Plan multiple recipes</button>
            {/if}
            {#if hasAvailableFrozen}
              <button class="secondary" type="button" disabled={!isOnline || !canShop || busy || syncing || !editDay}
                onclick={() => { message = ''; dialog = 'add-frozen-plan'; void focusDialogHeading(); }}><Snowflake size={17} /> Plan frozen meal</button>
            {/if}
          </div>
        {/if}
        <form class="stack" onsubmit={savePlan}>
          {#if dialog === 'add-plan'}<label>Type<select bind:value={editKind}><option value="recipe">Recipe</option><option value="leftover">Leftover</option><option value="ingredient">Ingredient</option><option value="note">Note</option></select></label>
            {#if ['recipe', 'leftover'].includes(editKind)}
              <PlannerRecipeFilters query={plannerRecipeQuery} collection={plannerRecipeCollection}
                searches={view.savedSearches ?? []} change={changePlanRecipeFilters} />
              <label>Recipe<select bind:value={chooseRecipe} onchange={() => servings = ''} required>
                <option value="">{planRecipes.length ? 'Choose a recipe' : 'No matching recipes available'}</option>
                {#each planRecipes as recipe (recipe.id)}<option value={recipe.id}>{recipe.title}</option>{/each}
              </select></label>
            {:else}<label>{editKind === 'note' ? 'Note' : 'Ingredient'}<input bind:value={entryTitle} required maxlength="250" /></label>{/if}
          {/if}
          <div class="form-grid"><label>Date<input type="date" bind:value={editDay} required /></label><label>Mealtime<select bind:value={editSlot}>{#each view.mealSlots ?? slots as slot}<option>{slot}</option>{/each}</select></label></div>
          {#if dialog === 'edit-plan' && (editEntry?.kind === 'note' || editEntry?.kind === 'ingredient')}<label>{editEntry.kind === 'note' ? 'Note' : 'Ingredient'}<input bind:value={entryTitle} required maxlength="250" /></label>{/if}
          {#if dialog === 'add-plan' ? editKind === 'recipe' : editEntry?.kind === 'recipe'}<label>Servings<input bind:value={servings} placeholder="Recipe yield" /></label>{/if}
          {#if dialog === 'edit-plan' && (editEntry?.kind === 'recipe' || editEntry?.kind === 'leftover')}<label class="check-label touch-check"><input type="checkbox" bind:checked={useLatest} disabled={!editLibraryRecipe} /> {isOnline ? 'Use the latest saved recipe version' : 'Use the latest recipe version saved on this device'}</label>{/if}
          <div class="dialog-actions">{#if dialog === 'edit-plan' && editEntry}<button type="button" class="quiet" disabled={busy || syncing || !canSavePlan} onclick={() => { if (editEntry) void removePlan(editEntry); }}>Remove meal</button>{/if}<button class="primary" disabled={busy || syncing || !canSavePlan}>Save</button></div>
        </form>
        {/if}
      {:else if dialog === 'freezer-prep-meal' && editEntry?.kind === 'recipe'}
        {@const recipeYield = editEntry.recipe.servings}
        {@const mealServings = editEntry.servings ?? recipeYield}
        <form class="stack" onsubmit={saveFreezerPrep}>
          <p><strong>{editEntry.title}</strong> · {displayDay(editEntry.day, { dateStyle: 'medium' })} · {editEntry.slot}</p>
          {#if recipeYield && mealServings}
            <label>Extra portions to freeze<input type="number" min="1" max="1000" bind:value={freezerExtraPortions} required /></label>
            {#if freezerExtraPortions && Number.isInteger(freezerExtraPortions) && freezerExtraPortions >= 1 && freezerExtraPortions <= 1000}
              <p>Cook {formatQuantity(addQuantities(mealServings, { numerator: freezerExtraPortions, denominator: 1 }))} servings total. The grocery list includes {formatQuantity(mealServings)} for this meal and {freezerExtraPortions} for freezer prep.</p>
            {/if}
          {:else}<p>Set a yield on the recipe and update this meal to that version before adding freezer portions.</p>{/if}
          <div class="dialog-actions">
            <button type="button" class="quiet" disabled={busy || syncing} onclick={backToPrepMeal}>Back to meal</button>
            <button class="primary" disabled={!recipeYield || !isOnline || !canShop || busy || syncing}>Add freezer prep</button>
          </div>
        </form>
      {:else if dialog === 'prep-reminder' && editingPrep}
        <form class="stack" onsubmit={(event) => { event.preventDefault(); void updatePrepReminder(false); }}>
          <p>Prep for {editingPrep.mealTitle}. A saved edit becomes a separate calendar note.</p>
          <label>Prep task<input bind:value={entryTitle} required maxlength="250" /></label>
          <label>Date<input type="date" bind:value={editDay} required /></label>
          <div class="dialog-actions">
            <button class="primary" disabled={!canShop || busy || syncing}>Save as note</button>
            <button class="quiet" type="button" disabled={!canShop || busy || syncing} onclick={() => updatePrepReminder(true)}>Remove reminder</button>
          </div>
        </form>
      {:else if dialog === 'copy-plan-entry' && editEntry}
        <form class="stack" onsubmit={savePlanCopy}>
          <p>{editEntry.title}</p>
          {#if copyAsLeftover}<p>Leftovers add no ingredients to the grocery list.</p>{/if}
          <div class="form-grid"><label>Date<input type="date" bind:value={editDay} required /></label><label>Mealtime<select bind:value={editSlot}>{#each view.mealSlots ?? slots as slot}<option>{slot}</option>{/each}</select></label></div>
          <div class="dialog-actions">
            <button class="primary" disabled={!canShop || busy || syncing}>{copyAsLeftover ? 'Add leftover' : 'Add copy'}</button>
            <button class="quiet" type="button" disabled={busy || syncing} onclick={() => { if (editEntry) updatePlan(editEntry); void focusDialogHeading(); }}>Back to meal</button>
          </div>
        </form>
      {:else if dialog === 'paste'}
        {#if pendingDraft}
          {@const existing = view.recipes.find((recipe) => recipe.sourceUrl === pendingDraft?.sourceUrl)}
          <section class="stack" aria-label="Duplicate recipe">
            <h3>A recipe already uses this source link</h3>
            {#if existing}<p>{existing.title}</p>{/if}
            <div class="controls">
              {#if existing}<button class="secondary" onclick={() => openRecipe(existing)}>Open existing</button>{/if}
              <button class="primary" onclick={() => { if (pendingDraft) reviewImported(pendingDraft, true); }}>Keep both</button>
              <button class="quiet" onclick={close}>Cancel</button>
            </div>
          </section>
        {:else if pasteCandidates.length}
          <section class="stack" aria-label="Recipes found on this page">
            <h3>Choose a recipe to review</h3>
            {#each pasteCandidates as recipe}
              <button class="secondary" onclick={() => reviewImported(recipe)}>{recipe.title}</button>
            {/each}
            <button class="quiet" onclick={() => pasteCandidates = []}>Back to import</button>
          </section>
        {:else}
        <form class="stack" onsubmit={paste}><label>Recipe link<input type="url" bind:value={pasteUrl} placeholder="https://…" required /></label><div class="dialog-actions"><button type="button" class="secondary" disabled={busy} onclick={() => showEditor(undefined, { ...originalNew(), sourceUrl: pasteUrl })}>Add by hand</button><button class="primary" disabled={busy}>{busy ? 'Importing…' : 'Import link'}</button></div></form>
        <button class="quiet" type="button" disabled={!isOnline || busy || syncing} onclick={() => {
          message = ''; dialog = 'batch-links'; void focusDialogHeading();
        }}>Import multiple links</button>
        <div class="stack"><h3>Recipe text, files, or photos</h3><label>Recipe photos<input type="file" accept="image/*" multiple disabled={busy} onchange={scan} /></label><small>Text is read on this device. Clear photos of printed recipes work best.</small>{#if scanStatus}<p role="status">{scanStatus}</p>{/if}<label>Recipe file<input type="file" accept=".txt,.json,.html,.htm" disabled={busy} onchange={loadRecipeFile} /></label>{#if pasteUrl && message}<small>You can also upload a saved HTML copy of the recipe page.</small>{/if}<label>Paste or review scanned text<textarea rows="5" bind:value={pastedRecipeText} placeholder="Recipe title, ingredients, and directions"></textarea></label><button class="secondary" disabled={busy || !pastedRecipeText.trim()} onclick={() => { message = ''; reviewImported(recipeFromText(pastedRecipeText, pasteUrl.trim())); }}>Review recipe draft</button></div>
        {/if}
      {:else if dialog === 'batch-links'}
        {#key `${view.accountId}:${view.workspaceId}`}
          <BatchRecipeLinks initialLink={pasteUrl} recipes={view.recipes} online={isOnline} disabled={!canShop || busy || syncing} bind:saving={batchLinkSaving}
            save={(id, content) => dispatch({ type: 'recipe-save', id, expectedRevision: null, content, labels: [], personalNotes: '' }, id)}
            finished={(count) => { close(); message = `Imported ${count} ${count === 1 ? 'recipe' : 'recipes'}.`; }}
            back={() => { message = ''; dialog = 'paste'; void focusDialogHeading(); }} />
        {/key}
      {:else if dialog === 'samples'}
        <p>Open a recipe to make it your own. It joins your library when you save it.</p>
        <ul class="sample-recipe-list">
          {#each sampleRecipes as sample (sample.title)}
            <li>
              <h3>{sample.title}</h3>
              <p>{sample.description}</p>
              <button class="secondary" type="button" aria-label={`Review recipe for ${sample.title}`} disabled={!canShop || busy || syncing} onclick={() => {
                showEditor(undefined, sampleRecipeDraft(sample));
                void focusDialogHeading();
              }}>Review recipe</button>
            </li>
          {/each}
        </ul>
      {:else if dialog === 'csv'}
        <label>Recipe CSV<input type="file" accept=".csv,text/csv" disabled={csvImporting} onchange={selectCsv} /></label>
        {#if csvRows.length}
          <p role="status">{csvSelected} of {csvRows.length} selected</p>
          <ul class="import-rows">
            {#each csvRows as item (item.id)}
              <li>
                <label class="check-label"><input type="checkbox" bind:checked={item.selected} aria-describedby={item.error ? `csv-error-${item.id}` : undefined} disabled={csvImporting || (!!item.error && !item.duplicate)} /> {item.recipe.title || `Row ${item.index}`}</label>
                {#if item.error}<small id={`csv-error-${item.id}`}>Row {item.index}. {item.error}</small>{/if}
              </li>
            {/each}
          </ul>
          <button class="primary" disabled={!isOnline || busy || syncing || csvImporting || !csvSelected} onclick={saveCsv}>{csvImporting ? 'Importing recipes…' : 'Import selected recipes'}</button>
        {/if}
      {:else if dialog === 'range'}
        <form class="stack" onsubmit={async (event) => { event.preventDefault(); if (await dispatch({ type: 'list-range', start: targetStart, end: targetEnd })) close(); }}>
          <div class="controls" aria-label="Shopping date presets">
            <button type="button" class="secondary small" onclick={() => useShoppingDates(currentDate)}>Today</button>
            <button type="button" class="secondary small" onclick={() => useShoppingDates(addDays(currentDate, 1))}>Tomorrow</button>
            <button type="button" class="secondary small" onclick={() => useShoppingDates(weekStart(currentDate, weekStartsOn), 7)}>This week</button>
            <button type="button" class="secondary small" onclick={() => useShoppingDates(currentDate, 7)}>Next 7 days</button>
            <button type="button" class="secondary small" onclick={() => useShoppingDates(currentDate, 14)}>Next 14 days</button>
          </div>
          <div class="form-grid"><label>From<input type="date" bind:value={targetStart} required /></label><label>To<input type="date" bind:value={targetEnd} min={targetStart} required /></label></div>
          <button class="primary" disabled={!isOnline || busy || syncing}>Update dates</button>
        </form>
      {:else if dialog === 'reset-list' && resetTarget}
        <form class="stack" onsubmit={resetGroceries}>
          <p>Planned items for {displayDay(resetTarget.start, { month: 'short', day: 'numeric', year: 'numeric' })} through {displayDay(resetTarget.end, { month: 'short', day: 'numeric', year: 'numeric' })} will return to their default stores and aisles with check-offs and skips cleared.</p>
          <label class="check-label touch-check"><input type="checkbox" bind:checked={resetManual} /> Also remove all manually added items</label>
          {#if resetTarget.revision !== view.groceries.revision && !message}<p role="status">The grocery list changed. Review it before restarting the reset.</p>{/if}
          <div class="dialog-actions"><button type="button" class="secondary" onclick={close}>Cancel</button><button class="primary" disabled={!isOnline || busy || syncing || resetTarget.revision !== view.groceries.revision}>Reset list</button></div>
        </form>
      {:else if dialog === 'copy'}
        {#key weekStart(focus, weekStartsOn)}
          <CopyWeek workspaceId={view.workspaceId} sourceStart={weekStart(focus, weekStartsOn)} colors={view.mealSlotColors} mealSlots={view.mealSlots} online={isOnline} {dispatch} copied={(day) => { jump(day); close(); }} />
        {/key}
      {:else if dialog === 'pantry'}
        {#key view.workspaceId}<Staples staples={view.staples} stores={view.stores} listId={view.groceries.id} online={isOnline} {canShop} busy={busy || syncing} {dispatch} />{/key}
        {#if isOnline}
          <h3>Stores</h3>
          {#if view.stores.length}
            <form class="stack" onsubmit={saveDefaultStore}>
              <label for="default-grocery-store">Default grocery store</label>
              <select id="default-grocery-store" bind:value={defaultStoreChoice}>
                <option value="">No default store</option>{#each view.stores as store (store.id)}<option value={store.id}>{store.name}</option>{/each}
              </select>
              <button class="secondary" disabled={busy || syncing || defaultStoreChoice === originalDefaultStore}>Save default store</button>
            </form>
          {/if}
          <form class="stack" onsubmit={saveStore}>
            {#if view.stores.length}<label>Store to edit<select value={editedStore?.id ?? ''} onchange={(event) => editStore(view.stores.find((store) => store.id === event.currentTarget.value))}>
              <option value="">Add a new store</option>{#each view.stores as store (store.id)}<option value={store.id}>{store.name}</option>{/each}
            </select></label>{/if}
            <div class="form-grid"><label>Store name<input bind:value={storeName} required maxlength="250" /></label><label>{editedStore ? 'Additional aisles' : 'Aisles'}<input id="store-add-aisles" bind:value={aisles} placeholder="Produce, Pantry, Dairy" /></label></div>
            {#each editedAisles as aisle, index (aisle.original)}
              <div class="aisle-editor">
                <label>Aisle {index + 1}<input bind:value={aisle.name} required maxlength="100" /></label>
                <button class="secondary" type="button" aria-label={`Move ${aisle.original} up`} disabled={index === 0} onclick={() => moveAisle(index, -1)}><ArrowUp size={17} /></button>
                <button class="secondary" type="button" aria-label={`Move ${aisle.original} down`} disabled={index === editedAisles.length - 1} onclick={() => moveAisle(index, 1)}><ArrowDown size={17} /></button>
                <button class="quiet" type="button" aria-label={`Remove aisle ${aisle.original}`} onclick={(event) => removeAisle(index, event.currentTarget)}><X size={17} /></button>
              </div>
            {/each}
            <div class="controls">
              <button class="secondary" disabled={busy || !isOnline}>{editedStore ? 'Save store' : 'Add store'}</button>
              {#if editedStore}<button class="quiet" type="button" disabled={busy || syncing} onclick={removeStore}>Remove store</button>{/if}
            </div>
          </form>
          {#if view.stores.length}<h3>Ingredient placement</h3><form class="stack" onsubmit={async (event) => { event.preventDefault(); if (await dispatch({ type: 'preference-save', ingredient: placementIngredient, storeId: placementStore, aisle: placementAisle })) placementIngredient = ''; }}><label>Ingredient<input bind:value={placementIngredient} required maxlength="250" /></label><div class="form-grid"><label>Store<select bind:value={placementStore} onchange={() => placementAisle = ''} required><option value="">Select store</option>{#each view.stores as store (store.id)}<option value={store.id}>{store.name}</option>{/each}</select></label><label>Aisle<select bind:value={placementAisle}><option value="">Unassigned</option>{#each view.stores.find((store) => store.id === placementStore)?.aisles ?? [] as aisle}<option>{aisle}</option>{/each}</select></label></div><button class="secondary" disabled={!isOnline || busy || syncing}>Save placement</button></form>{/if}
        {:else}<p>Reconnect to change stores and aisle defaults.</p>{/if}
      {:else if dialog === 'settings'}
        <MetricToggle metric={metricUnits} disabled={!canShop || busy || syncing} change={setMetricUnits} />
        <label>First day of the week<select value={weekStartsOn} disabled={!canShop || busy || syncing} onchange={async (event) => {
          const select = event.currentTarget;
          if (!await dispatch({ type: 'week-start', day: Number(select.value) })) select.value = String(weekStartsOn);
        }}>{#each weekdays as weekday, index (weekday)}<option value={index}>{weekday}</option>{/each}</select></label>
        <details>
          <summary>Planner display</summary>
          <div class="recipe-filters stack">
            {#snippet displayToggle(setting: PlannerDisplaySetting, label: string)}
              <label class="check-label touch-check"><input type="checkbox" checked={plannerDisplayEnabled(setting)} disabled={!canShop || busy || syncing}
                onchange={async (event) => {
                  const input = event.currentTarget;
                  if (!await dispatch({ type: 'planner-display', setting, enabled: input.checked })) input.checked = plannerDisplayEnabled(setting);
                }} /> {label}</label>
            {/snippet}
            {@render displayToggle('photos', 'Show recipe photos')}
            {@render displayToggle('servings', 'Show planned servings')}
            <fieldset class="planner-nutrient-options">
              <legend>Nutrition on the planner</legend>
              {#each plannerNutrients as name (name)}{@render displayToggle(name, plannerNutrientLabels[name])}{/each}
            </fieldset>
            {#if plannerNutrients.some(plannerDisplayEnabled)}{@render displayToggle('dailyTotals', 'Show daily nutrition totals')}{/if}
          </div>
        </details>
        <details>
          <summary>Mealtime colors</summary>
          <div class="stack recipe-filters">
            <div class="form-grid">
              {#each view.mealSlots ?? slots as slot (slot)}
                <label><MealSlotLabel slot={`${slot} color`} color={view.mealSlotColors?.[slot]} />
                  <select value={view.mealSlotColors?.[slot] ?? ''} disabled={!canShop || busy || syncing} onchange={async (event) => {
                    const select = event.currentTarget;
                    if (!await dispatch({ type: 'meal-slot-color', slot, color: select.value || null })) select.value = view?.mealSlotColors?.[slot] ?? '';
                  }}>
                    <option value="">Default</option>{#each Object.entries(mealColors) as [name, color] (color)}<option value={color}>{name}</option>{/each}
                  </select>
                </label>
              {/each}
            </div>
            <button class="secondary" type="button" disabled={!canShop || busy || syncing || !Object.keys(view.mealSlotColors ?? {}).length}
              onclick={() => dispatch({ type: 'meal-slot-color-reset' })}>Reset mealtime colors</button>
          </div>
        </details>
        <div class="stack"><button class="secondary" disabled={!isOnline} onclick={download}><Download size={17} /> Export recipes</button>{#if isOnline}{#key view.workspaceId}<Household {view} switchTo={switchWorkspace} reload={refresh} /><CalendarSharing workspace={view.workspaceId} />{/key}{/if}<div><h3>Desktop recipe clipper</h3><p>Create a bookmark using this address. Select it on an open recipe page to review the recipe or its link in Fork It.</p><label>Bookmark address<input value={clipper} readonly /></label></div><OfflineReadiness kitchenSaved={!!record?.syncedAt} storageAvailable={canStoreOffline} /><AppUpdate disabled={busy || syncing} /><a href="/install">Install on iPhone</a><button class="secondary" onclick={signOut}><LogOut size={17} /> Sign out</button></div>
      {/if}
    {/if}
    </div>
    {#if message}<p class="notice dialog-status" role="status">{message}</p>{/if}
    {/if}
    {/key}
  </dialog>
{/if}
