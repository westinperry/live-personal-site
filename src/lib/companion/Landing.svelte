<script lang="ts">
  import { onMount } from 'svelte';
  import { env } from '$env/dynamic/public';
  import type { Stop } from '@westinperry/companion';
  import { anchors } from './stops';
  let { stop }: { stop: Stop } = $props();
  let enabled = $state(false);
  onMount(() => {
    enabled = env.PUBLIC_COMPANION !== 'off';
  });
</script>

{#if enabled}
  <div class="landing" data-landing={stop.id} {@attach anchors.register(stop)}></div>
{/if}

<style>
  .landing {
    width: min(100%, 360px);
    height: 158px;
    margin: auto;
  }
  @media (max-width: 850px) {
    .landing { height: 128px; }
  }
</style>
