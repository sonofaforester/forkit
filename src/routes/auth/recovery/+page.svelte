<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { ForkKnife } from '@lucide/svelte';
  import { api, RequestFailure } from '$lib/client/requests';
  import '../../fork-it.css';

  let proof = $state('');
  let proofType = $state<'token' | 'code'>('token');
  let email = $state('');
  let password = $state('');
  let confirm = $state('');
  let mode = $state<'request' | 'reset' | 'invalid' | 'updated'>('request');
  let ready = $state(false);
  let busy = $state(false);
  let message = $state('');
  let heading: HTMLHeadingElement;

  onMount(() => {
    const readLink = () => {
      if (!location.hash && !location.search) return;
      const query = new URLSearchParams(location.search);
      const token = new URLSearchParams(location.hash.slice(1)).get('token_hash');
      proofType = token ? 'token' : 'code';
      proof = token ?? query.get('code') ?? '';
      history.replaceState(history.state, '', location.pathname);
      mode = proof ? 'reset' : 'invalid';
      if (proof && proofType === 'code') message = 'Use the browser where you requested the reset link.';
    };
    readLink();
    ready = true;
    window.addEventListener('hashchange', readLink);
    return () => window.removeEventListener('hashchange', readLink);
  });

  async function show(next: typeof mode) {
    mode = next;
    await tick();
    heading.focus();
  }

  async function requestLink(event: SubmitEvent) {
    event.preventDefault();
    message = '';
    busy = true;
    try {
      await api('/api/password-recovery', 'POST', { action: 'request', email });
      message = 'If an account uses that email, we’ll send a reset link.';
    } catch {
      message = 'Could not request a link. Check your connection and try again.';
    } finally { busy = false; }
  }

  async function resetPassword(event: SubmitEvent) {
    event.preventDefault();
    message = '';
    if (password !== confirm) { message = 'The passwords don’t match.'; return; }
    busy = true;
    try {
      await api('/api/password-recovery', 'POST', { action: 'reset', proofType, proof, password });
      proof = password = confirm = '';
      await show('updated');
    } catch (cause) {
      if (cause instanceof RequestFailure && (cause.status === 400 || cause.status === 410 || cause.status === 422)) {
        proof = password = confirm = '';
        message = cause.status === 400 ? '' : cause.message;
        await show('invalid');
      } else {
        message = 'Could not set the password. Check your connection and try again.';
      }
    } finally { busy = false; }
  }
</script>

<svelte:head>
  <title>Reset your password | Fork It</title>
  <meta name="referrer" content="no-referrer" />
</svelte:head>

<main class="recovery">
  <div class="auth-box standalone-card stack">
    <span class="brand"><ForkKnife size={29} /> Fork It</span>
    <h1 bind:this={heading} tabindex="-1">
      {mode === 'reset' ? 'Choose a new password' : mode === 'updated' ? 'Password updated' : mode === 'invalid' ? 'Request a new link' : 'Reset your password'}
    </h1>
    {#if mode === 'request'}
      <form class="stack" onsubmit={requestLink}>
        <label>Account email<input type="email" autocomplete="email" maxlength="254" bind:value={email} required /></label>
        <button class="primary" disabled={!ready || busy}>{busy ? 'Requesting…' : 'Send reset link'}</button>
      </form>
    {:else if mode === 'reset'}
      <form class="stack" onsubmit={resetPassword}>
        <label>New password<input type="password" autocomplete="new-password" minlength="8" maxlength="128" bind:value={password} required /></label>
        <label>Confirm new password<input type="password" autocomplete="new-password" minlength="8" maxlength="128" bind:value={confirm} required /></label>
        <button class="primary" disabled={!ready || busy}>{busy ? 'Updating…' : 'Update password'}</button>
      </form>
    {:else if mode === 'invalid'}
      {#if !message}<p>This reset link has expired, was already used, or is invalid.</p>{/if}
      <button class="primary" onclick={() => { message = ''; void show('request'); }}>Request a new link</button>
    {:else}
      <p>Sign in with your new password to open your kitchen.</p>
    {/if}
    {#if message}<p class="notice" role="status">{message}</p>{/if}
    <a href="/" class="quiet">Back to sign in</a>
  </div>
</main>

<style>
  .recovery { min-height: 100svh; display: grid; place-items: center; padding: 2rem 1.25rem; }
  .recovery h1 { font-size: clamp(1.75rem, 5vw, 2.5rem); }
  .recovery a { justify-self: start; }
</style>
