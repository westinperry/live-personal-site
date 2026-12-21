<script lang="ts">
  import { env } from '$env/dynamic/public';
  import { Companion } from '@westinperry/companion';
  import { anchors } from './stops';
  import { siteActor } from './characters/site';
</script>

{#if env.PUBLIC_COMPANION !== 'off'}
  <Companion {anchors} actor={siteActor} graphics={env.PUBLIC_COMPANION !== 'still'} />
{/if}
