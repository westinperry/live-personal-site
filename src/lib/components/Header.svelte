<script lang="ts">
  import { onMount } from 'svelte';
  import { page } from '$app/state';
  let { compact = false, about, hasContact = false }: {
    compact?: boolean; about?: () => void; hasContact?: boolean
  } = $props();

  const playground = $derived(page.route.id === '/playground');
  let ready = $state(false);
  onMount(() => { ready = true; });

  function toggleTheme() {
    const root = document.documentElement;
    root.dataset.sky = root.dataset.sky === 'sunrise' ? 'sunset' : 'sunrise';
    try { localStorage.setItem('wp-sky', root.dataset.sky); } catch {}
  }
</script>

<header class:compact>
  <a class="mark" href="/" aria-label="Westin Perry home">
    <svg viewBox="0 0 53 26" width="53" height="26" fill="currentColor" aria-hidden="true">
      <path d="M0 2h5v15h4V8h5v9h4V2h5v18h-3v4h-8v-4h-1v4H3v-4H0zM27 2h14v3h3v11h-3v3h-9v5h-5zm5 5v7h7V7z" fill-rule="evenodd"/>
      <path fill="var(--violet)" d="M47 18h6v6h-6z"/>
    </svg>
  </a>
  <nav aria-label="Main navigation">
    {#if !compact || playground}
      <div class="tabs">
        {#if playground}
          <a href="/">Home</a>
        {:else}
          <button disabled={!ready} onclick={about}>About</button>
          <a href="#projects">Projects</a>
          <a href="#photos">Photos</a>
          {#if hasContact}<a href="#contact">Contact</a>{/if}
        {/if}
        <a href="/playground" aria-current={playground ? 'page' : undefined}>Playground</a>
      </div>
    {/if}
    <button disabled={!ready} class="toggle" title="Switch between sunrise and sunset" onclick={toggleTheme}>
      <span class="sun" title="Switch to sunrise">
        <svg viewBox="0 0 20 20" aria-label="Switch to sunrise" role="img" fill="currentColor">
          <path d="M9 0h2v3H9zm0 17h2v3H9zM0 9h3v2H0zm17 0h3v2h-3zM3 3h2v2H3zm12 0h2v2h-2zM3 15h2v2H3zm12 0h2v2h-2zM7 5h6v2h2v6h-2v2H7v-2H5V7h2z"/>
        </svg>
      </span>
      <span class="moon" title="Switch to sunset">
        <svg viewBox="0 0 20 20" aria-label="Switch to sunset" role="img" fill="currentColor">
          <path d="M6 1h5v2H8v3H7v4h2v2h3v1h4v-2h3v3h-2v2h-2v2H6v-2H3v-3H1V6h2V3h3zM15 1h1v2h2v1h-2v2h-1V4h-2V3h2z"/>
        </svg>
      </span>
    </button>
    {#if page.data.signedIn}
      {#if page.data.isAdmin && !compact}
        <a class="login-link" href="/admin">Admin</a>
      {:else}
        <form method="POST" action="/login?/logout">
          <button class="login-link" title={page.data.accountLabel ?? 'Log out'}>Log out</button>
        </form>
      {/if}
    {:else if !compact}
      <a class="login-link" href="/login">
        Log in
        <svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M4 2h10v10h-2V6h-2V4H4zM2 12h2v-2h2V8h2V6h2V4h2v2h-2v2H8v2H6v2H4v2H2z"/></svg>
      </a>
    {/if}
  </nav>
</header>

<style>
  header, nav, .login-link, .mark, .toggle { display:flex; align-items:center; }
  header { height:var(--header); padding-inline:var(--pad); justify-content:space-between; position:relative; z-index:3; }
  nav { gap:clamp(18px,2.5vw,46px); font-size:.94rem; font-weight:500; }
  .tabs { display:flex; align-items:center; gap:inherit; }
  button { padding:0; border:none; color:inherit; background:none; }
  a { text-decoration:none; }
  a[aria-current=page], a:hover, button:hover { color:var(--violet); }
  .login-link { gap:9px; border:1px solid var(--border); background:var(--panel); padding:8px 14px; border-radius:6px; white-space:nowrap; }
  .login-link svg { width:15px; }
  .toggle { padding:8px; margin:-6px; }
  .sun,.moon { display:flex; }
  .toggle svg { width:22px; height:22px; }
  .sun { color:#ffdc8b; }
  .moon { display:none; color:#4b3584; }
  :global([data-sky=sunrise]) .moon { display:flex; }
  :global([data-sky=sunrise]) .sun { display:none; }
  @media(max-width:680px) {
    header { padding-inline:5vw; }
    .mark svg { width:clamp(32px,10vw,44px); }
    nav { font-size:clamp(11px,3.2vw,14px); gap:2.3vw; }
    .toggle svg { width:18px; height:18px; }
    .login-link { padding:6px 8px; }
    .login-link svg { display:none; }
  }
  @media(max-width:510px) {
    header:not(.compact) { padding-bottom:25px; }
    header:not(.compact) nav { font-size:clamp(12px,3.35vw,14px); gap:16px; }
    header:not(.compact) .tabs {
      position:absolute; inset:auto 4vw 0; justify-content:space-between;
      gap:0; line-height:28px;
    }
    header:not(.compact) .login-link { padding:4px 9px; }
  }
  @media(max-width:350px) {
    header { padding-inline:3vw; }
    .login-link { padding-inline:6px; }
  }
</style>
