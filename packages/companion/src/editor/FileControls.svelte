<script lang="ts">
  import { parseCompanionConfig, stringifyCompanionConfig, type CompanionConfig } from '../config.js';
  import type { Character } from '../core.js';

  let { config = $bindable(), customActor = $bindable(), characters }: {
    config: CompanionConfig;
    customActor: Character | undefined;
    characters: Record<string, Character>;
  } = $props();

  let picker: HTMLInputElement;
  let status = $state('');
  let error = $state(false);
  let busy = $state(false);

  function exportConfig() {
    try {
      const json = stringifyCompanionConfig(config);
      const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
      const download = document.createElement('a');
      download.href = url;
      download.download = 'companion.json';
      download.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      error = false;
      status = 'Configuration exported.';
    } catch (cause) {
      error = true;
      status = cause instanceof Error ? cause.message : 'Could not export the configuration.';
    }
  }

  async function importConfig(event: Event & { currentTarget: HTMLInputElement }) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    busy = true;
    error = false;
    status = 'Reading configuration…';

    try {
      const next = parseCompanionConfig(await file.text());
      if (next.character === 'Custom') {
        if (!next.custom) throw Error('A Custom character needs saved model settings.');
      } else if (!Object.hasOwn(characters, next.character)) {
        throw Error(`Unknown character "${next.character}".`);
      }

      const sameModel = customActor && next.character === 'Custom' &&
        next.custom?.file === config.custom?.file &&
        next.custom?.scale === config.custom?.scale &&
        next.custom?.floor === config.custom?.floor &&
        next.custom?.yaw === config.custom?.yaw &&
        Object.entries(next.custom?.clips ?? {}).length === Object.entries(config.custom?.clips ?? {}).length &&
        Object.entries(next.custom?.clips ?? {}).every(([key, name]) => config.custom?.clips[key] === name);

      if (!sameModel) customActor = undefined;
      config = next;
      status = next.character === 'Custom' && !sameModel
        ? `Configuration imported. Reattach ${next.custom?.file} in the model controls.`
        : 'Configuration imported.';
    } catch (cause) {
      error = true;
      status = cause instanceof Error ? cause.message : 'Could not import the configuration.';
    } finally {
      busy = false;
    }
  }
</script>

<div class="transfer">
  <div class="actions">
    <button type="button" onclick={exportConfig}>Export JSON</button>
    <button type="button" onclick={() => picker.click()} disabled={busy}>Import JSON</button>
    <input type="file" accept=".json,application/json" bind:this={picker} onchange={importConfig} hidden />
  </div>
  {#if status}<p role="status" class:error>{status}</p>{/if}
</div>

<style>
  .transfer { min-width:0; }
  .actions { display:flex; gap:8px; flex-wrap:wrap; }
  button { flex:1; min-width:min-content; white-space:nowrap; padding:8px 6px; border:1px solid var(--border, #c9ced8); border-radius:7px; background:var(--paper, #fff); color:var(--ink, #21252d); font:600 .82rem var(--sans, system-ui, sans-serif); cursor:pointer; }
  button:hover { border-color:var(--violet, #5945a5); }
  p { margin:7px 0 0; font-size:.78rem; overflow-wrap:anywhere; color:var(--muted, #565e6b); }
  .error { color:var(--ink, #21252d); font-weight:600; }
</style>
