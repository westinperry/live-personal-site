<script lang="ts">
  import FootballScreen from '$lib/football/FootballScreen.svelte';
  import markup from '$lib/football/screens/replay.html?raw';
  import { mount } from '$lib/football/screens/replay.js';
</script>
<svelte:head><title>Game Replay — Football — Westin Perry</title></svelte:head>
<FootballScreen {markup} {mount}/>
