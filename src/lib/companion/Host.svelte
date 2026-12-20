<script lang="ts">
  import { page } from '$app/state';
  import { env } from '$env/dynamic/public';
  import { Companion } from '@westinperry/companion';
  import { anchors, viewing, navigationOpen } from './stops';
  import { siteActor } from './characters/site';
</script>

{#if env.PUBLIC_COMPANION !== 'off' && page.status === 200 && !page.error && ['/', '/photos', '/log', '/about'].includes(page.url.pathname)}
  <Companion
    {anchors}
    actor={siteActor}
    pageKey={page.url.pathname}
    pageEntry="walk-in"
    entryCorner="bottom-left"
    connected={page.url.pathname === '/'}
    graphics={env.PUBLIC_COMPANION !== 'still'}
    suspended={$viewing || $navigationOpen}
  />
{/if}
