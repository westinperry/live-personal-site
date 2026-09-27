<script lang="ts">
  import FootballScreen from '$lib/football/FootballScreen.svelte';
  import markup from '$lib/football/screens/bets.html?raw';
  import { mount } from '$lib/football/screens/bets.js';
</script>
<svelte:head><title>Bets — Football — Westin Perry</title></svelte:head>
<FootballScreen {markup} {mount}/>
