<script lang="ts">
  import { Companion, createAnchors, type Character, type Stop } from '@westinperry/companion';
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
<div style="width:min(100%,360px);height:170px" use:anchors.register={stop}></div>
<Companion {anchors} {actor} />
