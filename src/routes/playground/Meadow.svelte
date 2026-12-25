<script lang="ts">
  // A repeatable patch of grass keeps the scene still when the controls change.
  const id = $props.id();
  const trees = [[-10,4,1.4],[14,7,1],[32,2,.7],[54,3,.48],[242,6,.63],[255,3,.85],[276,5,1.25],[294,8,1.45]];
</script>

<div class="sky"></div>
<svg viewBox="0 0 300 120" preserveAspectRatio="none" shape-rendering="crispEdges" aria-hidden="true">
  <defs>
    <pattern width="42" height="27" patternUnits="userSpaceOnUse" id="{id}-grass">
      <rect width="42" height="27" fill="var(--grass)" />
      <path fill="var(--shade)" d="M2 5h6v1H2zM16 12h4v1h-4zM35 7h3v1h-3zM27 22h8v1h-8zM9 24h3v1H9z"/>
      <path fill="var(--blades)" d="M3 3h1v1h1V2h1v3H3zM29 19h1v2h1v-1h1v2h-3zM19 4h2v1h-2zM4 16h2v1H4zM38 15h2v1h-2z"/>
    </pattern>
    <g id="{id}-tree">
      <path fill="var(--shade)" d="M0 23h20v3H0z"/>
      <path fill="#523646" d="M8 16h4v9H8z"/>
      <path fill="var(--pine)" d="M9 0h2v4h2v4h2v3h-2v2h3v3h2v3h-2v1h4v3H0v-3h4v-1H2v-3h2v-3h3v-2H5V8h2V4h2z"/>
      <path fill="var(--fir)" d="M9 1h1v6H8v2H6V8h1V5h2zM7 12h3v2H8v2H5v1H3v-1h2v-2h2zM6 18h3v1H7v2H3v-1h3zM12 15h2v1h-2z"/>
    </g>
  </defs>
  <path fill="var(--shade)" d="M0 16h47v-2h23v2h45v-1h61v2h28v-4h44v-2h52v109H0z" />
  <path fill="url(#{id}-grass)" d="M0 20h46v-2h26v2h41v-1h60v2h32v-3h41v-2h54v104H0z"/>
  {#each trees as [x,y,s]}
    <use href="#{id}-tree" transform="translate({x} {y}) scale({s})" />
  {/each}
  <use href="#{id}-tree" transform="translate(-3 88) scale(1.4)" />
  <use href="#{id}-tree" transform="translate(19 102) scale(.8)" />
  <use href="#{id}-tree" transform="translate(282 92) scale(1.3)" />
  <path fill="#ffce79" d="M64 63h2v2h-2zM60 66h1v1h-1zM217 102h2v2h-2zM226 100h2v2h-2zM146 61h2v2h-2zM194 25h2v2h-2z"/>
  <path fill="#daafff" d="M198 66h2v2h-2zM203 64h2v2h-2zM110 28h2v2h-2zM104 31h2v2h-2zM40 91h2v2h-2z"/>
</svg>

<style>
  .sky, svg { position:absolute; width:100%; left:0; pointer-events:none; }
  .sky { top:0; height:48%; background-image:var(--land); background-size:100% 100%; background-repeat:no-repeat; }
  svg {
    bottom:0; height:77%;
    --grass:#244b48; --shade:#173738; --blades:#37605a; --pine:#0e2b32; --fir:#25605a;
  }
  :global([data-sky=sunrise]) svg {
    --grass:#91b862; --shade:#779f54; --blades:#aed47b; --pine:#2d6551; --fir:#57935e;
  }
</style>
