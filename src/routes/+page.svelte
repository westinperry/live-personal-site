<script lang="ts">
  import Host from '$lib/companion/Host.svelte';
  import Landing from '$lib/companion/Landing.svelte';
  import { friend } from '$lib/companion/stops';
  import Footer from '$lib/components/Footer.svelte';
  import PhotoImage from '$lib/components/PhotoImage.svelte';

  let { data } = $props();
  const about = $derived(data.about);
</script>

<svelte:head>
  <title>About — Westin Perry</title>
  <meta name="description" content={about.intro} />
</svelte:head>

<section class="about-intro">
  <div class="copy">
    <p class="eyebrow">About</p>
    <h1>A little context.</h1>
    <div class="prose">
      <p>{about.intro}</p>
      {#if about.extended_text}<p>{about.extended_text}</p>{/if}
    </div>
  </div>
  <div class="portrait">
    {#if about.portrait_key}
      <PhotoImage photo={{ storage_key: about.portrait_key, alt_text: about.portrait_alt }} eager />
    {/if}
    <Landing stop={friend} />
  </div>
</section>
<Footer text={about.footer_text} contact={about.footer_contact} links={about.links} />
<Host />
