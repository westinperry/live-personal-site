<script lang="ts">
  import { Companion, WindingTrail, createAnchors, type Character, type Stop } from '@westinperry/companion';
  let winding = $state(false);
  let free = $state(false);
  const paneStations = [
    { id: 'tree', label: 'Greet', x: .22, y: .4, clip: 'hello', duration: 1.8 },
    { id: 'pond', label: 'Wave', x: .75, y: .68, clip: 'hello', duration: 1.8 }
  ];
  const stations = [
    { id: 'desk', label: 'Greet', fraction: .65, clip: 'hello', duration: 1.8 },
    { id: 'bridge', label: 'Hello', at: .5, clip: 'hello', duration: 1.8 },
    null, null, null,
    { id: 'lookout', label: 'Wave', clip: 'hello', duration: 1.8 }
  ];
  const anchors = createAnchors();
  const actor: Character = {
    model: '/RobotExpressive.glb',
    scale: 0.48,
    floor: 0.01,
    yaw: 0,
    speed: 1.5,
    art:
      'data:image/svg+xml,' +
      encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect fill="orange" x="20" y="20" width="60" height="60" rx="12"/><path d="M35 45h8m14 0h8" stroke="black" stroke-width="8"/></svg>'
      ),
    alt: 'Orange robot',
    clips: { idle: 'Idle', walk: 'Walking', hello: 'Wave' },
    joints: {},
    sockets: {}
  };
  const stop: Stop = {
    id: 'desk',
    actions: [
      { id: 'hello', label: 'Wave', text: 'Hello there!', steps: [{ clip: 'hello', duration: 1.8 }] }
    ]
  };
</script>

<h1>Robot desk</h1>
<button onclick={() => winding = !winding}>{winding ? 'Show desk' : 'Show winding trail'}</button>
<button onclick={() => free = !free}>{free ? 'Close pane' : 'Show free movement'}</button>
{#if free}
  <div data-pane style="position:relative;max-width:800px;height:500px;background:#e2efdc">
    <button data-companion-ignore>Page control</button>
    <WindingTrail {actor} mode="pane" stations={paneStations} />
  </div>
{:else if winding}
  <div style="position:relative;max-width:800px;padding-bottom:60px">
    {#each Array(5) as _}
      <div style="height:200px"></div>
      <div data-trail></div>
    {/each}
    <WindingTrail {actor} {stations} />
  </div>
{:else}
  <div style="width:min(100%,360px);height:170px" use:anchors.register={stop}></div>
  <Companion {anchors} {actor} />
{/if}
