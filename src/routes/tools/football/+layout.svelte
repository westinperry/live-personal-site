<script lang="ts">
  import { page } from '$app/state';
  import '$lib/football/styles.css';
  let { children } = $props();
  const tabs = [['', 'Research'], ['/fantasy', 'Fantasy'], ['/replay', 'Game Replay'], ['/bets', 'Bets'], ['/query', 'Query Lab'], ['/settings', 'Settings']];
</script>
<svelte:head><meta name="robots" content="noindex,nofollow"/></svelte:head>
<div class="football-app">
  <nav class="football-tabs" aria-label="Football sections">
    {#each tabs as [path, label]}<a href={'/tools/football' + path} aria-current={page.url.pathname === '/tools/football' + path ? 'page' : undefined}>{label}</a>{/each}
  </nav>
  {@render children()}
</div>
