# Editor and saved settings

Use these when your visitors arrange the scene or choose a model themselves.

## Save and load settings

A `CompanionConfig` holds the path, stations, behavior and character name as plain data. `stringifyCompanionConfig` and `parseCompanionConfig` both check it and throw if a value is invalid.

```svelte
<script lang="ts">
  import { WindingTrail, companionLayout, parseCompanionConfig } from '@westinperry/companion';
  import { robot } from './robot';

  let { saved }: { saved: string } = $props();
  const layout = $derived(companionLayout(parseCompanionConfig(saved)));
</script>

<main style="position: relative; height: 500px">
  <WindingTrail actor={robot} {...layout} />
</main>
```

For a custom model, the settings hold its file name, clip names, scale, floor and yaw. They do not hold the file.

## Open a visitor's model

Read [Security](security.md) first.

```ts
import { createGlbCharacter, inspectGlb } from '@westinperry/companion';

export async function openModel(file: File, idle: string, walk: string) {
  const { scale, floor } = await inspectGlb(file);
  const url = URL.createObjectURL(file);
  const settings = { file: file.name, clips: { idle, walk }, scale, floor, yaw: 0 };
  return { url, character: createGlbCharacter(url, settings, '/placeholder.svg') };
}
```

`idle` and `walk` are animation names from the file. `inspectGlb` lists them, and throws an error that says what is wrong if it does not accept the file. Call `URL.revokeObjectURL(url)` after you remove the component that shows the character.

## Add the editor controls

`FileControls` exports and imports the settings as JSON. `ModelControls` opens a model and assigns its animations.

```svelte
<script lang="ts">
  import type { Character, CompanionConfig } from '@westinperry/companion';
  import { FileControls, ModelControls } from '@westinperry/companion/editor';

  import { robot } from './robot';

  let config = $state.raw<CompanionConfig>({
    version: 1,
    mode: 'pane',
    character: 'Robot',
    speed: 1,
    path: [{ x: 0, y: 0.5 }, { x: 1, y: 0.5 }],
    smoothing: 0,
    stations: [{ id: 'desk', label: 'Desk', kind: 'desk', at: 0.5, x: 0.5, y: 0.5 }],
    behavior: { idle: 'look', scroll: 'follow', spawn: 'double-click', autoInteract: false }
  });
  let customActor = $state.raw<Character>();
</script>

<FileControls bind:config bind:customActor characters={{ Robot: robot }} />
<ModelControls bind:config bind:customActor art="/placeholder.svg" />
```

Show `customActor` when it is set, and the character named in `config.character` otherwise. Keep `ModelControls` on the page while its model is in use. It releases the file when it is removed.

There are three more components:

- `Stations` edits the list of stations.
- `PathEditor` edits the points of a path.
- `PathHandles` draws the points on the scene so the visitor can drag them. Put it in the same container as `WindingTrail`.

Set the colors and fonts with `--paper`, `--ink`, `--border`, `--muted`, `--violet`, `--sans` and `--mono`.
