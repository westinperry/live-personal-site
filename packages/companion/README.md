# Companion

Put an animated 3D character on your Svelte page. It walks around, stops at the places you mark, and plays an animation when a visitor clicks one.

![A robot follows a dotted path across a web page, stops at the Say hello button and waves](https://raw.githubusercontent.com/westinperry/companion/main/docs/robot.gif)

- **Bring your own character.** Use a `.glb` model with an idle animation and a walk animation.
- **Mouse, touch and keyboard.** Visitors who prefer reduced motion see a still picture first.
- **Server rendering.** It works in SvelteKit. Three.js loads in the browser after the page does.

## Install

```sh
npm install @westinperry/companion @threlte/core three
```

If you use TypeScript, also run `npm install -D @types/three`.

## Quick start

1. Download [RobotExpressive.glb](https://raw.githubusercontent.com/mrdoob/three.js/b924f0cad4058dc4dde71445c796980c3cd5b5ed/examples/models/gltf/RobotExpressive/RobotExpressive.glb), a free sample character. In SvelteKit, save it as `static/robot.glb`. In a plain Vite app, save it as `public/robot.glb`.
2. Paste this into a page, such as `src/routes/+page.svelte` or `src/App.svelte`.

   ```svelte
   <script lang="ts">
     import { WindingTrail, type Character, type PaneStation } from '@westinperry/companion';

     const robot: Character = {
       model: '/robot.glb',
       // Your names on the left, the names in the file on the right.
       clips: { idle: 'Idle', walk: 'Walking', hello: 'Wave' },
       scale: 0.48,
       floor: 0.01,
       yaw: 0,
       speed: 1.5,
       // Shown while the model loads.
       art: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><text y='80' font-size='80'>🤖</text></svg>",
       alt: 'Robot',
       joints: {},
       sockets: {}
     };

     let message = $state('');

     const stations: PaneStation[] = [
       {
         id: 'desk',
         label: 'Say hello',
         x: 0.75,
         y: 0.75,
         clip: 'hello',
         duration: 1.8,
         yaw: 0.2,
         onEvent: ({ type }) => {
           if (type === 'start') message = 'Hello there!';
         }
       }
     ];
   </script>

   <main style="position: relative; height: 500px">
     <h1>My page</h1>
     <p role="status">{message}</p>
     <WindingTrail actor={robot} mode="pane" {stations} />
   </main>
   ```

3. Start your dev server and click **Say hello**. The robot walks over and waves. Click an empty spot to send it there, or double-click to make it appear there.

The parent element needs `position: relative`, because the character moves within it.

## Use your own character

1. Export your character as a single `.glb` file with its textures and animations inside. In Blender, use **File > Export > glTF 2.0** and choose **glTF Binary**. Leave compression off.
2. Find the animation names in the file. Add this to any page, open it and choose your file.

   ```svelte
   <script lang="ts">
     import { inspectGlb } from '@westinperry/companion';

     let result = $state('');

     async function inspect(event: Event & { currentTarget: HTMLInputElement }) {
       const file = event.currentTarget.files?.[0];
       if (!file) return;
       try {
         result = JSON.stringify(await inspectGlb(file), null, 2);
       } catch (error) {
         result = String(error);
       }
     }
   </script>

   <input type="file" accept=".glb" aria-label="Model" onchange={inspect} />
   <pre>{result}</pre>
   ```

   It prints the names, with a suggested `scale` and `floor`:

   ```json
   {
     "clips": ["Survey", "Walk", "Run"],
     "scale": 0.0215,
     "floor": 0.0026
   }
   ```

3. Copy those values into the character from the quick start. For this file, `clips` would be `{ idle: 'Survey', walk: 'Walk' }`. Change the station's `clip` to one of your names too.

If the character does not appear, open the browser console. Messages from this package start with `[companion]` and say what is wrong, such as a clip name that is not in the file.

[Set up a character](https://github.com/westinperry/companion/blob/main/docs/characters.md) explains every field and how to fix a character that floats, slides or faces the wrong way.

## Choose a component

| Component | The character |
| --- | --- |
| `<WindingTrail mode="pane">` | Walks anywhere in an area. |
| `<WindingTrail>` | Follows a path that winds between the sections of your page. |
| `<Companion>` | Stands in a space you reserve and offers a menu of things to say or do. |

## Documentation

- [Example](https://github.com/westinperry/companion/blob/main/example/App.svelte) with all three on one page
- [Set up a character](https://github.com/westinperry/companion/blob/main/docs/characters.md)
- [WindingTrail](https://github.com/westinperry/companion/blob/main/docs/winding-trail.md): paths, open areas, stations, messages and styling
- [Companion](https://github.com/westinperry/companion/blob/main/docs/companion.md): landings, menus, page entrances and 3D props
- [Editor and saved settings](https://github.com/westinperry/companion/blob/main/docs/editor.md)
- [Custom renderers](https://github.com/westinperry/companion/blob/main/docs/custom-renderers.md)
- [Security](https://github.com/westinperry/companion/blob/main/docs/security.md): models from other people and Content Security Policy

## Security

Use only models you made or trust. A faulty or malicious model file can slow down or crash the page, and the checks in this package do not catch every case. Read [Security](https://github.com/westinperry/companion/blob/main/docs/security.md) before you let visitors open their own files.

## Requirements

- Svelte 5.56 or later
- Three.js 0.172 or later
- Threlte 8.7 or later
- A browser with WebGL 2. Other browsers show the still picture.

## License

[MIT](https://github.com/westinperry/companion/blob/main/LICENSE). The package contains no models. The robot is by Tomás Laulhé, with changes by Don McCurdy, and is in the public domain (CC0).
