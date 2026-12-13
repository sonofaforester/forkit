<script lang="ts">
  import { ForkKnife } from '@lucide/svelte';
  import '../fork-it.css';
</script>

<svelte:head><title>Install Fork It on iPhone</title></svelte:head>

<main class="installation standalone-card stack">
  <span class="brand"><ForkKnife size={29} /> Fork It</span>
  <h1>Install Fork It on iPhone</h1>
  <ol>
    <li>Open <a href="/">Fork It</a> in Safari on your iPhone.</li>
    <li>Tap <strong>Share</strong>. In some Safari layouts, open the page menu first.</li>
    <li>Choose <strong>Add to Home Screen</strong>. Turn on <strong>Open as Web App</strong> if Safari offers it, then tap <strong>Add</strong>.</li>
    <li>Open Fork It from the Home Screen and sign in while online.</li>
  </ol>
  <p>Before shopping offline, load <strong>Groceries</strong> in the Home Screen app and check <strong>Settings → Offline shopping</strong>.</p>
  <p><a href="https://support.apple.com/guide/iphone/open-as-web-app-iphea86e5236/27/ios/27" target="_blank" rel="noreferrer">Apple’s Safari installation guide</a></p>
  <a href="/" class="quiet">Back to Fork It</a>
</main>

<style>
  .installation { width: min(calc(100% - 1.8rem), 42rem); margin: clamp(1rem, 6vw, 4rem) auto; }
  h1 { font-size: clamp(1.9rem, 6vw, 3rem); }
  ol { margin: 0; padding-inline-start: 1.5rem; line-height: 1.55; }
  li + li { margin-top: .55rem; }
  .quiet { justify-self: start; }
</style>
