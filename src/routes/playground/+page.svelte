<script lang="ts">
  import {
    WindingTrail, companionLayout, type Character, type CompanionConfig,
    type StationConfig, type TrailGesture, type TrailStation
  } from '@westinperry/companion';
  import { siteActor } from '$lib/companion/characters/site';
  import { robot } from '$lib/companion/characters/robot';
  import { rogue } from '$lib/companion/characters/rogue';
  import { beach } from '$lib/companion/characters/beach';
  import { paint } from '$lib/pixel/ground';
  import Station from '$lib/pixel/Station.svelte';
  import Meadow from './Meadow.svelte';
  import { FileControls, ModelControls, PathEditor, PathHandles, Stations } from '@westinperry/companion/editor';

  const characters: Record<string, Character> = { Alchemist: siteActor, Cowboy: rogue, Robot: robot };
  type Description = Awaited<ReturnType<NonNullable<Character['gltf']>>>;
  const files = import.meta.glob<Description>('/src/lib/companion/characters/generated/beach.json', {
    import: 'default'
  });
  const beachModel = Object.values(files).at(0);
  if (beachModel) characters.Beachgoer = { ...beach, gltf: beachModel };

  const sections = [
    { key: 'scene', label: 'Scene' },
    { key: 'stations', label: 'Stations' },
    { key: 'path', label: 'Path' },
    { key: 'behavior', label: 'Behavior' },
    { key: 'model', label: 'Model' }
  ] as const;
  type Section = typeof sections[number]['key'];
  type Point = CompanionConfig['path'][number];

  const clipLabels: Record<string, string> = {
    idle: 'Idle', walk: 'Walk', run: 'Run', inspect: 'Inspect potion', sit: 'Sit down',
    seated: 'Seated', stand: 'Stand up', pickup: 'Pick up', interact: 'Interact', use: 'Use item'
  };

  function initialPath(): Point[] {
    return [
      { x: .07, y: .52 }, { x: .34, y: .50 }, { x: .62, y: .53 },
      { x: .84, y: .50 }, { x: .98, y: .62 }, { x: .96, y: .74 },
      { x: .80, y: .83 }, { x: .58, y: .83 }, { x: .32, y: .81 }, { x: .04, y: .84 }
    ];
  }

  function defaults(): CompanionConfig {
    return {
      version: 1, mode: 'trail', character: 'Alchemist', speed: 1,
      path: initialPath(), smoothing: .75,
      stations: [
        { id: 'fire', label: 'Campfire', kind: 'fire', at: .36, x: .75, y: .52, clip: 'inspect', duration: 5, yaw: .75 },
        { id: 'camera', label: 'Camera', kind: 'camera', at: .83, x: .27, y: .83, duration: 3 }
      ],
      behavior: { idle: 'look', scroll: 'follow', spawn: 'double-click', autoInteract: false }
    };
  }

  let config = $state.raw<CompanionConfig>(defaults());
  let customActor = $state.raw<Character>();
  let companion = $state.raw<WindingTrail>();
  let section = $state<Section>('scene');
  let phase = $state('still');
  let revision = $state(0);
  let stationId = $state<string>();
  let waypoint = $state(0);
  let drawing = $state(false);
  let awaitingStart = $state(false);
  let firstPoint = $state.raw<Point>();
  let previewChoice = $state.raw<{ actor: Character; clip: string }>();

  const actor = $derived(config.character === 'Custom'
    ? customActor ?? siteActor
    : characters[config.character] ?? siteActor);
  const missingModel = $derived(config.character === 'Custom' && !customActor);
  const animations = $derived.by(() => {
    return Object.entries(actor.clips).map(([key, name]) => ({ key, label: clipLabels[key] ?? name }));
  });
  const clip = $derived(previewChoice?.actor === actor ? previewChoice.clip : preferredClip(actor));
  const layout = $derived(companionLayout(config));
  const selectedStation = $derived(config.stations.find(stop => stop.id === stationId) ?? config.stations[0]);
  const selectedWaypoint = $derived(Math.min(waypoint, config.path.length - 1));
  const isEditingStations = $derived(section === 'stations');
  const isEditingPath = $derived(section === 'path' && config.mode === 'trail');
  async function loadGesture(): Promise<TrailGesture> {
    const gesture = (await import('$lib/pixel/gestures')).gesture;
    return (pose, stop, facing, progress) => {
      const kind = config.stations.find(item => item.id === stop.id)?.kind;
      gesture(pose, kind ? { ...stop, id: kind } : stop, facing, progress);
    };
  }

  function preferredClip(character: Character) {
    return ['inspect', 'greet', 'interact'].find(key => character.clips[key]) ?? 'idle';
  }

  function update(patch: Partial<CompanionConfig>) {
    config = { ...config, ...patch };
  }

  function changeCharacter(character: string) {
    const next = character === 'Custom' ? customActor : characters[character];
    if (!next) return;
    previewChoice = undefined;
    update({
      character,
      stations: config.stations.map(stop => {
        if (stop.steps?.length || (stop.clip && next.clips[stop.clip])) return stop;
        if (next === siteActor && !stop.clip) return stop;
        const clip = stop.kind === 'camera' && next.clips.interact ? 'interact' : preferredClip(next);
        return { ...stop, clip };
      })
    });
  }

  function changeSection(next: Section) {
    section = next;
    if (next !== 'path') finishDrawing();
  }

  function preview() {
    companion?.playInteraction({
      id: 'preview', label: 'Preview', clip, duration: clip === 'inspect' ? 5 : 3,
      yaw: clip === 'walk' || clip === 'run' ? 1.25 : .25
    });
  }

  function reset() {
    config = defaults();
    customActor = undefined;
    previewChoice = undefined;
    stationId = undefined;
    waypoint = 0;
    section = 'scene';
    finishDrawing();
    revision++;
  }

  function updateStation(id: string, patch: Partial<StationConfig>) {
    update({ stations: config.stations.map(stop => stop.id === id ? { ...stop, ...patch } : stop) });
  }

  function moveStation(id: string, position: { at: number } | { x: number; y: number }) {
    stationId = id;
    updateStation(id, position);
  }

  function addStation() {
    let number = config.stations.length + 1;
    while (config.stations.some(stop => stop.id === `station-${number}`)) number++;
    const id = `station-${number}`;
    const positions = [.52, .18, .67, .92, .42, .25, .75, .12];
    const at = positions.find(position => config.stations.every(stop => Math.abs(position - stop.at) > .06)) ?? .52;
    const stop: StationConfig = {
      id, kind: 'mailbox', label: 'Mailbox', at, x: .5, y: .65, duration: 3
    };
    update({ stations: [...config.stations, stop] });
    stationId = id;
  }

  function removeStation(id: string) {
    const index = config.stations.findIndex(stop => stop.id === id);
    const stations = config.stations.filter(stop => stop.id !== id);
    stationId = stations[Math.min(index, stations.length - 1)]?.id;
    update({ stations });
  }

  function setPath(path: Point[], selected: number) {
    if (path.length > 512 || path.some((point, index) =>
      index > 0 && point.x === path[index - 1].x && point.y === path[index - 1].y
    )) return;
    update({ path });
    waypoint = selected;
  }

  function moveWaypoint(index: number, point: Point) {
    setPath(config.path.map((previous, i) => i === index ? point : previous), index);
  }

  function insertWaypoint(point: Point, index: number) {
    setPath([...config.path.slice(0, index), point, ...config.path.slice(index)], index);
  }

  function startDrawing() {
    drawing = true;
    awaitingStart = true;
    firstPoint = undefined;
  }

  function drawPoint(point: Point, index: number) {
    if (awaitingStart) {
      firstPoint = point;
      awaitingStart = false;
      return;
    }
    if (firstPoint) {
      if (point.x === firstPoint.x && point.y === firstPoint.y) return;
      setPath([firstPoint, point], 1);
      firstPoint = undefined;
      return;
    }
    insertWaypoint(point, drawing ? config.path.length : index);
  }

  function finishDrawing() {
    drawing = false;
    awaitingStart = false;
    firstPoint = undefined;
  }

  function addWaypoint() {
    const index = Math.min(selectedWaypoint + 1, config.path.length - 1);
    const before = config.path[index - 1];
    const after = config.path[index];
    insertWaypoint({ x: (before.x + after.x) / 2, y: (before.y + after.y) / 2 }, index);
  }

  function removeWaypoint() {
    if (config.path.length <= 2) return;
    const path = config.path.filter((_, index) => selectedWaypoint !== index);
    setPath(path, Math.min(selectedWaypoint, path.length - 1));
  }

  function restorePath() {
    finishDrawing();
    update({ path: initialPath(), smoothing: defaults().smoothing });
    waypoint = 0;
  }

  function loadConfig(next: CompanionConfig) {
    config = next;
    previewChoice = undefined;
    stationId = undefined;
    waypoint = 0;
    finishDrawing();
    revision++;
    if (next.character === 'Custom' && !customActor) section = 'model';
  }

  function updateBehavior(patch: Partial<CompanionConfig['behavior']>) {
    update({ behavior: { ...config.behavior, ...patch } });
  }
</script>

<svelte:head>
  <title>Companion playground · Westin Perry</title>
  <meta name="description" content="Try characters, draw walking trails, place stations, and preview animations." />
</svelte:head>

<div class="playground">
  <header class="heading">
    <h1>Companion playground<span>.</span></h1>
    <button type="button" class="reset" onclick={reset}>Reset</button>
  </header>

  <div class="files"><FileControls bind:config={() => config, loadConfig} bind:customActor {characters} /></div>

  {#snippet editorSections()}
    <nav aria-label="Editor sections">
      {#each sections as item (item.key)}
        <button type="button" aria-pressed={section === item.key} onclick={() => changeSection(item.key)}>
          {item.label}
        </button>
      {/each}
    </nav>
  {/snippet}
  <div class="mobile-sections">{@render editorSections()}</div>

  <div class="workspace">
    <section class="scene" aria-label="Companion scene">
      <div class="stage">
        <Meadow />
        {#snippet station(stop: TrailStation, active: boolean)}
          <span class="station-art" class:selected={isEditingStations && selectedStation?.id === stop.id}>
            <Station kind={config.stations.find(item => item.id === stop.id)?.kind ?? stop.id} {active} />
          </span>
        {/snippet}
        {#key revision}
          <WindingTrail bind:this={companion} {...layout} {actor} {paint} {station} {loadGesture}
            onPhaseChange={next => phase = next} editable={isEditingStations}
            onStationMove={moveStation} onStationSelect={id => stationId = id} />
        {/key}
        {#if isEditingPath}
          <PathHandles path={config.path} selected={selectedWaypoint} {firstPoint}
            pending={awaitingStart || !!firstPoint} {drawing} onSelect={index => waypoint = index}
            onMove={moveWaypoint} onAdd={drawPoint} />
        {/if}
        <div class="status" role="status" class:failed={phase === 'failed'}>
          {phase === 'failed' ? 'Model unavailable' : phase === 'acting' ? 'Interacting' : phase === 'still' ? 'Ready' : phase}
        </div>
      </div>
      <p class="hint">
        {#if isEditingStations}
          Select or drag a station on the stage to edit its placement.
        {:else if isEditingPath && drawing}
          {awaitingStart ? 'Click the stage to place the first waypoint.' : 'Click the stage to add the next waypoint.'}
        {:else if isEditingPath}
          Drag a waypoint to move it. Click the stage to insert a waypoint in the nearest segment.
        {:else}
          Click {config.mode === 'pane' ? 'anywhere in the scene' : 'the trail'} to walk.
          {#if config.behavior.spawn === 'double-click'} Double-click to spawn.{/if}
          Select a station to interact.
        {/if}
      </p>
    </section>

    <aside aria-label="Playground controls">
      <div class="desktop-sections">{@render editorSections()}</div>

      {#if missingModel && section !== 'model'}
        <p class="notice">Choose the matching GLB in <button type="button" onclick={() => changeSection('model')}>Model</button>.</p>
      {/if}

      {#if section === 'scene'}
        <section class="panel" aria-labelledby="scene-heading">
          <h2 id="scene-heading">Scene</h2>
          <div class="field">
            <label for="character">Character</label>
            <select id="character" value={config.character} onchange={event => changeCharacter(event.currentTarget.value)}>
              {#each Object.keys(characters) as name (name)}
                <option value={name}>{name}</option>
              {/each}
              {#if config.character === 'Custom' || customActor}
                <option value="Custom" disabled={!customActor}>Custom</option>
              {/if}
            </select>
          </div>
          <fieldset>
            <legend>Movement</legend>
            <div class="modes">
              <button type="button" aria-pressed={config.mode === 'trail'} onclick={() => update({ mode: 'trail' })}>Trail</button>
              <button type="button" aria-pressed={config.mode === 'pane'} onclick={() => update({ mode: 'pane' })}>Free</button>
            </div>
          </fieldset>
          <div class="speed">
            <label for="pace">Walk speed</label>
            <output for="pace">{config.speed.toFixed(1)}×</output>
            <input id="pace" type="range" min=".5" max="2" step=".1" value={config.speed}
              oninput={event => update({ speed: event.currentTarget.valueAsNumber })} />
          </div>
          <div class="animation">
            <div class="field">
              <label for="animation">Animation</label>
              <select id="animation" value={clip}
                onchange={event => previewChoice = { actor, clip: event.currentTarget.value }}>
                {#each animations as option (option.key)}
                  <option value={option.key}>{option.label}</option>
                {/each}
              </select>
            </div>
            <button type="button" class="primary" onclick={preview} disabled={phase === 'failed'}>
              <span aria-hidden="true">▶</span> Play animation
            </button>
          </div>
        </section>
      {:else if isEditingStations}
        <section class="panel" aria-labelledby="stations-heading">
          <h2 id="stations-heading">Stations</h2>
          <Stations stations={config.stations} selected={selectedStation} mode={config.mode} {animations}
            kinds={[{ key: 'fire', label: 'Campfire' }, { key: 'camera', label: 'Camera' },
              { key: 'synth', label: 'Synth' }, { key: 'mailbox', label: 'Mailbox' }]}
            onSelect={id => stationId = id} onAdd={addStation} onRemove={removeStation} onChange={updateStation} />
        </section>
      {:else if section === 'path'}
        <section class="panel" aria-labelledby="path-heading">
          <h2 id="path-heading">Trail path</h2>
          {#if config.mode === 'trail'}
            <PathEditor path={config.path} selected={selectedWaypoint} smoothing={config.smoothing} {drawing}
              onSelect={index => waypoint = index} onMove={moveWaypoint} onAdd={addWaypoint}
              onRemove={removeWaypoint} onRestore={restorePath} onStart={startDrawing} onFinish={finishDrawing}
              onSmooth={smoothing => update({ smoothing })} />
          {:else}
            <p class="panel-note">Switch to Trail mode to edit the route.</p>
            <button type="button" class="primary" onclick={() => update({ mode: 'trail' })}>Switch to Trail</button>
          {/if}
        </section>
      {:else if section === 'behavior'}
        <section class="panel" aria-labelledby="behavior-heading">
          <h2 id="behavior-heading">Behavior</h2>
          <div class="field">
            <label for="idle">While idle</label>
            <select id="idle" value={config.behavior.idle}
              onchange={event => updateBehavior({ idle: event.currentTarget.value === 'still' ? 'still' : 'look' })}>
              <option value="look">Look around</option>
              <option value="still">Stay still</option>
            </select>
          </div>
          <div class="field">
            <label for="scroll">On page scroll</label>
            <select id="scroll" value={config.behavior.scroll}
              onchange={event => updateBehavior({ scroll: event.currentTarget.value === 'stay' ? 'stay' : 'follow' })}>
              <option value="follow">Follow the viewport</option>
              <option value="stay">Stay in place</option>
            </select>
          </div>
          <div class="field">
            <label for="spawn">Spawn shortcut</label>
            <select id="spawn" value={config.behavior.spawn}
              onchange={event => updateBehavior({ spawn: event.currentTarget.value === 'disabled' ? 'disabled' : 'double-click' })}>
              <option value="double-click">Double-click or Enter</option>
              <option value="disabled">Disabled</option>
            </select>
          </div>
          <label class="check">
            <input type="checkbox" checked={config.behavior.autoInteract}
              onchange={event => updateBehavior({ autoInteract: event.currentTarget.checked })} />
            Interact when a station comes into view
          </label>
        </section>
      {/if}

      <section class="panel" hidden={section !== 'model'} aria-label="Custom model">
        <ModelControls bind:config bind:customActor art="/companion/visitor.svg" />
      </section>
    </aside>
  </div>
</div>

<style>
  .playground { margin:clamp(12px, 3vh, 42px) var(--pad) 50px; }
  .heading { display:flex; flex-wrap:wrap; gap:8px 16px; justify-content:space-between; align-items:center; }
  h1 { font-size:clamp(1.85rem, 4vw, 3.1rem); letter-spacing:-.055em; line-height:1.12; margin:0; }
  h1 span { color:var(--violet); }
  .files { margin:16px 0 4px; width:fit-content; max-width:100%; min-height:55px; }
  .mobile-sections { display:none; }
  .workspace { display:grid; grid-template-columns:minmax(0, 1fr) clamp(306px, 29vw, 364px); gap:20px; align-items:start; }
  .scene, aside { min-width:0; }
  .stage {
    position:relative; overflow:hidden; isolation:isolate;
    height:clamp(425px, 57vh, 620px); background:var(--panel); image-rendering:pixelated;
    --trail-inset:9%;
  }
  .stage :global(.route) { --size:clamp(126px, 12vw, 170px); }
  .stage, aside { border:1px solid var(--border); border-radius:14px; }
  .status {
    position:absolute; top:16px; left:16px; z-index:5; pointer-events:none;
    display:flex; align-items:center; gap:8px; padding:7px 10px;
    background:#0d1022e0; color:#fff; border:1px solid #ffffff42; border-radius:5px;
    font:600 .78rem var(--mono); text-transform:capitalize;
  }
  .status::before { content:''; width:7px; height:7px; background:#86eca2; }
  .status.failed::before { background:#ff977e; }
  .station-art { display:block; }
  .station-art.selected { filter:drop-shadow(0 0 5px #ffcc72); }
  .stage :global(.prop:has(.station-art.selected)) { z-index:1; }
  .hint, .panel-note, .notice { margin:0; font-size:.85rem; color:var(--muted); }
  .hint { margin-top:10px; min-height:2.6em; }
  .notice { margin:12px 15px 0; }
  .notice button { color:var(--violet); padding:0; border:0; background:none; text-decoration:underline; }
  aside { background:var(--panel); padding:9px; }
  nav {
    display:grid; grid-template-columns:repeat(5, minmax(0, 1fr)); gap:3px; padding:4px;
    background:var(--paper); border:1px solid var(--border); border-radius:10px;
  }
  nav button { background:transparent; border:1px solid transparent; color:var(--muted); padding:8px 1px; font-size:.78rem; }
  nav button[aria-pressed=true] { background:var(--panel); border-color:var(--border); color:var(--ink); box-shadow:0 1px 3px #0002; }
  .panel { display:grid; gap:15px; padding:17px 12px 12px; }
  .panel[hidden] { display:none; }
  h2 { margin:0; font-size:1.16rem; line-height:1.2; letter-spacing:-.03em; }
  .panel label, .panel legend { font-size:.85rem; font-weight:600; }
  fieldset { border:0; margin:0; padding:0; min-width:0; }
  legend { padding:0; }
  select, button {
    background:var(--paper); color:var(--ink); font:500 .87rem var(--sans);
    border:1px solid var(--border); padding:9px 10px; border-radius:7px; min-width:0;
  }
  select { display:block; width:100%; margin-top:6px; }
  button, select { cursor:pointer; }
  button:hover, select:hover { border-color:var(--violet); }
  button:focus-visible, select:focus-visible, input:focus-visible { outline:2px solid var(--violet); outline-offset:2px; }
  button:disabled { opacity:.55; cursor:default; }
  .reset { color:var(--violet); }
  .modes { display:flex; gap:7px; margin-top:6px; }
  .modes button { flex:1; }
  .modes button[aria-pressed=true] {
    color:var(--violet); border-color:var(--violet); background:color-mix(in srgb, var(--violet) 12%, var(--paper));
  }
  .speed { display:grid; grid-template-columns:1fr auto; align-items:center; gap:6px; }
  output { color:var(--violet); font:600 .88rem var(--mono); }
  .speed input { grid-column:1/-1; width:100%; margin:0; accent-color:var(--violet); cursor:pointer; }
  .animation { display:grid; gap:12px; border-top:1px solid var(--border); padding-top:14px; }
  .primary { background:var(--violet); color:var(--paper); border-color:transparent; font-weight:650; }
  .primary:hover { background:var(--hover); }
  .primary span { margin-right:4px; font-size:.75em; }
  .check { display:flex; gap:8px; align-items:start; }
  .check input { margin-top:3px; accent-color:var(--violet); }
  @media (max-width:1000px) { .playground { margin-inline:5vw; } }
  @media (max-width:820px) {
    .workspace { grid-template-columns:minmax(0, 1fr); gap:14px; }
    .mobile-sections { display:block; margin-bottom:12px; }
    .desktop-sections { display:none; }
    .playground { margin-top:10px; margin-bottom:40px; }
    .stage { height:clamp(295px, 43vh, 420px); }
    .stage :global(.route) { --size:clamp(85px, 22vw, 122px); }
    .status { top:8px; left:8px; }
    .hint { font-size:.81rem; }
  }
</style>
