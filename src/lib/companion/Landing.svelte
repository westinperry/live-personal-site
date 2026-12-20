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
  <div class="landing" data-landing={stop.id} use:anchors.register={stop}></div>
{/if}

<style>
  .landing {
    width: min(100%, 360px);
    height: 158px;
    margin: auto;
  }
  :global(.opening-screen) .landing {
    position: absolute;
    right: 5%;
    bottom: 4px;
  }
  :global(.page-intro:not(.split-intro)) .landing,
  :global(.about-intro:not(.has-portrait)) .landing {
    bottom: 30%;
  }
  :global(.home-section) .landing {
    margin-top: -2rem;
  }
  @media (min-width: 851px) {
    :global(#photo-gallery) .landing {
      position: absolute;
      left: 50%;
      transform: translateX(-50%);
    }
  }
  @media (max-width: 850px) {
    :global(#photo-gallery) .landing {
      flex-basis: 100%;
    }
  }
  @media (max-width: 850px) {
    .landing {
      height: 128px;
    }
    :global(.opening-screen) .landing,
    :global(.page-intro:not(.split-intro)) .landing,
    :global(.about-intro:not(.has-portrait)) .landing {
      inset: auto 0 42px;
    }
  }
</style>
