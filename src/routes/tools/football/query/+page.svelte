<script lang="ts">
  import FootballScreen from '$lib/football/FootballScreen.svelte';
  import markup from '$lib/football/screens/query.html?raw';
  import { mount } from '$lib/football/screens/query.js';
</script>
<svelte:head><title>Query Lab — Football — Westin Perry</title></svelte:head>
<FootballScreen {markup} {mount}/>
