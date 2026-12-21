<script lang="ts">
  let { data } = $props();
</script>

<svelte:head>
  <title>Admin — Westin Perry</title>
  <meta name="robots" content="noindex,nofollow" />
</svelte:head>

<section class="account">
  <p class="eyebrow">Admin</p>
  <h1>{data.displayName}</h1>
</section>
