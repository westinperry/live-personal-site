<script lang="ts">
  import '../styles.css';
  import { page } from '$app/state';
  import Header from '$lib/components/Header.svelte';
  let { children } = $props();
</script>

<a class="skip" href="#content">Skip to content</a>
{#if page.error || page.route.id !== '/'}
  <Header compact />
{/if}
<main id="content">{@render children()}</main>
