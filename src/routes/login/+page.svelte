<script lang="ts">
  import LoginForm from '$lib/components/LoginForm.svelte';
  import Sky from '$lib/pixel/Sky.svelte';
  let { form } = $props();
</script>
<svelte:head><title>Log in — Westin Perry</title><meta name="robots" content="noindex,nofollow" /></svelte:head>
<section>
  <div class="land"><Sky /></div>
  <div>
    <h1>
      <svg viewBox="0 0 24 16" shape-rendering="crispEdges" aria-hidden="true">
        <path fill="#ab5339" d="M3 3h8v2h2v2h10v8h-3v-3h-2v2h-3v-2h-2v2h-2v2H3v-2H1V5h2z"/>
        <path fill="#ffbd54" fill-rule="evenodd" d="M3 1h8v2h2v2h10v8h-3v-3h-2v2h-3v-2h-2v2h-2v2H3v-2H1V3h2zM4 5v5h5V5z"/>
        <path fill="#fff6ae" d="M3 1h8v2H3zm10 4h10v2H13z"/>
        <path fill="#452853" d="M4 5h5v5H4z"/>
      </svg>
      Log in
    </h1>
    <LoginForm serverError={form?.loginError ?? ''}/>
  </div>
</section>
<style>
  section {
    min-height:calc(100svh - var(--header));
    display:flex; align-items:center; padding:48px var(--pad) 16vh;
    position:relative; isolation:isolate;
  }
  .land {
    position:absolute; inset:calc(0px - var(--header)) 0 0; z-index:-1;
    overflow:clip; pointer-events:none;
  }
  div:not(.land) { width:min(100%, 320px); }
  h1 { display:flex; align-items:center; gap:18px; font-size:56px; letter-spacing:-.055em; margin-bottom:36px; }
  svg { width:48px; }
  @media(max-width:840px) {
    section { justify-content:center; padding-block:48px 365px; }
    .land { top:auto; height:355px; --art-width:auto; --art-align:84%; mask-image:linear-gradient(transparent,black 25%); }
  }
</style>
