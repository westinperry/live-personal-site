<script lang="ts">
  import LoginForm from '$lib/components/LoginForm.svelte';
  let { form, data } = $props();
</script>
<svelte:head><title>Log in — Westin Perry</title><meta name="robots" content="noindex,nofollow" /></svelte:head>
<section class="login"><p class="eyebrow">Log in</p><h1>Welcome back.</h1><LoginForm next={data.next} serverError={form?.loginError ?? ''}/></section>
