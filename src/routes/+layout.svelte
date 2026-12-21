<script lang="ts">
  import '../styles.css';
  import Header from '$lib/components/Header.svelte';
  let { data, children } = $props();
</script>

<a class="skip" href="#content">Skip to content</a>
<div class="shell">
  <Header signedIn={data.signedIn} isAdmin={data.isAdmin} accountLabel={data.accountLabel} />
  <main id="content">{@render children()}</main>
</div>
