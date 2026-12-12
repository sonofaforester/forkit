<script lang="ts">
  import { api } from '$lib/client/requests';
  import type { WorkspaceView } from '$lib/domain/model';

  let { view, switchTo, reload }: { view: WorkspaceView; switchTo: (id: string) => Promise<void>; reload: () => Promise<void> } = $props();
  const kitchen = $derived(view.kitchens.find((item) => item.id === view.workspaceId));
  const originalName = () => view.kitchens.find((item) => item.id === view.workspaceId)?.name ?? '';
  let name = $state(originalName());
  let invite = $state('');
  let status = $state('');
  let busy = $state(false);

  async function manage(action: string, data: Record<string, string> = {}) {
    busy = true;
    status = '';
    try {
      const response = await api<{ url?: string }>('/api/households', 'POST', { action, workspace: view.workspaceId, ...data });
      invite = response.url ?? '';
      if (invite) status = 'Single-use invitation created. It expires in seven days.';
      else { status = 'Household updated.'; await reload(); }
    } catch (cause) { status = cause instanceof Error ? cause.message : 'The household could not be updated.'; }
    finally { busy = false; }
  }
</script>

<section class="stack">
  <h3>Household access</h3>
  <label>Current kitchen<select value={view.workspaceId} disabled={busy} onchange={(event) => switchTo(event.currentTarget.value)}>{#each view.kitchens as item (item.id)}<option value={item.id}>{item.name}{item.role === 'owner' ? ' (owner)' : ''}</option>{/each}</select></label>
  {#if kitchen?.role === 'owner'}
    <form class="quick-add" onsubmit={(event) => { event.preventDefault(); void manage('rename', { name }); }}><label class="sr-only" for="kitchen-name">Kitchen name</label><input id="kitchen-name" bind:value={name} maxlength="100" required /><button class="secondary" disabled={busy}>Rename</button></form>
    <div class="controls"><button class="secondary" disabled={busy} onclick={() => manage('invite')}>Create invitation</button><button class="quiet" disabled={busy} onclick={() => manage('revoke-invites')}>Revoke unused invitations</button></div>
    {#if invite}<label>Invitation link<input value={invite} readonly /></label><button class="secondary" onclick={async () => { try { await navigator.clipboard.writeText(invite); status = 'Invitation copied.'; } catch { status = 'Select and copy the link above.'; } }}>Copy invitation</button>{/if}
  {/if}
  {#each view.members as member (member.id)}
    <div class="controls"><span>{member.id === view.accountId ? 'You' : member.label || 'Kitchen owner'}</span><small>{member.role}</small>{#if kitchen?.role === 'owner' && member.role === 'member'}<button class="quiet" disabled={busy} onclick={() => manage('remove-member', { member: member.id })}>Remove access</button>{/if}</div>
  {/each}
  {#if status}<small role="status">{status}</small>{/if}
</section>
