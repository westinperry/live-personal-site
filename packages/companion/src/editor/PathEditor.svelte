<script lang="ts">
  import type { CompanionConfig } from '../config.js';

  type Point = CompanionConfig['path'][number];

  let { path, selected, smoothing, drawing, onSelect, onMove, onAdd, onRemove, onRestore, onStart, onFinish, onSmooth }: {
    path: Point[];
    selected: number;
    smoothing: number;
    drawing: boolean;
    onSelect: (index: number) => void;
    onMove: (index: number, point: Point) => void;
    onAdd: () => void;
    onRemove: () => void;
    onRestore: () => void;
    onStart: () => void;
    onFinish: () => void;
    onSmooth: (smoothing: number) => void;
  } = $props();

  const point = $derived(path[selected]);

  function setCoordinate(axis: keyof Point, input: HTMLInputElement) {
    if (!Number.isFinite(input.valueAsNumber)) {
      input.value = String(Math.round(point[axis] * 100));
      return;
    }
    const percent = Math.max(0, Math.min(100, input.valueAsNumber));
    input.value = String(percent);
    onMove(selected, { ...point, [axis]: percent / 100 });
  }
</script>

<div class="actions">
  {#if drawing}
    <button type="button" class="accent" onclick={onFinish}>Finish drawing</button>
  {:else}
    <button type="button" class="accent" onclick={onStart}>Draw new trail</button>
  {/if}
  <button type="button" onclick={onRestore}>Restore trail</button>
</div>
<div class="field smoothing">
  <label for="trail-smoothing">Smoothing</label>
  <span aria-hidden="true">{Math.round(smoothing * 100)}%</span>
  <input id="trail-smoothing" type="range" min="0" max="1" step=".01" value={smoothing}
    aria-valuetext={Math.round(smoothing * 100) + '%'} oninput={event => onSmooth(event.currentTarget.valueAsNumber)} />
</div>
{#if !drawing}
  <div class="field">
    <label for="waypoint">Waypoint</label>
    <select id="waypoint" value={selected} onchange={event => onSelect(Number(event.currentTarget.value))}>
      {#each path as _, index}
        <option value={index}>{index + 1} of {path.length}</option>
      {/each}
    </select>
  </div>
  <div class="coordinates">
    <div class="field">
      <label for="waypoint-x">Horizontal (%)</label>
      <input id="waypoint-x" type="number" min="0" max="100" step="1" value={Math.round(point.x * 100)}
        onchange={event => setCoordinate('x', event.currentTarget)} />
    </div>
    <div class="field">
      <label for="waypoint-y">Vertical (%)</label>
      <input id="waypoint-y" type="number" min="0" max="100" step="1" value={Math.round(point.y * 100)}
        onchange={event => setCoordinate('y', event.currentTarget)} />
    </div>
  </div>
  <div class="actions">
    <button type="button" onclick={onAdd}>Add waypoint</button>
    <button type="button" onclick={onRemove} disabled={path.length <= 2}>Remove waypoint</button>
  </div>
{/if}

<style>
  label { display:block; font-size:.85rem; font-weight:600; }
  button, select, input[type=number] {
    color:var(--ink, #21252d); background:var(--paper, #fff); border:1px solid var(--border, #c9ced8); border-radius:7px;
    font:500 .84rem var(--sans, system-ui, sans-serif); padding:9px; min-width:0;
  }
  select, input[type=number] { display:block; width:100%; margin-top:6px; }
  button, select, input[type=range] { cursor:pointer; }
  button:disabled { opacity:.55; cursor:default; }
  button:hover:enabled, select:hover { border-color:var(--violet, #5945a5); }
  button:focus-visible, select:focus-visible, input:focus-visible { outline:2px solid var(--violet, #5945a5); outline-offset:2px; }
  .accent { background:var(--violet, #5945a5); color:var(--paper, #fff); border-color:transparent; }
  .actions, .coordinates { display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:8px; }
  .smoothing { display:grid; grid-template-columns:1fr auto; align-items:center; gap:8px; }
  .smoothing span { color:var(--violet, #5945a5); font:600 .85rem var(--mono, ui-monospace, monospace); }
  .smoothing input { grid-column:1/-1; width:100%; margin:0; accent-color:var(--violet, #5945a5); }
</style>
