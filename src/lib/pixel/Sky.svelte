<script lang="ts">
  // Coordinates in the original 600 × 240 artwork, before the responsive crop.
  const stars = [
    [15, 89], [51, 35], [179, 19], [269, 68], [294, 21], [307, 92],
    [357, 45], [401, 101], [438, 73], [520, 32], [553, 66], [587, 40]
  ];
  // Each pass follows a diagonal streak in the sunset illustration.
  const passes = [[468, 28, 3], [602, 15, 15], [409, 49, 25]];
  const id = $props.id();
</script>

<svg aria-hidden="true" viewBox="0 0 600 240" preserveAspectRatio="none" shape-rendering="crispEdges">
  <defs>
    <radialGradient id="{id}-starlight">
      <stop stop-color="#fffaff" stop-opacity=".68" />
      <stop offset="1" stop-color="#ac98ff" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="{id}-lamp">
      <stop stop-color="#ffb458" stop-opacity=".8" />
      <stop offset="1" stop-color="#ff7038" stop-opacity="0" />
    </radialGradient>
    <linearGradient id="{id}-tail">
      <stop stop-color="#fff4d2" />
      <stop offset="1" stop-color="#bab5ff" stop-opacity="0" />
    </linearGradient>
  </defs>
  <g class="night">
    {#each stars as [x, y], i}
      <g class="star" transform="translate({x + .5} {y + .5})"
        style:animation-duration="{4.5 + i % 5 * .7}s" style:animation-delay="{-i * 2.37}s">
        <circle r="6" fill="url(#{id}-starlight)" />
        <path d="M-.5-3.5h1v3h3v1h-3v3h-1v-3h-3v-1h3z" fill="#fff8cb" />
      </g>
    {/each}
    {#each passes as [x, y, delay]}
      <g transform="translate({x} {y}) rotate(-22)">
        <g class="meteor" style:animation-delay="{delay}s">
          <circle r="5" fill="url(#{id}-starlight)" />
          <path fill="url(#{id}-tail)" d="M0-.5h37v1H0z" />
          <path fill="#fff9dc" d="M-1-1h2v2h-2z" />
        </g>
      </g>
    {/each}
  </g>
  <g class="beacon">
    <circle cx="461" cy="77" r="7" fill="url(#{id}-lamp)" />
    <path d="M460 76h2v2h-2z" fill="#fff2a2" />
  </g>
  <g class="windows">
    <ellipse cx="469" cy="111" rx="24" ry="11" fill="url(#{id}-lamp)" />
    <path fill="#fff8ad" d="M452 107h5v9h-5zm6 0h5v9h-5zm6 0h5v9h-5zm6 0h5v9h-5zm10 1h3v7h-3zm4 0h3v7h-3z" />
  </g>
</svg>

<style>
  svg {
    position:absolute; top:0; height:100%; aspect-ratio:5/2;
    width:var(--art-width, 100%); left:var(--art-align, 0%);
    transform:translateX(calc(-1 * var(--art-align, 0%)));
    background-image:var(--land);
    background-size:100% 100%;
    background-repeat:no-repeat;
    image-rendering:pixelated; pointer-events:none;
  }
  :global([data-sky=sunrise]) .night g { animation:none; }
  .star, .meteor, .beacon, .windows { opacity:0; }
  @media (prefers-reduced-motion:no-preference) {
    .star { animation:twinkle ease-in-out infinite; }
    .meteor { animation:shoot 35s linear infinite; }
    .beacon { animation:glow 4.8s ease-in-out infinite; }
    .windows { animation:flicker 7.3s ease-in-out infinite; }
  }
  @keyframes twinkle {
    0%, 30%, 75%, 100% { opacity:0; }
    50% { opacity:.68; }
    62% { opacity:.21; }
  }
  @keyframes shoot {
    0% { opacity:0; transform:translateX(0); }
    1% { opacity:.72; }
    3.3% { opacity:.55; }
    5%, 100% { opacity:0; transform:translateX(-190px); }
  }
  @keyframes glow {
    0%, 60%, 100% { opacity:.06; }
    25% { opacity:.68; }
  }
  @keyframes flicker {
    0%, 32%, 62%, 100% { opacity:.12; }
    21%, 68% { opacity:.26; }
    26%, 76% { opacity:.05; }
    46%, 91% { opacity:.32; }
  }
</style>
