<script lang="ts">
  import { page } from '$app/state';
  let { signedIn = false, isAdmin = false, accountLabel = null }: { signedIn?: boolean; isAdmin?: boolean; accountLabel?: string | null } = $props();
  let open = $state(false);
  let toolsMenu: HTMLDetailsElement;
  const links = [['/photos','Photos'],['/log','Log'],['/about','About']];
</script>
<svelte:window onclick={(event) => { if (toolsMenu && !toolsMenu.contains(event.target as Node)) toolsMenu.open = false; }} onkeydown={(event) => { if (event.key === 'Escape' && toolsMenu?.open) { toolsMenu.open = false; toolsMenu?.querySelector('summary')?.focus(); } }}/>
<header class="site-header">
  <a class="wordmark" href="/">Westin Perry</a>
  <button class="menu" type="button" aria-expanded={open} aria-controls="site-nav" onclick={() => { open=!open; if (toolsMenu) toolsMenu.open=false; }}>Menu</button>
  <nav id="site-nav" class:open aria-label="Main navigation">
    {#each links as link}<a href={link[0]} aria-current={page.url.pathname.startsWith(link[0])?'page':undefined} onclick={()=>open=false}>{link[1]}</a>{/each}
    <details class="tools-menu" bind:this={toolsMenu}>
      <summary class:active={page.url.pathname.startsWith('/tools/')}>Tools</summary>
      <div class="tools-links">
        <a href="/tools/budget" aria-current={page.url.pathname==='/tools/budget'?'page':undefined} onclick={()=>{if (toolsMenu) toolsMenu.open=false;open=false}}>Budget</a>
        <a href="/tools/football" aria-current={page.url.pathname.startsWith('/tools/football')?'page':undefined} onclick={()=>{if (toolsMenu) toolsMenu.open=false;open=false}}>Football</a>
      </div>
    </details>
    {#if signedIn}
      {#if isAdmin}<a href="/admin" aria-current={page.url.pathname.startsWith('/admin')?'page':undefined} onclick={()=>open=false}>Admin</a>{/if}
      <div class="account" role="group" aria-label="Signed-in account">
        <span class="account-name" title={accountLabel ?? 'Signed in'}>{accountLabel ?? 'Signed in'}</span>
        <form method="POST" action="/login?/logout"><button class="nav-logout" type="submit">Log out</button></form>
      </div>
    {:else}
      <a href="/login" aria-current={page.url.pathname==='/login'?'page':undefined} onclick={()=>open=false}>Log in</a>
    {/if}
  </nav>
</header>

<style>
  nav form { margin: 0; }
  .tools-menu { position: relative; }
  .tools-menu summary { cursor: pointer; font-size: .84rem; letter-spacing: .06em; list-style: none; display: flex; align-items: center; gap: .4rem; }
  .tools-menu summary::-webkit-details-marker { display: none; }
  .tools-menu summary::after { content: ''; width: .35rem; height: .35rem; border-right: 1px solid currentColor; border-bottom: 1px solid currentColor; transform: rotate(45deg); margin-top: -.2rem; }
  .tools-menu[open] summary::after { transform: rotate(225deg); margin-top: .2rem; }
  .tools-menu summary.active { color: var(--accent); }
  .tools-links { position: absolute; top: calc(100% + .75rem); right: 0; min-width: 10rem; display: grid; background: var(--paper); border: 1px solid var(--rule); padding: .4rem; z-index: 30; box-shadow: 0 .4rem 1rem rgba(0,0,0,.06); }
  .tools-links a { display: block; padding: .6rem .8rem; }
  .tools-links a:hover { background: var(--paper-dark); }
  .account { display: flex; flex-direction: column; align-items: flex-end; gap: .15rem; padding-left: 1.25rem; border-left: 1px solid var(--rule); }
  .account-name { display: block; max-width: 10rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--muted); font-size: .72rem; line-height: 1.4; }
  @media (max-width: 850px) {
    .tools-links { right: auto; left: 0; }
    .account { align-items: flex-start; padding-left: 0; padding-top: .75rem; border-left: 0; border-top: 1px solid var(--rule); }
    .account-name { max-width: min(18rem, 75vw); }
  }
  .nav-logout { border: 0; background: transparent; color: inherit; padding: 0; font-size: .84rem; letter-spacing: .06em; }
  .nav-logout:hover { color: var(--accent); }
</style>
