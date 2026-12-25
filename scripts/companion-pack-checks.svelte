<script lang="ts">
  import { Companion, WindingTrail, createAnchors, type Character, type Phase, type Stop } from '@westinperry/companion';

  let { model = '/RobotExpressive.glb' }: { model?: string } = $props();
  const scenario = new URLSearchParams(location.search).get('case');
  const base: Character = {
    model,
    scale: .48, floor: .01, yaw: 0, speed: 1.5,
    art: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>', alt: 'Robot',
    clips: { idle: 'Idle', walk: 'Walking', hello: 'Wave' }, joints: {}, sockets: {}
  };
  let actor = $state.raw(scenario === 'clip' ? { ...base, clips: { ...base.clips, hello: 'Wav' } } : base);
  const anchors = createAnchors();
  const stop: Stop = { id: 'desk', actions: [{ id: 'hello', label: 'Wave', text: 'Hi', steps: [{ clip: 'hello', duration: 1 }] }] };
  let shown = $state(true);
  let message = $state('');
  const desk = {
    id: 'desk', label: 'Greet', x: .5, y: .5, clip: 'hello', duration: .5,
    onEvent: ({ type }: { type: string }) => { message = type; }
  };
</script>

<button onclick={() => (shown = !shown)}>Toggle</button>
<button onclick={() => (actor = { ...base, model: '/RobotExpressive.glb' })}>Repair</button>
<p data-message>{message}</p>
{#if !shown}
  <p>Removed</p>
{:else if scenario === 'landing'}
  <div style="height:300px"></div>
  <div data-landing style="width:360px;height:160px;margin:auto" {@attach anchors.register(stop)}></div>
  <div style="height:3000px"></div>
  <Companion {anchors} {actor} />
{:else if scenario === 'static'}
  <section><div style="height:300px"></div><WindingTrail {actor} /></section>
{:else}
  <section style="position:relative;height:500px;max-width:800px">
    <WindingTrail {actor} mode="pane" stations={scenario === 'duplicate' ? [desk, desk] : [desk]} />
  </section>
{/if}
