<script lang="ts">
  import { onMount } from 'svelte';
  import { api } from '$lib/client/requests';

  let { workspace }: { workspace: string } = $props();
  const endpoint = $derived(`/api/calendar-feed?${new URLSearchParams({ workspace })}`);

  let enabled = $state(false);
  let url = $state('');
  let status = $state('');
  let busy = $state(false);

  onMount(() => {
    void api<{ enabled: boolean }>(endpoint).then((response) => enabled = response.enabled).catch((cause: Error) => status = cause.message);
  });

  async function change(action: 'POST' | 'DELETE') {
    busy = true;
    status = '';
    try {
      const response = await api<{ url?: string; enabled?: boolean }>(endpoint, action);
      url = response.url ?? '';
      enabled = action === 'POST';
      status = enabled ? 'The calendar link is ready to copy.' : 'Calendar link revoked.';
    } catch (cause) { status = cause instanceof Error ? cause.message : 'The calendar link could not be updated.'; }
    finally { busy = false; }
  }
</script>

<section class="stack">
  <h3>Calendar subscription</h3>
  <p>Use a private iCalendar link to subscribe from a calendar app. Anyone with the link can view the feed. Replacing or revoking it disables the previous link.</p>
  <div class="controls"><button class="secondary" disabled={busy} onclick={() => change('POST')}>{enabled ? 'Replace calendar link' : 'Create calendar link'}</button>{#if enabled}<button class="quiet" disabled={busy} onclick={() => change('DELETE')}>Revoke link</button>{/if}</div>
  {#if url}<label>Calendar link<input value={url} readonly /></label><button class="secondary" onclick={async () => { try { await navigator.clipboard.writeText(url); status = 'Calendar link copied.'; } catch { status = 'Select and copy the link above.'; } }}>Copy link</button>{/if}
  {#if status}<small role="status">{status}</small>{/if}
</section>
