<script lang="ts">
  import FootballScreen from '$lib/football/FootballScreen.svelte';
  import markup from '$lib/football/screens/index.html?raw';
  import { mount } from '$lib/football/screens/index.js';
</script>
<svelte:head><title>Research — Football — Westin Perry</title></svelte:head>
<FootballScreen {markup} {mount}/>
