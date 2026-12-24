<script lang="ts">
  let { kind, active }: { kind: string; active: boolean } = $props();
</script>

<svg viewBox="0 0 32 32" shape-rendering="crispEdges" class:active>
  <path fill="#20192d" opacity=".4" d="M3 30h26v2H3z"/>
  {#if kind === 'fire'}
    <g class="flame">
      <path fill="#c44436" d="M6 27V17h3v3h2v-7h3V7h3v3h2v5h2v4h2v-4h2v12z"/>
      <path fill="#ff8d30" d="M8 27v-6h3v2h2v-8h3v-4h1v6h2v4h4v6z"/>
      <path fill="#ffe36c" d="M12 27v-4h2v-4h3v3h3v5z"/>
    </g>
    <path fill="#3a2330" d="M4 25h24v6H4z"/>
    <path fill="#935139" d="M5 26h22v3H5z"/>
    <path fill="#e19357" d="M5 26h3v3H5zm18 0h3v3h-3z"/>
    {#if active}<path class="rise" fill="#ffd471" d="M6 10h2v2H6zm14-5h2v2h-2zm-9-4h1v2h-1zM24 11h2v2h-2z"/>{/if}
  {:else if kind === 'synth'}
    <path fill="#342b4e" d="M7 17h3v14H7zm15 0h3v14h-3zM1 10h30v10H1z"/>
    <path fill="#b788ef" d="M2 11h28v7H2z"/>
    <path fill="#623993" d="M3 12h6v1H3z"/>
    <path fill="#fff1d2" d="M3 14h26v4H3z"/>
    <path fill="#2c243e" d="M5 14h2v3H5zm4 0h2v3H9zm6 0h2v3h-2zm4 0h2v3h-2zm4 0h2v3h-2z"/>
    <path fill="#ff9c53" d="M25 11h4v2h-4z"/>
    {#if active}<path class="rise" fill="#bd83ff" d="M9 0h6v2h-4v6H7V5h2zm11-6h6v2h-4v6h-4v-3h2z"/>{/if}
  {:else if kind === 'camera'}
    <path fill="#322941" d="M5 4h7V2h8v2h7v12h-9v3h2v4h2v4h2v4h-3v-4h-2v-4h-2v8h-2v-8h-2v4h-2v4H8v-4h2v-4h2v-4h2v-3H5z"/>
    <path fill="#a196b3" d="M6 5h20v4H6z"/>
    <path fill="#fbce7b" d="M22 6h3v2h-3z"/>
    <path fill="#d2c9d3" d="M13 6h6v2h2v5h-2v2h-6v-2h-2V8h2z"/>
    <path fill="#1f3247" d="M14 7h4v2h2v3h-2v2h-4v-2h-2V9h2z"/>
    <path fill="#71b5c1" d="M14 8h3v2h-3z"/>
    {#if active}<path class="flash" fill="#fffade" d="M23-3h2v5h5v2h-5v5h-2V4h-5V2h5z"/>{/if}
  {:else if kind === 'mailbox'}
    <path fill="#342339" d="M12 18h7v13h-7zM5 17h21v5H5z"/>
    <path fill="#92503b" d="M13 21h5v10h-5zM6 18h19v3H6z"/>
    <path fill="#efac68" d="M13 22h2v8h-2zM6 19h18v1H6z"/>
    <path fill="#221e40" d="M3 19V9h2V7h2V5h17v2h2v2h2v10z"/>
    <path fill="#5295c5" d="M4 18v-8h2V8h2V6h13v2h-2v2h-2v8z"/>
    <path fill="#9ae5ee" d="M6 10V8h2V6h13v2H9v2z"/>
    <path fill="#365685" d="M4 16h13v2H4zM19 18v-8h2V8h4v2h2v8z"/>
    <path fill="#a2f0ee" d="M19 18v-8h2V8h4v2h-4v8z"/>
    <path fill="#221e40" d="M21 11h6v2h-6z"/>
    <g class="handle">
      <path fill="#962d4f" d="M11 14V2h7v5h-4v7z"/>
      <path fill="#ff5950" d="M11 13V2h6v4h-4v7z"/>
      <path fill="#ffb36a" d="M11 2h6v1h-6z"/>
    </g>
    <path fill="#ffcf79" d="M11 12h2v2h-2z"/>
    {#if active}
      <g class="letter">
        <path fill="#442345" d="M9 0h14v10H9z"/>
        <path fill="#fff5d8" d="M10 1h12v8H10z"/>
        <path fill="#d89873" d="M10 2h2v1h2v1h4V3h2V2h2v1h-2v1h-2v1h-4V4h-2V3h-2z"/>
        <path fill="#ef525f" d="M14 4h4v2h-1v1h-2V6h-1z"/>
      </g>
    {/if}
  {/if}
</svg>

<style>
  svg { width:100%; display:block; overflow:visible; }
  .active .flame { transform-origin:bottom; animation:flicker .5s steps(3) infinite alternate; filter:drop-shadow(0 0 4px #ff883e); }
  .rise { animation:rise 1.2s steps(6) infinite; }
  .flash { animation:flash 1.6s steps(1) infinite; }
  .handle { transform-origin:12px 13px; transform:rotate(-90deg); }
  .active .handle { animation:raise 3.6s steps(4); }
  .letter { animation:post 3.6s steps(8) both; }
  @keyframes raise { 0%,30%,100% { transform:rotate(-90deg); } 42%,87% { transform:rotate(0); } }
  @keyframes post {
    0%,34% { opacity:0; transform:translateY(2px); }
    50%,75% { opacity:1; transform:translateY(-11px); }
    95%,100% { opacity:0; transform:translateY(-17px); }
  }
  @keyframes flicker { to { transform:scaleY(1.25); } }
  @keyframes rise { to { transform:translateY(-10px); opacity:0; } }
  @keyframes flash { 0%,60% { opacity:0; } 65%,80% { opacity:1; } 85%,100% { opacity:0; } }
  :global(.route.paused) svg * { animation-play-state:paused; }
</style>
