<script lang="ts">
  import { Share2 } from '@lucide/svelte';
  import { api } from '$lib/client/requests';

  let { workspace, kind, id }: { workspace: string; kind: 'recipe' | 'menu'; id: string } = $props();
  let show = $state(false);
  let url = $state('');
  let status = $state('');
  let busy = $state(false);

  async function manage(action: 'create' | 'revoke') {
    busy = true;
    try {
      const response = await api<{ url?: string }>('/api/shares', 'POST', { action, workspace, kind, id });
      url = response.url ?? '';
      status = url ? 'Share link ready. A previous link for this item stops working.' : 'Share link revoked.';
    } catch (cause) { status = cause instanceof Error ? cause.message : 'The link could not be updated.'; }
    finally { busy = false; }
  }
</script>

<button class="secondary small" aria-expanded={show} onclick={() => show = !show}><Share2 size={15} /> Share {kind}</button>
{#if show}
  <div class="stack share-box"><p>Friends can sign in and save a copy with this link. The link expires after 30 days.</p>
    <div class="controls"><button class="secondary" disabled={busy} onclick={() => manage('create')}>Create or replace link</button><button class="quiet" disabled={busy} onclick={() => manage('revoke')}>Revoke link</button></div>
    {#if url}<label>Share link<input value={url} readonly /></label><button class="secondary" onclick={async () => { try { await navigator.clipboard.writeText(url); status = 'Share link copied.'; } catch { status = 'Select and copy the link above.'; } }}>Copy link</button>{/if}
    {#if status}<small role="status">{status}</small>{/if}
  </div>
{/if}
