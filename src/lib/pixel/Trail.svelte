<script lang="ts">
  import { WindingTrail, type TrailStation } from '@westinperry/companion';
  import { siteActor } from '$lib/companion/characters/site';
  import { paint } from './ground';
  import Prop from './Station.svelte';

  let { paused, showAgent, still, reducedMotion }: {
    paused: boolean; showAgent: boolean; still: boolean; reducedMotion: boolean
  } = $props();
  const stations: TrailStation[] = [
    { id: 'fire', label: 'Inspect a potion by the campfire', fraction: .64,
      ...(siteActor.clips.inspect && { clip: 'inspect', duration: 5, yaw: .8 }) },
    { id: 'synth', label: 'Play the keyboard', fraction: .46 },
    { id: 'camera', label: 'Take a photo', fraction: .39 },
    { id: 'mailbox', label: 'Post a letter at the mailbox', fraction: .36 }
  ];
</script>

<WindingTrail actor={siteActor} {stations} {paint} {paused} {showAgent} {still} {reducedMotion}
  label="Alchemist destination along the trail"
  loadGesture={async () => (await import('./gestures')).gesture}>
  {#snippet station(stop, active)}
    <Prop kind={stop.id} {active} />
  {/snippet}
  {#snippet finish()}
    <svg aria-hidden="true" viewBox="0 0 16 20" shape-rendering="crispEdges">
      <path fill="#624233" d="M11 1h2v18h-2z"/>
      <path fill="#8c56d6" d="M1 2h10v8H1V8h2V6h2V5H3V4H1z"/>
      <path fill="#c89aff" d="M1 2h10v2H1z"/>
      <path fill="#ffb948" d="M10 0h4v2h-4z"/>
    </svg>
  {/snippet}
</WindingTrail>
