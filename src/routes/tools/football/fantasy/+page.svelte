<script lang="ts">
  import FootballScreen from '$lib/football/FootballScreen.svelte';
  import markup from '$lib/football/screens/fantasy.html?raw';
  import { mount } from '$lib/football/screens/fantasy.js';
</script>
<svelte:head><title>Fantasy — Football — Westin Perry</title></svelte:head>
<FootballScreen {markup} {mount}/>
