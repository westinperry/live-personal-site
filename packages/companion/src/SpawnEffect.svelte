<script lang="ts">
  import type { Snippet } from 'svelte';

  // The parent is positioned at the character's feet. Its width sets the
  // effect size. Keep the original canvas mounted across repeated spawns.
  let { progress, children }: { progress?: number; children: Snippet } = $props();
  const t = $derived(progress ?? 1);
  const pop = $derived(Math.min(1, t / .75));
  const scale = $derived(1 + 2.7 * (pop - 1) ** 3 + 1.7 * (pop - 1) ** 2);
  const sparks = [[-22,-54],[30,-67],[-42,-24],[40,-19],[-36,-78],[15,-88],[-10,-94],[43,-46]];
</script>

<div class="body" style:transform={progress == null ? undefined : 'scale(' + scale + ')'}>
  {@render children()}
</div>
{#if progress != null}
  <svg aria-hidden="true" viewBox="-50 -100 100 100" shape-rendering="crispEdges" fill="none">
    <ellipse cx="0" cy="-1" rx={8 + 37 * t} ry={2 + 8 * t} stroke="#c197ff"
      stroke-width="3" opacity={1 - t} />
    {#each sparks as [x,y], i}
      {@const spread = 1 - (1 - t) ** 2}
      <path d="M-2-6h4v4h4v4H2v4h-4V2h-4v-4h4z" fill={i % 2 ? '#ffda79' : '#caa6ff'}
        transform={'translate(' + x * spread + ' ' + y * spread + ') scale(' + (1 - t ** 2) + ')'} />
    {/each}
  </svg>
{/if}

<style>
  .body { position:absolute; inset:0; transform-origin:0 0; }
  svg { position:absolute; width:100%; left:-50%; bottom:100%; overflow:visible; pointer-events:none; }
</style>
