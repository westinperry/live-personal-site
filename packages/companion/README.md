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
