<script lang="ts">
  import { Companion, createAnchors, supported, type Character, type EntryCorner, type PageEntry } from '@westinperry/companion';
  import { siteActor } from '../src/lib/companion/characters/site';
  import { beach } from '../src/lib/companion/characters/beach';
  import { rogue } from '../src/lib/companion/characters/rogue';
  import { robot } from '../src/lib/companion/characters/robot';
  import { camera, fence, laptop } from '../src/lib/companion/stops';
  type SceneDescription = Awaited<ReturnType<NonNullable<Character['gltf']>>>;
  const descriptions = import.meta.glob<SceneDescription>('../src/lib/companion/characters/generated/beach.json', {
    import: 'default'
  });
  const gltf = Object.values(descriptions).at(0);
  const beachActor = gltf && { ...beach, gltf };
  const anchors = createAnchors();
  const stops = [fence, camera, laptop()];
  let actor = $state.raw(siteActor);
  let stop = $state.raw(fence);
  let pageEntry = $state<PageEntry>('walk-in');
  let entryCorner = $state<EntryCorner>('nearest');
  let pageKey = $state(0);
</script>

<h1>Rig preview</h1>
<label>
  Actor <select bind:value={actor}>
    <option value={siteActor}>Medieval Alchemist</option>
    {#if beachActor}<option value={beachActor}>Beach character</option>{/if}
    <option value={rogue}>Cowboy (Rogue)</option><option value={robot}>RobotExpressive</option>
  </select>
</label>
<label>
  Stop <select bind:value={stop}>
    {#each stops as s}<option value={s}>{s.id}</option>{/each}
  </select>
</label>
<fieldset>
  <legend>Page entrance</legend>
  <label>
    Mode
    <select bind:value={pageEntry}>
      <option value="walk-in">Walk in</option>
      <option value="appear">Appear</option>
    </select>
  </label>
  <label>
    Corner
    <select bind:value={entryCorner} disabled={pageEntry === 'appear'}>
      <option value="nearest">Nearest to station</option>
      <option value="bottom-left">Bottom left</option>
      <option value="bottom-right">Bottom right</option>
      <option value="top-left">Top left</option>
      <option value="top-right">Top right</option>
    </select>
  </label>
  <button onclick={() => pageKey++}>Replay entrance</button>
</fieldset>
<p>{actor.model} · scale {actor.scale} · +Y up · +Z forward</p>
{#each stop.actions as choice}
  {#if !supported(actor, choice)}<p>
      Text only — {choice.label}. Missing {choice.steps
        ?.filter((s) => !actor.clips[s.clip])
        .map((s) => s.clip)
        .join(', ')}.
    </p>{/if}
{/each}
<div class="spot" {@attach anchors.register(stop)}></div>
{#key actor}<Companion {actor} {anchors} {pageKey} {pageEntry} {entryCorner} />{/key}

<style>
  :global(body) {
    background: #f3efe6;
    color: #352819;
    font: 16px system-ui;
    margin: 5vw;
  }
  fieldset {
    display: flex;
    flex-wrap: wrap;
    gap: 1rem;
    width: fit-content;
    margin: 1rem 0;
    border: 1px solid #c8b596;
  }
  .spot {
    width: min(90vw, 720px);
    height: min(50vh, 360px);
    border-bottom: 1px solid #c8b596;
  }
</style>
