import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

export default defineConfig({
  plugins: [svelte()],
  publicDir: '../static',
  // Running the rig preview must not replace the site's optimized dependencies.
  cacheDir: '../node_modules/.vite-companion-preview'
});
