<script lang="ts">
  import { onMount } from 'svelte';
  import { api } from '$lib/client/requests';

  let { workspace, online }: { workspace: string; online: boolean } = $props();
  const endpoint = $derived(`/api/grocery-share?${new URLSearchParams({ workspace })}`);
  let enabled = $state<boolean | undefined>();
  let url = $state('');
  let status = $state('');
  let busy = $state(false);

  onMount(() => {
    void api<{ enabled: boolean }>(endpoint).then((result) => enabled = result.enabled)
      .catch((cause: Error) => { status = cause.message; });
  });

  async function update(method: 'POST' | 'DELETE') {
    busy = true;
    status = '';
    try {
      const result = await api<{ enabled: boolean; url?: string }>(endpoint, method);
      enabled = result.enabled;
      url = result.url ?? '';
      status = enabled ? 'Grocery link ready.' : 'Grocery link revoked.';
    } catch (cause) {
      status = cause instanceof Error ? cause.message : 'The grocery link could not be updated.';
    } finally { busy = false; }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      status = 'Grocery link copied.';
    } catch { status = 'Select and copy the grocery link above.'; }
  }
</script>

<section class="recipe-filters stack" aria-label="View-only grocery link">
  <p>Anyone with the link can view the remaining items from all stores and the dates from your kitchen’s synced grocery list. Replacing or revoking the link disables the previous link.</p>
  <div class="controls">
    <button class="secondary small" disabled={!online || busy || enabled === undefined} onclick={() => update('POST')}>{enabled ? 'Replace grocery link' : 'Create grocery link'}</button>
    {#if enabled}<button class="quiet" disabled={!online || busy} onclick={() => update('DELETE')}>Revoke grocery link</button>{/if}
  </div>
  {#if url}
    <label>Grocery link<input value={url} readonly /></label>
    <div class="controls"><button class="secondary small" onclick={copy}>Copy grocery link</button></div>
  {/if}
  {#if status}<small role="status">{status}</small>{/if}
</section>
