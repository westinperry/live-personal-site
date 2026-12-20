<script lang="ts">
  import { Companion, createAnchors, supported } from '@westinperry/companion';
  import { rogue } from '../src/lib/companion/characters/rogue';
  import { robot } from '../src/lib/companion/characters/robot';
  import { camera, fence, laptop } from '../src/lib/companion/stops';
  const anchors = createAnchors();
  const stops = [fence, camera, laptop()];
  let actor = $state.raw(rogue);
  let stop = $state.raw(fence);
</script>

<h1>Rig preview</h1>
<label>
  Actor <select bind:value={actor}>
    <option value={rogue}>Cowboy (Rogue)</option><option value={robot}>RobotExpressive</option>
  </select>
</label>
<label>
  Stop <select bind:value={stop}>
    {#each stops as s}<option value={s}>{s.id}</option>{/each}
  </select>
</label>
<p>{actor.model} · scale {actor.scale} · +Y up · +Z forward</p>
{#each stop.actions as choice}
  {#if !supported(actor, choice)}<p>
      Text only — {choice.label}. Missing {choice.steps
        ?.filter((s) => !actor.clips[s.clip])
        .map((s) => s.clip)
        .join(', ')}.
    </p>{/if}
{/each}
<div class="spot" use:anchors.register={stop}></div>
{#key actor}<Companion {actor} {anchors} />{/key}

<style>
  :global(body) {
    background: #f3efe6;
    color: #352819;
    font: 16px system-ui;
    margin: 5vw;
  }
  .spot {
    width: min(90vw, 720px);
    height: min(50vh, 360px);
    border-bottom: 1px solid #c8b596;
  }
</style>
