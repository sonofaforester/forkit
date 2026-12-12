<script lang="ts">
  import { onMount } from 'svelte';
  import { ChefHat, ChevronLeft, ChevronRight, Clock3, X } from '@lucide/svelte';
  import MetricToggle from '$lib/components/MetricToggle.svelte';
  import { displayRecipeAmount } from '$lib/domain/groceries';
  import type { RecipeContent } from '$lib/domain/model';
  import { divide, multiply, type Quantity } from '$lib/domain/quantities';

  type CookRecipe = { key: string; recipe: RecipeContent; servings: Quantity | null };
  type Progress = { step: number; ingredients: string[]; steps: number[] };
  type Timer = { id: string; name: string; deadline: number };
  let { recipes, activeKey, storageKey, metric, setMetric, unitControlDisabled, close }: {
    recipes: CookRecipe[]; activeKey: string; storageKey: string; metric: boolean;
    setMetric: (metric: boolean) => Promise<boolean>; unitControlDisabled: boolean; close: () => void;
  } = $props();
  let selected = $state('');
  let progress: Record<string, Progress> = $state({});
  let timers: Timer[] = $state([]);
  let timerName = $state('');
  let minutes: number | undefined = $state(5);
  let now = $state(Date.now());
  let overview = $state(false);
  let ready = $state(false);
  let lock: WakeLockSentinel | null = null;
  let mounted = false;
  let wakePending = false;
  const opened = $derived(recipes.find((entry) => entry.key === (selected || activeKey)) ?? recipes[0]);
  const scale = $derived(opened?.recipe.servings && opened.servings ? divide(opened.servings, opened.recipe.servings) : null);
  const progressState = $derived((opened && progress[opened.key]) ?? { step: 0, ingredients: [], steps: [] });

  function update(change: Partial<Progress>) { if (opened) progress[opened.key] = { ...progressState, ...change }; }

  async function wake() {
    if (!mounted || wakePending || !('wakeLock' in navigator) || document.visibilityState !== 'visible' || (lock && !lock.released)) return;
    wakePending = true;
    try {
      const acquired = await navigator.wakeLock.request('screen');
      if (mounted && document.visibilityState === 'visible') lock = acquired;
      else await acquired.release();
    } catch { /* Screen can still be used normally. */ }
    finally { wakePending = false; }
  }

  onMount(() => {
    mounted = true;
    try {
      const stored = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
      if (stored) { progress = stored.progress ?? {}; timers = stored.timers ?? []; }
    } catch { /* Progress can start fresh when local data is unavailable. */ }
    ready = true;
    const tick = () => { now = Date.now(); };
    const visible = () => { tick(); void wake(); };
    const interval = setInterval(tick, 500);
    document.addEventListener('visibilitychange', visible);
    void wake();
    return () => {
      mounted = false;
      clearInterval(interval);
      document.removeEventListener('visibilitychange', visible);
      void lock?.release().catch(() => {});
    };
  });

  $effect(() => {
    if (!ready) return;
    try { localStorage.setItem(storageKey, JSON.stringify({ progress, timers })); } catch { /* Continue with in-memory progress. */ }
  });

  function addTimer(event: SubmitEvent) {
    event.preventDefault();
    if (!minutes || minutes < 1 || minutes > 720 || timers.length >= 5) return;
    timers = [...timers, { id: crypto.randomUUID(), name: timerName.trim() || 'Cooking timer', deadline: Date.now() + minutes * 60_000 }];
    timerName = '';
  }

  function timeLeft(deadline: number) {
    const seconds = Math.max(0, Math.ceil((deadline - now) / 1000));
    return seconds ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` : 'Done';
  }
</script>

{#if opened}
  <div class="dialog-heading"><h2><ChefHat size={25} /> {opened.recipe.title}</h2><button class="icon-button" aria-label="Close" onclick={close}><X size={20} /></button></div>
  {#if recipes.length > 1}<label>Recipe<select bind:value={selected}><option value="">{recipes.find((entry) => entry.key === activeKey)?.recipe.title}</option>{#each recipes.filter((entry) => entry.key !== activeKey) as entry (entry.key)}<option value={entry.key}>{entry.recipe.title}</option>{/each}</select></label>{/if}
  <div class="controls"><button class="secondary small" aria-pressed={!overview} onclick={() => overview = false}>Step by step</button><button class="secondary small" aria-pressed={overview} onclick={() => overview = true}>Overview</button></div>
  {#if overview}
    <ol>{#each opened.recipe.steps as step, index}<li><label class="check-label"><input type="checkbox" checked={progressState.steps.includes(index)} onchange={() => update({ steps: progressState.steps.includes(index) ? progressState.steps.filter((item) => item !== index) : [...progressState.steps, index] })} /> {step}</label></li>{/each}</ol>
  {:else if opened.recipe.steps.length}
    <div class="cook-step"><small>Step {progressState.step + 1} of {opened.recipe.steps.length}</small><p>{opened.recipe.steps[progressState.step]}</p><label class="check-label"><input type="checkbox" checked={progressState.steps.includes(progressState.step)} onchange={() => update({ steps: progressState.steps.includes(progressState.step) ? progressState.steps.filter((item) => item !== progressState.step) : [...progressState.steps, progressState.step] })} /> Step complete</label><div class="controls"><button class="secondary" disabled={progressState.step === 0} onclick={() => update({ step: progressState.step - 1 })}><ChevronLeft size={18} /> Previous</button><button class="secondary" disabled={progressState.step === opened.recipe.steps.length - 1} onclick={() => update({ step: progressState.step + 1 })}>Next <ChevronRight size={18} /></button></div></div>
  {/if}
  <h3>Ingredients</h3>
  <MetricToggle {metric} disabled={unitControlDisabled} change={setMetric} />
  <ul class="cook-ingredients">{#each opened.recipe.ingredients as ingredient (ingredient.id)}<li><label class="check-label"><input type="checkbox" checked={progressState.ingredients.includes(ingredient.id)} onchange={() => update({ ingredients: progressState.ingredients.includes(ingredient.id) ? progressState.ingredients.filter((item) => item !== ingredient.id) : [...progressState.ingredients, ingredient.id] })} /> {ingredient.amount && (metric || scale) ? `${displayRecipeAmount(scale ? multiply(ingredient.amount, scale) : ingredient.amount, ingredient.unit, metric)} ${ingredient.name}` : ingredient.original}</label></li>{/each}</ul>
  <h3>Timers</h3>
  {#each timers as timer (timer.id)}<div class="controls timer"><Clock3 size={19} /><strong>{timer.name}</strong><span role={timer.deadline <= now ? 'status' : 'timer'}>{timeLeft(timer.deadline)}</span><button class="quiet" onclick={() => timers = timers.filter((item) => item.id !== timer.id)}>Remove</button></div>{/each}
  {#if timers.length < 5}<form class="form-grid" onsubmit={addTimer}><label>Timer name<input bind:value={timerName} placeholder="Roast vegetables" maxlength="80" /></label><label>Minutes<input type="number" min="1" max="720" bind:value={minutes} required /></label><button class="secondary">Start timer</button></form>{/if}
{/if}
