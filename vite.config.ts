import adapter from '@sveltejs/adapter-cloudflare';
import { sveltekit } from '@sveltejs/kit/vite';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  plugins: [sveltekit({
    preprocess: vitePreprocess(),
    adapter: adapter(),
    serviceWorker: { register: true, options: { updateViaCache: 'none' } }
  })],
  resolve: { alias: { $lib: fileURLToPath(new URL('./src/lib', import.meta.url)) } }
});
