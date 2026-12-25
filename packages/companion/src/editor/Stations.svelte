<script lang="ts">
  import type { CompanionConfig, StationConfig } from '../config.js';

  let { stations, selected, mode, animations, kinds = [], onSelect, onAdd, onRemove, onChange }: {
    stations: StationConfig[];
    selected?: StationConfig;
    mode: CompanionConfig['mode'];
    kinds?: { key: string; label: string }[];
    animations: { key: string; label: string }[];
    onSelect: (id: string) => void;
    onAdd: () => void;
    onRemove: (id: string) => void;
    onChange: (id: string, patch: Partial<StationConfig>) => void;
  } = $props();


  function update(patch: Partial<StationConfig>) {
    if (selected) onChange(selected.id, patch);
  }

  function updateDuration(input: HTMLInputElement) {
    const value = input.valueAsNumber;
    if (!Number.isFinite(value) || value <= 0) {
      input.value = String(selected?.duration ?? 3.6);
      return;
    }
    update({ duration: value });
  }

  function updatePosition(axis: 'at' | 'x' | 'y', input: HTMLInputElement) {
    if (!selected) return;
    if (!Number.isFinite(input.valueAsNumber)) {
      input.value = String(Math.round(selected[axis] * 100));
      return;
    }
    const percent = Math.max(0, Math.min(100, input.valueAsNumber));
    input.value = String(percent);
    update({ [axis]: percent / 100 });
  }
</script>

<div class="station-list">
  {#if selected}
    <div class="field">
      <label for="station-select">Station</label>
      <select id="station-select" value={selected.id} onchange={event => onSelect(event.currentTarget.value)}>
        {#each stations as stop, index (stop.id)}
          <option value={stop.id}>{stop.label.trim() || 'Station ' + (index + 1)}</option>
        {/each}
      </select>
    </div>
  {/if}
  <button type="button" class="accent" onclick={onAdd}>Add station</button>
</div>
{#if selected}
  <div class="fields">
    <div class="field">
      <label for="station-label">Station label</label>
      <input id="station-label" type="text" value={selected.label}
        oninput={event => update({ label: event.currentTarget.value })} />
    </div>
    <div class="field">
      <label for="station-type">Prop type</label>
      <select id="station-type" value={selected.kind} onchange={event => update({ kind: event.currentTarget.value })}>
        {#if !kinds.some(kind => kind.key === selected?.kind)}
          <option value={selected.kind}>{selected.kind}</option>
        {/if}
        {#each kinds as kind (kind.key)}
          <option value={kind.key}>{kind.label}</option>
        {/each}
      </select>
    </div>
    <div class="field">
      <label for="station-animation">Interaction clip</label>
      <select id="station-animation" value={selected.steps?.length ? '__sequence' : selected.clip ?? ''}
        onchange={event => update({ clip: event.currentTarget.value || undefined, steps: undefined })}>
        {#if selected.steps?.length}<option value="__sequence" disabled>Saved sequence</option>{/if}
        <option value="">Prop gesture</option>
        {#if selected.clip && !animations.some(option => option.key === selected?.clip)}
          <option value={selected.clip}>{selected.clip} (unavailable)</option>
        {/if}
        {#each animations as option (option.key)}
          <option value={option.key}>{option.label}</option>
        {/each}
      </select>
    </div>
    <div class="field">
      <label for="station-duration">Duration (s)</label>
      <input id="station-duration" type="number" min=".1" step=".1" disabled={!!selected.steps?.length}
        value={selected.steps?.reduce((sum, step) => sum + step.duration, 0) ?? selected.duration ?? 3.6}
        onchange={event => updateDuration(event.currentTarget)} />
    </div>
    {#if mode === 'trail'}
      <div class="field">
        <label for="station-progress">Trail position (%)</label>
        <input id="station-progress" type="number" min="0" max="100" step="1" value={Math.round(selected.at * 100)}
          onchange={event => updatePosition('at', event.currentTarget)} />
      </div>
    {:else}
      <div class="field">
        <label for="station-x">Horizontal (%)</label>
        <input id="station-x" type="number" min="0" max="100" step="1" value={Math.round(selected.x * 100)}
          onchange={event => updatePosition('x', event.currentTarget)} />
      </div>
      <div class="field">
        <label for="station-y">Vertical (%)</label>
        <input id="station-y" type="number" min="0" max="100" step="1" value={Math.round(selected.y * 100)}
          onchange={event => updatePosition('y', event.currentTarget)} />
      </div>
    {/if}
  </div>
  <button type="button" class="remove" onclick={() => selected && onRemove(selected.id)}>Remove station</button>
{:else}
  <p>Add a prop the companion can interact with.</p>
{/if}

<style>
  .station-list, .fields { display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:12px 8px; }
  .station-list { align-items:end; }
  .field { min-width:0; }
  label { display:block; font-size:.85rem; font-weight:600; min-width:0; }
  button, select, input {
    color:var(--ink, #21252d); background:var(--paper, #fff); border:1px solid var(--border, #c9ced8); border-radius:7px;
    font:500 .84rem var(--sans, system-ui, sans-serif); padding:9px; min-width:0;
  }
  select, input { display:block; width:100%; margin-top:6px; }
  button, select { cursor:pointer; }
  button:hover, select:hover { border-color:var(--violet, #5945a5); }
  button:focus-visible, select:focus-visible, input:focus-visible { outline:2px solid var(--violet, #5945a5); outline-offset:2px; }
  .accent { background:var(--violet, #5945a5); color:var(--paper, #fff); border-color:transparent; }
  .remove { justify-self:start; }
  p { margin:0; font-size:.85rem; color:var(--muted, #565e6b); }
</style>
