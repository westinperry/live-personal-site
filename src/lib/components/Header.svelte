<script lang="ts">
  import { page } from '$app/state';
  let { signedIn, isAdmin, accountLabel }: {
    signedIn: boolean;
    isAdmin: boolean;
    accountLabel: string | null;
  } = $props();
</script>

<header class="site-header">
  <a class="wordmark" href="/">Westin Perry</a>
  <nav aria-label="Main navigation">
    <a href="/" aria-current={page.url.pathname === '/' ? 'page' : undefined}>About</a>
    {#if signedIn}
      {#if isAdmin}
        <a href="/admin" aria-current={page.url.pathname === '/admin' ? 'page' : undefined}>Admin</a>
      {:else if accountLabel}
        <span class="account-name" title={accountLabel}>{accountLabel}</span>
      {/if}
      <form method="POST" action="/login?/logout">
        <button type="submit">Log out</button>
      </form>
    {:else}
      <a href="/login" aria-current={page.url.pathname === '/login' ? 'page' : undefined}>Log in</a>
    {/if}
  </nav>
</header>
