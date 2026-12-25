# Custom renderers

These functions give you the paths, walking areas and controls without the components. None of them load Three.js.

## Get the geometry

| Function | Returns |
| --- | --- |
| `createWindingPath(width, rows, stations, vertical)` | A path that crosses the page at each height in `rows`. |
| `createCustomPath(width, height, points, stations, smoothing, vertical)` | A path through your own points. |
| `createWalkingPane(width, height, stations, size, vertical)` | An open area. |

`vertical` is the speed of vertical travel compared with horizontal. Positions are in CSS pixels and mark the character's feet.

```ts
import { createWindingPath } from '@westinperry/companion';

const path = createWindingPath(800, [200, 500, 800], [{ id: 'desk', label: 'Desk' }]);
const start = path.point(0);
const clicked = path.nearest(420, 310);
const desk = path.approach('desk', clicked, 120);
```

`approach` returns where to stand next to a station. `rest` returns where to stand so the character stays in view.

## Handle clicks

`createCompanionActions` connects events to commands. `click` runs `walk`. `dblclick` runs `place` and starts an effect that lasts 0.52 seconds. The destination can be any type you choose.

```ts
import { createCompanionActions } from '@westinperry/companion';

let position = 0;
let destination = 0;

const actions = createCompanionActions<number>({
  walk: (distance) => { destination = distance; },
  place: (distance) => { position = destination = distance; }
});

export function select(event: MouseEvent, distance: number, reducedMotion: boolean) {
  // The browser sends two clicks before a double-click.
  if (event.type === 'click' && event.detail === 2) return;
  actions.emit(event.type, distance, reducedMotion);
}

const removeReset = actions.register('return-home', () => { destination = 0; });
actions.bind('reset', 'return-home');
actions.emit('reset', position);
removeReset();
```

Call `actions.advance(seconds)` on every animation frame. It returns the name and progress of the current effect, or `undefined`.

## Draw the spawn effect

`SpawnEffect` shows the effect around your own character. Its parent is a square with its top left corner at the character's feet.

```svelte
<script lang="ts">
  import { SpawnEffect, type ActionFrame } from '@westinperry/companion';

  let { frame }: { frame?: ActionFrame } = $props();
</script>

<div style="position: absolute; width: 120px; aspect-ratio: 1">
  <SpawnEffect progress={frame?.name === 'spawn' ? frame.progress : undefined}>
    <canvas style="position: absolute; width: 100%; left: -50%; bottom: 100%"></canvas>
  </SpawnEffect>
</div>
```

## Load the character

`@westinperry/companion/renderer` holds the Three.js code that the components use. Import it with `import()` to keep Three.js out of your first page load.

```ts
import type { Character } from '@westinperry/companion';
import type { Scene } from 'three';

export async function addCharacter(scene: Scene, character: Character, signal: AbortSignal) {
  const { lighting, loadActor } = await import('@westinperry/companion/renderer');
  const { body, mixer, blend } = await loadActor(character, signal);
  scene.add(body, lighting());
  blend('idle');
  return mixer;
}
```
