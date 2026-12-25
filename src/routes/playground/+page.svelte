<script lang="ts">
  import { WindingTrail, type Character, type TrailStation } from '@westinperry/companion';
  import { siteActor } from '$lib/companion/characters/site';
  import { robot } from '$lib/companion/characters/robot';
  import { rogue } from '$lib/companion/characters/rogue';
  import { beach } from '$lib/companion/characters/beach';
  import { paint } from '$lib/pixel/ground';
  import Station from '$lib/pixel/Station.svelte';
  import Meadow from './Meadow.svelte';

  const characters: Record<string, Character> = { Alchemist: siteActor, Cowboy: rogue, Robot: robot };
  type Description = Awaited<ReturnType<NonNullable<Character['gltf']>>>;
  const files = import.meta.glob<Description>('/src/lib/companion/characters/generated/beach.json', { import: 'default' });
  const gltf = Object.values(files).at(0);
  if (gltf) characters.Beachgoer = { ...beach, gltf };
  const names: Record<string,string> = {
    idle:'Idle', walk:'Walk', run:'Run', inspect:'Inspect potion', sit:'Sit down',
    seated:'Seated', stand:'Stand up', pickup:'Pick up', interact:'Interact', use:'Use item'
  };
  let choice = $state('Alchemist');
  let free = $state(false);
  let speed = $state(1);
  let phase = $state('still');
  let revision = $state(0);
  let companion = $state.raw<WindingTrail>();
  const actor = $derived(characters[choice]);
  const animations = $derived.by(() => {
    const seen = new Set<string>();
    return Object.entries(actor.clips).filter(([,name]) => {
      if (seen.has(name)) return false;
      seen.add(name);
      return true;
    });
  });
  let clip = $state('inspect');
  const stations = $derived([
    { id: 'fire', label: 'Campfire', fraction: .77, clip: actor.clips.inspect ? 'inspect' : 'greet', yaw: .75 },
    { id: 'camera', label: 'Camera', fraction: .66, clip: actor.clips.interact ? 'interact' : actor.clips.greet ? 'greet' : undefined }
  ]);
  const spots = $derived(stations.map(({fraction, ...station}, i) => ({
    ...station, x: i ? .27 : .75, y: i ? .83 : .52
  })));
  const gesture = async () => (await import('$lib/pixel/gestures')).gesture;
  function onPhaseChange(next: string) { phase = next; }
  function preview() {
    companion?.playInteraction({
      id:'preview', label:'Preview', clip, duration:clip === 'inspect' ? 5 : 3,
      yaw: clip === 'walk' || clip === 'run' ? 1.25 : .25
    });
  }
  function reset() {
    choice = 'Alchemist';
    free = false;
    speed = 1;
    clip = 'inspect';
    revision++;
  }
</script>
<svelte:head>
  <title>Companion playground · Westin Perry</title>
  <meta name="description" content="Try different characters, walking speeds, animations and movement modes in the companion playground." />
</svelte:head>

<div class="playground">
  <h1>Companion playground<span>.</span></h1>
  <div class="workspace">
    <div class="scene">
      <div class="stage">
        <Meadow />
        <div class="crossing" data-trail></div>
        <div class="crossing" data-trail></div>
        {#snippet station(stop: TrailStation, active: boolean)}
          <Station kind={stop.id} {active} />
        {/snippet}
        {#key revision}
          {#if free}
            <WindingTrail bind:this={companion} mode="pane" {actor} {speed} stations={spots}
              {station} loadGesture={gesture} {onPhaseChange} />
          {:else}
            <WindingTrail bind:this={companion} {actor} {speed} {stations}
              {station} {paint} loadGesture={gesture} {onPhaseChange} />
          {/if}
        {/key}
        <div class="status" role="status" class:failed={phase === 'failed'}>
          {phase === 'failed' ? 'Model unavailable' : phase === 'acting' ? 'Interacting' : phase === 'still' ? 'Ready' : phase}
        </div>
      </div>
      <p>Click {free ? 'anywhere in the scene' : 'the trail'} to walk. Double-click to spawn. Select a station to interact.</p>
    </div>
    <aside aria-label="Playground controls">
      <div class="toolbar">
        <h2>Controls</h2>
        <button class="reset" onclick={reset}>
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path fill="currentColor" d="M0 1h2v2h2V1h7v2h2v2h1v6h-2v2H5v-2h6V9h1V5h-2V3H5v2h2v2H0z"/></svg>
          Reset
        </button>
      </div>
      <div>
        <label for="character">Character</label>
        <select id="character" value={choice} onchange={event => {
          choice = event.currentTarget.value;
          clip = characters[choice].clips.inspect ? 'inspect' : 'greet';
        }}>
          {#each Object.keys(characters) as name}<option value={name}>{name}</option>{/each}
        </select>
      </div>
      <fieldset>
        <legend>Movement</legend>
        <div class="modes">
          <button aria-pressed={!free} onclick={() => free = false}>Trail</button>
          <button aria-pressed={free} onclick={() => free = true}>Free</button>
        </div>
      </fieldset>
      <div class="speed">
        <label for="pace">Walk speed</label>
        <output for="pace">{speed.toFixed(1)}×</output>
        <input id="pace" type="range" min=".5" max="2" step=".1" bind:value={speed} />
      </div>
      <div class="animation">
        <div>
          <label for="animation">Animation</label>
          <select id="animation" bind:value={clip}>
            {#each animations as [key,name]}
              <option value={key}>{names[key] ?? name}</option>
            {/each}
          </select>
        </div>
        <button class="play" onclick={preview} disabled={phase === 'failed'}>
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path fill="currentColor" d="M2 0h2v2h3v2h3v2h3v2h-3v2H7v2H4v2H2z"/></svg>
          Play animation
        </button>
      </div>
    </aside>
  </div>
</div>

<style>
  .playground { margin:clamp(12px,3vh,42px) var(--pad) 50px; }
  h1 { font-size:clamp(1.85rem,4vw,3.1rem); letter-spacing:-.055em; margin-bottom:28px; }
  h1 span { color:var(--violet); }
  .workspace { display:grid; grid-template-columns:minmax(0,1fr) clamp(260px,24vw,304px); gap:24px; }
  .scene { min-width:0; display:flex; flex-direction:column; }
  .stage {
    position:relative; overflow:hidden; isolation:isolate; flex:1;
    min-height:clamp(425px,54vh,565px); background:var(--panel); image-rendering:pixelated;
    --trail-inset:9%;
  }
  .stage :global(.route) { --size:clamp(126px,12vw,170px); }
  .crossing { position:absolute; top:52%; }
  .crossing + .crossing { top:84%; }
  .status {
    position:absolute; top:16px; left:16px; display:flex; gap:8px; align-items:center;
    font:600 .78rem var(--mono); text-transform:capitalize; padding:7px 10px;
    background:#0d1022e0; color:white; border:1px solid #ffffff42; border-radius:5px;
    z-index:3; pointer-events:none;
  }
  .status::before { content:''; width:7px; height:7px; background:#86eca2; }
  .status.failed::before { background:#ff977e; }
  .stage, aside { border:1px solid var(--border); border-radius:14px; }
  aside { padding:22px; background:var(--panel); display:flex; flex-direction:column; gap:20px; }
  .toolbar { display:flex; align-items:center; justify-content:space-between; gap:8px; }
  h2 { font-size:1.18rem; letter-spacing:-.03em; margin:0; }
  label, legend { font-size:.9rem; font-weight:600; }
  select,button { background:var(--paper); color:var(--ink); font:500 .93rem var(--sans); border:1px solid var(--border); padding:11px; border-radius:7px; }
  button,select { cursor:pointer; }
  select { display:block; width:100%; margin-top:8px; }
  .reset,.play { display:flex; align-items:center; justify-content:center; gap:8px; }
  .reset { padding:4px 0; border:none; background:none; color:var(--violet); font-size:.85rem; }
  fieldset { border:0; margin:0; padding:0; min-width:0; }
  legend { padding:0; }
  .modes { margin-top:8px; display:flex; gap:6px; }
  .modes button { flex:1; }
  button[aria-pressed=true] { color:var(--violet); background:color-mix(in srgb,var(--violet) 14%,transparent); border-color:var(--violet); }
  .speed { display:grid; grid-template-columns:1fr auto; align-items:center; }
  output { color:var(--violet); font:600 .92rem var(--mono); }
  input { grid-column:1/-1; width:100%; margin:10px 0 0; accent-color:var(--violet); cursor:pointer; }
  .animation { padding-top:18px; border-top:1px solid var(--border); }
  .play { background:var(--violet); color:var(--paper); width:100%; margin-top:14px; border-color:transparent; font-weight:650; }
  .play:hover { background:var(--hover); }
  select:hover,.modes button:hover { border-color:var(--violet); }
  p { margin:14px 0 0; font-size:.88rem; color:var(--muted); }
  @media(max-width:1000px) { .playground { margin-inline:5vw; } }
  @media(max-width:820px) {
    .workspace { grid-template-columns:1fr; gap:16px; }
    .playground { margin:10px 5vw 40px; }
    h1 { margin-bottom:18px; }
    .stage { min-height:clamp(295px,45vh,420px); }
    .stage :global(.route) { --size:clamp(85px,22vw,122px); }
    aside { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); padding:16px; gap:14px; }
    .toolbar,.speed,.animation { grid-column:1/-1; }
    .animation { display:grid; grid-template-columns:1fr 1fr; gap:14px; align-items:end; padding-top:10px; }
    .play { font-size:.85rem; padding:11px 3px; }
    .status { top:8px; left:8px; }
    .modes button { padding-inline:3px; }
    p { font-size:.81rem; margin-top:9px; }
  }
</style>
