<script lang="ts">
  import { version } from '$app/env';

  let { children } = $props();
</script>

<svelte:head><meta name="fork-it-build" content={version} /></svelte:head>
{@render children()}
