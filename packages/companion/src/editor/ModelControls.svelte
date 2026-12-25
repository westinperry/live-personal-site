<script lang="ts">
  import { onDestroy } from 'svelte';
  import { createGlbCharacter, inspectGlb } from '../glb.js';
  import type { Character } from '../core.js';
  import type { CompanionConfig } from '../config.js';

  const defaultArt = 'data:image/svg+xml,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><rect x="10" y="12" width="28" height="27" rx="7" fill="#7559bf"/><path d="M24 7v5M18 24h2m8 0h2m-11 7h10" stroke="#fff" stroke-width="2" stroke-linecap="round"/></svg>'
  );

  let { config = $bindable(), customActor = $bindable(), art = defaultArt }: {
    config: CompanionConfig;
    customActor: Character | undefined;
    art?: string;
  } = $props();

  const roles = [
    { key: 'idle', label: 'Idle', required: true },
    { key: 'walk', label: 'Walk', required: true },
    { key: 'greet', label: 'Interaction', required: false },
    { key: 'run', label: 'Run', required: false }
  ];
  let modelFile = $state<File>();
  let draftOrigin = $state.raw<CompanionConfig['custom']>();
  let availableClips = $state<string[]>([]);
  let mapping = $state<Record<string, string>>({});
  const mappedRoles = $derived([
    ...roles,
    ...Object.keys(mapping).filter(key => !roles.some(role => role.key === key))
      .map(key => ({ key, label: key, required: false }))
  ]);
  let scale = $state<number>();
  let floor = $state<number>();
  let yaw = $state<number>();
  let busy = $state(false);
  let status = $state('');
  let error = $state(false);
  let url: string | undefined;
  let request = 0;

  function releaseUrl() {
    if (url) URL.revokeObjectURL(url);
    url = undefined;
  }

  $effect(() => {
    if (customActor?.model !== url) releaseUrl();
  });

  onDestroy(() => {
    request++;
    releaseUrl();
  });

  async function selectModel(event: Event & { currentTarget: HTMLInputElement }) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    const token = ++request;
    const origin = config.custom;
    const saved = origin?.file === file.name ? origin : undefined;
    busy = true;
    error = false;
    status = 'Reading model…';
    modelFile = undefined;

    try {
      if (!/\.glb$/i.test(file.name)) throw Error('Choose a binary glTF (.glb) file.');
      const metadata = await inspectGlb(file);
      if (token !== request) return;
      if (!metadata.clips.length) throw Error('This model has no animations to map.');
      availableClips = [...new Set(metadata.clips)];
      mapping = saved ? { ...saved.clips } : Object.fromEntries(
        roles.map(({ key }) => [key, availableClips.find(name => name.toLowerCase() === key) ?? ''])
      );
      scale = saved?.scale ?? metadata.scale;
      floor = saved?.floor ?? metadata.floor;
      yaw = saved?.yaw ?? 0;
      draftOrigin = origin;
      modelFile = file;
      const missing = Object.values(mapping).filter(name => name && !availableClips.includes(name));
      error = missing.length > 0;
      status = error ? `Missing clips in ${file.name}. Review the mapping before applying.` : '';
    } catch (cause) {
      if (token !== request) return;
      error = true;
      status = cause instanceof Error ? cause.message : 'Could not read this model.';
    } finally {
      if (token === request) busy = false;
    }
  }

  function applyModel() {
    if (!modelFile) return;
    const { idle, walk } = mapping;
    if (!idle || !walk || !Object.values(mapping).every(name => !name || availableClips.includes(name))) {
      error = true;
      status = 'Choose valid clips for Idle and Walk and review any optional clips.';
      return;
    }
    if (scale === undefined || !Number.isFinite(scale) || scale <= 0 ||
        floor === undefined || !Number.isFinite(floor) || yaw === undefined || !Number.isFinite(yaw)) {
      error = true;
      status = 'Enter a positive scale and finite floor and yaw offsets.';
      return;
    }

    const clips = { ...Object.fromEntries(Object.entries(mapping).filter(([, name]) => name)), idle, walk };
    const custom = { file: modelFile.name, clips, scale, floor, yaw };
    const nextUrl = URL.createObjectURL(modelFile);
    const actor = createGlbCharacter(nextUrl, custom, art);
    releaseUrl();
    url = nextUrl;
    customActor = actor;
    config = { ...config, character: 'Custom', custom };
    draftOrigin = config.custom;
    error = false;
    status = `${modelFile.name} applied.`;
  }
</script>

<section aria-label="Custom model">
  <label for="custom-model-file">Local model (.glb)</label>
  <input id="custom-model-file" type="file" accept=".glb,model/gltf-binary" onchange={selectModel} />
  {#if config.character === 'Custom' && !customActor && config.custom}
    <p>Reattach <strong>{config.custom.file}</strong> to restore the saved model. The file stays in this browser.</p>
    <p>Saved clips: {Object.entries(config.custom.clips).map(([role, name]) => `${role} is ${name}`).join(', ')}</p>
  {:else}
    <p>Choose an animated model with its textures and data in one file. The file stays in this browser. A faulty or malicious model can slow down or crash the page, so open only models you trust.</p>
  {/if}

  {#if modelFile && draftOrigin === config.custom}
    <p class="filename">{modelFile.name}</p>
    <div class="clips">
      {#each mappedRoles as { key, label, required } (key)}
        <div class="clip-field">
          <label for={"custom-model-clip-" + key}>{label}</label>
          <select id={"custom-model-clip-" + key} value={mapping[key] ?? ''}
            onchange={event => mapping = { ...mapping, [key]: event.currentTarget.value }}>
            <option value="">{required ? 'Choose a clip' : 'None'}</option>
            {#if mapping[key] && !availableClips.includes(mapping[key])}
              <option value={mapping[key]}>{mapping[key]} (missing)</option>
            {/if}
            {#each availableClips as name (name)}
              <option value={name}>{name}</option>
            {/each}
          </select>
        </div>
      {/each}
    </div>
    <div class="geometry">
      <label>Scale<input type="number" min="0.000001" step="any" bind:value={scale} /></label>
      <label>Floor<input type="number" step="any" bind:value={floor} /></label>
      <label>Yaw (rad)<input type="number" step="any" bind:value={yaw} /></label>
    </div>
    <button type="button" onclick={applyModel} disabled={busy}>Apply model</button>
  {/if}
  {#if status}<p role="status" class:error>{status}</p>{/if}
</section>

<style>
  section { display:grid; gap:8px; min-width:0; }
  .clips, .geometry { display:grid; gap:8px; }
  .clips { grid-template-columns:repeat(2,minmax(0,1fr)); }
  .geometry { grid-template-columns:repeat(3,minmax(0,1fr)); }
  .clip-field { display:grid; gap:4px; min-width:0; }
  label { display:grid; gap:4px; font-size:.82rem; font-weight:600; }
  input, select, button { box-sizing:border-box; width:100%; min-width:0; padding:7px; border:1px solid var(--border, #c9ced8); border-radius:7px; background:var(--paper, #fff); color:var(--ink, #21252d); font:500 .82rem var(--sans, system-ui, sans-serif); }
  input::file-selector-button { margin-right:7px; font:inherit; }
  button, select, input[type=file] { cursor:pointer; }
  button { color:var(--violet, #5945a5); font-weight:650; }
  button:hover, select:hover { border-color:var(--violet, #5945a5); }
  p { margin:0; font-size:.78rem; color:var(--muted, #565e6b); overflow-wrap:anywhere; }
  .filename, .error { color:var(--ink, #21252d); font-weight:600; }
</style>
