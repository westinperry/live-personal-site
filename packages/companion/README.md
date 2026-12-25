# @westinperry/companion

An optional Svelte 5 host for small scripted Three.js scenes. The public entry point imports no renderer on the server. One host can follow several inline landing areas. Removing it releases the actor and canvas.

## Try the example

Install the local tarball in a Svelte 5 project using Vite and the Svelte plugin. The package is unpublished.

```sh
npm install ./westinperry-companion-0.1.0.tgz svelte@^5.56.0 @threlte/core@^8.7.0 three@0.187.0
npm install -D @types/three@0.187.0
npm ls three
```

Copy [example/App.svelte](example/App.svelte) into your app. Save [RobotExpressive.glb](https://raw.githubusercontent.com/mrdoob/three.js/b924f0cad4058dc4dde71445c796980c3cd5b5ed/examples/models/gltf/RobotExpressive/RobotExpressive.glb) in the project's public directory. This optional [CC0 model](https://github.com/mrdoob/three.js/tree/b924f0cad4058dc4dde71445c796980c3cd5b5ed/examples/models/gltf/RobotExpressive) is by Tomás Laulhé (Quaternius) with modifications by Don McCurdy. No models or motion files ship in the package.

## Page entrances

The default `pageEntry="walk-in"` brings the actor in from the viewport corner nearest the center of the first selected station on the first enabled page and on each page change. Set `pageEntry="appear"` for immediate placement. `entryCorner` defaults to `nearest` and also accepts `bottom-left`, `bottom-right`, `top-left` and `top-right`.

```svelte
<Companion
  {anchors}
  {actor}
  pageKey={page.url.pathname}
  pageEntry="walk-in"
  entryCorner="nearest"
/>
```

The SvelteKit example uses a reactive pathname. In another router, pass a string or number that changes with the page. If omitted, the host reads the browser pathname as landings register. Keep the key stable during in-page scrolling and temporary suspension. During the entrance, scrolling or resizing redirects the actor from his current screen position to the updated destination. Reduced motion and still graphics skip it.

## Winding trails

Use `WindingTrail` for a continuous path that winds through sections in document order. It renders its own walker and works independently of the anchor-based `Companion` host. Try **Show winding trail** in the example.

```svelte
<script lang="ts">
  import { WindingTrail, type Character, type TrailStation } from '@westinperry/companion';
  let { actor }: { actor: Character } = $props();
  const stations: (TrailStation | null)[] = [
    { id: 'desk', label: 'Wave', fraction: .64, clip: 'hello', duration: 1.8 },
    null,
    { id: 'pier', label: 'Look out', fraction: .4, yaw: .8 }
  ];
</script>

<main style="position:relative; padding-bottom:80px">
  <section style="min-height:300px">Introduction</section>
  <div data-trail></div>
  <section style="min-height:300px">Work</section>
  <div data-trail></div>
  <section style="min-height:300px">Contact</section>
  <div data-trail></div>
  <WindingTrail {actor} {stations} />
</main>
```

Place the component inside a positioned container. It reads the top of each `data-trail` marker within that container at mount and remeasures the crossings on resize. Leave space above each crossing for the walker and along the sides for the bends. The first row goes left to right. The direction reverses on each subsequent row. Set `--trail-inset` on the container to adjust the side margins (default 5%).

Give each station a unique ID. Choose a placement method for each stop.

- Set `at` to a fraction of the full walking distance. For example, `{ id: 'bench', label: 'Rest', at: .35 }` puts a bench 35% along the trail. This includes bends and vertical stretches. You can put multiple stations on the same section. These entries do not consume a crossing.
- Entries without `at` fill successive crossings in order. Use `null` to skip a crossing. The optional `fraction` runs from 0 to 1 across that row in travel order and defaults to .5. This keeps a prop tied to the same section across screen sizes.

Each stop uses the requested logical `clip` in the actor manifest if available, otherwise idle. The interaction runs once for `duration` seconds (default 3.6), after which the character looks around again.

Click the path to walk or double-click to spawn. Clicking a station approaches from the current side and plays its interaction. Double-clicking places the walker beside it first. Arrow keys move the destination, Home and End select the endpoints, and Enter spawns. Scrolling redirects a clipped walker into view without jumping or triggering station actions. Use `paused` during dialogs, `still` for the illustration alone or `showAgent={false}` to hide the actor. The system reduced-motion preference applies by default and can be overridden with `reducedMotion`.

The default visuals are a dotted line and labeled buttons. Customize them with the following optional props.

- `station` is a Svelte snippet receiving the station definition and an active boolean. The host supplies the accessible button. The `finish` snippet draws an end marker.
- `paint(canvas, path, width, height)` draws a custom trail using `path.points` in CSS pixels. The canvas extends 32 pixels beyond each side of the route. Include that padding when setting the bitmap size and mapping points.
- `loadGesture` lazily returns a `TrailGesture` function. It receives the pose, station, horizontal facing sign and normalized interaction progress after the mixer update. Joint rotations are restored after drawing. Keep Three.js in the lazy module.
- `createWindingPath(width, rowHeights, stations, verticalSpeedMultiplier)` exposes the same path geometry, nearest point, station approaches and viewport resting positions to custom renderers without loading WebGL.

For custom geometry, pass `path` with at least two distinct `{ x, y }` waypoints in overlay coordinates from 0 to 1. This overrides the crossing markers. Use `at` for all custom-path stations. Set `smoothing` from 0 (straight segments) to 1 (full cubic smoothing through every waypoint). `createCustomPath(width, height, waypoints, stations, smoothing, verticalSpeedMultiplier)` exposes the same geometry to custom renderers.

## Free movement on a 2D pane

Set `mode="pane"` to use the entire positioned parent without a painted trail or crossing markers. The default mode is `trail`. The same character, gestures, station buttons, double-click spawn, scroll behavior and reduced-motion settings work in both modes.

```svelte
<main style="position:relative; min-height:100dvh">
  <WindingTrail {actor} mode="pane" stations={[
    { id: 'desk', label: 'Wave', x: .25, y: .4, clip: 'hello' },
    { id: 'pier', label: 'Look out', x: .8, y: .75 }
  ]} />
</main>
```

A `PaneStation` uses `x` and `y` from 0 to 1 relative to the parent’s top-left corner. Placements near the edge move inward to leave room for the character. A click walks directly to the chosen point. Focus the Move companion button with Tab to use arrow keys and Enter. The pane listens for clicks on the parent, skips ordinary controls and links, and ignores custom widgets marked with `data-companion-ignore`. The character moves in document coordinates and can cross content. There is no obstacle avoidance.

For custom renderers, `createWalkingPane(width, height, stations, characterSize, verticalSpeedMultiplier)` returns positions in CSS pixels and exposes `point`, `step`, `approach` and `rest`.

## Live controls

On `WindingTrail`, the optional `speed` multiplier changes travel and stride rate together without reloading the model. It defaults to 1. Use `onPhaseChange` to observe `still`, `spawning`, `walking`, `acting`, `idle` or `failed`.

With a component reference from `bind:this={companion}`, call `companion.playInteraction({ id: 'preview', label: 'Wave', clip: 'hello', duration: 2 })` to interrupt travel and play an action at the character’s current position. It accepts the same steps, gestures and callbacks as a station. It works in either movement mode.

Pass a partial `behavior` object to change the defaults. `idle: 'still'` keeps the idle clip without procedural glances. `scroll: 'stay'` holds the walker in place on scroll. `spawn: 'disabled'` turns off pointer and keyboard spawning. `autoInteract: true` walks to a visible station on entry and chooses another when the previous station leaves the viewport. Manual actions take priority.

Set `editable` to turn station buttons into drag handles. `onStationSelect(id)` receives pointer or keyboard selections. `onStationMove(id, position)` fires when a drag ends with `{ at }` on a trail or `{ x, y }` on a pane. Update the station prop to keep the new position. Route and station updates keep the actor loaded.

## Station interactions

Use a single `clip` and `duration` for a simple action. For a sequence, give the station a `steps` array. The same configuration works on the trail and the pane. For example, a robot can turn toward a visitor, wave, and update the page as the wave starts.

```ts
import type { TrailStation } from '@westinperry/companion';

const lookout: TrailStation = {
  id: 'lookout',
  label: 'Wave',
  at: .85,
  steps: [
    { clip: 'idle', duration: .6 },
    { clip: 'hello', duration: 1.8, yaw: .2, event: 'wave' }
  ],
  onEvent({ type, cue, station }) {
    if (type === 'step' && cue === 'wave') console.log('Hello there!');
    if (type === 'complete') console.log('Finished at', station.id);
    if (type === 'cancel') console.log('Interrupted at', station.id);
  }
};
```

Each step needs a positive duration in seconds. It can override the station’s `clip`, `yaw` in radians, and `gesture`. Clip names refer to the character manifest. A custom `TrailGesture` receives progress from 0 to 1 for the current step. The component’s `loadGesture` supplies the fallback when neither the step nor the station defines a gesture.

The optional `onEvent` callback receives a `StationEvent` with the original `station`, zero-based `stepIndex`, and event `type`. The sequence begins on arrival after walking or spawning. It sends `start`, then `step` as each step begins, followed by either `complete` or `cancel`. The step’s optional `event` string is available as `cue` on the step notification. Redirecting the character before arrival produces no station events. Pausing freezes the sequence. A new destination during the interaction cancels the remaining steps.

## Bind events to companion actions

For a custom path or scene, create one controller per character. The built-in `click` binding calls `walk`. The `dblclick` binding calls `place` immediately and starts a 520 ms spawn effect. The host chooses the destination type, so a destination can be a distance along a path, a station, or a 3D point.

```ts
import { createCompanionActions } from '@westinperry/companion';

let position = 0;
let destination = 0;
const actions = createCompanionActions<number>({
  walk(distance) { destination = distance; },
  place(distance) { position = destination = distance; }
});

// Forward native click and dblclick events from the interactive surface.
function select(event: MouseEvent, distance: number, reducedMotion: boolean) {
  if (event.type === 'click' && event.detail === 2) return;
  actions.emit(event.type, distance, reducedMotion);
}

// Register a new command and bind a custom event to it.
const remove = actions.register('returnHome', () => { destination = 0; });
actions.bind('reset', 'returnHome');
actions.emit('reset', position);
remove(); // Also removes bindings to this command.
```

Call `actions.perform('spawn', destination)` for direct control. Use `bind` to replace an event mapping or `unbind` to remove one. Each command starts immediately and replaces the previous visual effect. The host's `place` callback should also stop ongoing travel and clear the previous interaction.

For a timed command, pass a duration in seconds as the third argument to `register`. On each animation frame, assign `actions.advance(deltaSeconds)` to a reactive `frame`. It returns `{ name, progress }` while an effect is running and `undefined` when finished. Pause the clock while the model is loading or the scene is suspended. Pass `true` as the third argument to `emit` or `perform` to skip the visual effect for reduced motion. Use `actions.cancel()` to clear the current effect.

The optional `SpawnEffect` export wraps a DOM character. Give the parent a square box with its top-left corner at the character's feet and position the art relative to that point. The wrapper keeps the canvas mounted.

```svelte
<SpawnEffect progress={frame?.name === 'spawn' ? frame.progress : undefined}>
  <canvas style="position:absolute; width:100%; left:-50%; bottom:100%"></canvas>
</SpawnEffect>
```

## Add a stop

Create one `createAnchors()` per host. In a shared parent, pass it to `<Companion {anchors} {actor}/>` and bind each empty landing element with `use:anchors.register={stop}`. Reserve about 360 × 158 CSS pixels, away from links and inputs. Put the host outside transformed ancestors. On a page with one landing the actor enters once, walks to the landing whenever it fits on screen and waits in a nearby corner otherwise. Scrolling redirects the same walk even during model loading. With multiple independent landings, the actor keeps the current landing until it leaves the viewport. By default, a different visible landing triggers a single walk after a 120 ms settling period.

Use `<Companion {anchors} {actor} connected />` for a continuous vertical walk between nearby sections. Register equal-sized landings in document order with a common right edge. Leave a clear column along that edge between landings, roughly 70% of a landing’s height in width. This mode loads all registered props together, keeps them anchored to their landings and moves a single character between them. The walker moves with the document. After scrolling settles for 120 ms, an offscreen walker enters from the edge he crossed. As soon as the current landing starts to clip, the actor walks to another landing that fits completely in the viewport. With no available landing, the walker rests in the nearest right-hand corner until a destination is available. Reduced motion and the still fallback use the individual landings.

```ts
import type { Stop } from '@westinperry/companion';

const stop: Stop = {
  id: 'desk',
  direct: 'hello',
  yaw: -0.4,
  approach: [0.75, 0, 0],
  actions: [
    { id: 'hello', label: 'Wave', text: 'Hello!', steps: [{clip:'hello', duration:1.8}] },
    { id: 'note', label: 'Read note', text: 'Back at noon.' }
  ]
};
```

The optional `direct` points to a choice for the left-side prop hit target. Use the same command programmatically via `bind:this={host}` and `host.perform('hello')`. Choice IDs are local to a stop. Durations are seconds. Leave out steps for text. Missing capabilities use the choice's fallback or text. Pass `suspended` while a modal is open, `graphics={false}` to prevent 3D imports, and a unique `preference` storage key for each host. Reduced motion automatically uses the illustration. Theme with CSS custom properties `--paper`, `--ink`, `--rule`, `--olive`, `--accent` and `--sans`.

## Replace the actor or implement a routine

For an asset with a separate binary buffer, set `model` to its URL and provide a lazy `gltf` function that returns the glTF description. Supply one buffer with its exact byte length and embed the images in that buffer. The loader supplies the buffer URI at runtime.

For a self-contained GLB, set `model` to its URL and omit `gltf`. Use a ground-level origin, +Y up and +Z forward. Aim for about 2.2 units tall after applying `scale`. Use `floor` in scene units, `yaw` in radians and walking `speed` in scene units covered per second of the original walk clip. Entrances and station walks use one constant pace regardless of distance. They advance the clip by distance traveled, excluding page scroll. Use `walkSpeedMultiplier` to scale travel and stride together for entrances and station walks (default 1). Set `verticalSpeedMultiplier` to shorten vertical travel without changing cadence (default 1). Diagonals blend both axes. Set `walkRate` to adjust playback for the rig’s stride. Use the optional async `customize(model, joints)` callback to add accessories to mapped bones after loading. Keep Three.js imports in a dynamically imported module. Map logical clip keys to the GLB names, including `idle` and `walk`. Map joint keys and socket nodes to original glTF names. Socket offsets use the node's local axes. Include accessible fallback `art` and `alt`. Use a keyed host when changing actor. The example includes a complete manifest.

For props, set `create: async () => (await import('./desk')).createDesk()`. Return a new `Stage` each time with a Three.js `root`, an optional movable child `prop`, and optionally `routine`. The host owns and disposes those meshes, geometries, textures and materials. Avoid shared GPU resources across stages. The actor approaches the root plus the stop's offset in world axes. Override the offset by stop ID in `actor.approaches`. A step with clip key `walk` closes the final gap.

A step may include `events: [{marker:'grip', attach:'right'}, {marker:'release', restore:true}]`. Declare both times in `actor.markers`, relative to the step start, in ascending order within the step. The prop retains its world transform at grip and returns to its original parent and transform on release or cancellation. Clips continue past events.

`routine(choiceId, context)` runs once per action and may return a function receiving the current step and elapsed seconds after pose evaluation. Use the supplied actor, joints, sockets and markers to coordinate motion. Register cleanup with `context.cleanup(fn)` and check `context.signal` before applying asynchronous results. Cleanup runs on completion and interruption. The renderer stops updating once idle.

## Distribution

Runtime peers Svelte, Threlte and Three.js and the Three.js type declarations use MIT licenses. The source license for this package is pending owner selection. Keep it unpublished until licensed. From the workspace root run `npm run companion:pack-test` to build declarations, pack, install and exercise SSR and hydration in a temporary project.

## Portable configuration and custom GLB files

`parseCompanionConfig` and `stringifyCompanionConfig` validate a portable JSON config. It stores normalized pane coordinates and trail geometry, station behavior, and only a custom file name plus clip mappings; keep the actual file in your app's storage.

```ts
import { inspectGlb, createGlbCharacter, parseCompanionConfig, stringifyCompanionConfig, companionLayout } from '@westinperry/companion';
const metadata = await inspectGlb(glbFile);
const saved = stringifyCompanionConfig(config);
const configAgain = parseCompanionConfig(saved);
const props = companionLayout(configAgain); // spread into WindingTrail; pass actor separately
const url = URL.createObjectURL(glbFile);
const actor = createGlbCharacter(url, configAgain.custom!, '/companion.png');
// Revoke only after the component has finished loading or is destroyed.
```

The host should persist the GLB file separately (for example in IndexedDB) and recreate its object URL on load. Revoke that URL when the owning component is destroyed. `behavior` is portable host policy: `idle` controls looking, `scroll` chooses following or staying, `spawn` enables the double-click action, and `autoInteract` controls station activation.

## Optional editor controls

Import the Svelte editor components through `@westinperry/companion/editor`. Keep `ModelControls` mounted while its tab is hidden so it retains the model's object URL.

```svelte
<script lang="ts">
  import type { Character, CompanionConfig } from '@westinperry/companion';
  import { FileControls, ModelControls } from '@westinperry/companion/editor';

  let { initialConfig, characters }: {
    initialConfig: CompanionConfig;
    characters: Record<string, Character>;
  } = $props();

  let config = $state.raw<CompanionConfig>(initialConfig);
  let customActor = $state.raw<Character>();
</script>

<FileControls bind:config bind:customActor {characters} />
<ModelControls bind:config bind:customActor art="/companion-placeholder.svg" />
```

`ModelControls` accepts optional placeholder `art` and supplies a built-in illustration by default. `FileControls` uses `characters` to validate built-in names during import. `Stations` accepts optional `kinds` entries with `key` and `label` fields, in addition to the current stations, selection, animations, and editing callbacks. `PathEditor` provides the waypoint fields and drawing actions. Place `PathHandles` in the positioned scene and pass the same path and selection state to render and drag the waypoints.

Theme the controls with `--paper`, `--ink`, `--border`, `--muted`, `--violet`, `--sans`, and `--mono`. Set `--trail-inset` on the scene to align its path handles with the trail renderer.
