# Set up a character

A character is a `.glb` file plus an object that describes it.

## Prepare the model

The model needs:

- one `.glb` file with its textures and animations inside
- an idle animation and a walk animation
- a walk that stays in place, because the package moves the character
- no Draco, Meshopt or KTX2 compression

In Blender, use **File > Export > glTF 2.0**, choose **glTF Binary**, keep **Animation** turned on and leave **Compression** off. A model that stands on the ground and faces forward in Blender needs no `floor` or `yaw`.

`inspectGlb(file)` returns the animation names, with a `scale` that makes the character 1.7 units tall and a `floor` that puts its lowest point on the ground. The [README](../README.md#use-your-own-character) has a page you can paste.

## Describe the model

```ts
import type { Character } from '@westinperry/companion';

export const fox: Character = {
  model: '/fox.glb',
  clips: { idle: 'Survey', walk: 'Walk' },
  scale: 0.0215,
  floor: 0.0026,
  yaw: 0,
  speed: 1.2,
  art: '/fox.png',
  alt: 'A fox',
  joints: {},
  sockets: {}
};
```

| Field | Value |
| --- | --- |
| `model` | The URL of the file. |
| `clips` | Your names for the animations, each with the name in the file. `idle` and `walk` are required. |
| `scale` | Size multiplier. |
| `floor` | Distance to raise the model, in scene units after scaling. |
| `yaw` | Rotation in radians that makes the model face the viewer. |
| `speed` | Distance the character covers in one second of the walk animation, in scene units. |
| `art`, `alt` | A picture and its description. Shown until the model loads, if it fails, and for reduced motion. |
| `joints` | Your names for bones, each with the name in the file. Use `{}` if you need none. |
| `sockets` | Points that can hold a prop. Use `{}` if you need none. |

These fields are optional:

| Field | Value |
| --- | --- |
| `walkSpeedMultiplier` | Speeds up travel and the walk animation together. Defaults to 1. |
| `walkRate` | Playback rate of the walk animation. Defaults to 1. |
| `verticalSpeedMultiplier` | Speed of vertical travel compared with horizontal. Defaults to 1. |
| `hidden` | Names of nodes to hide. |
| `customize` | Function that changes the model after it loads. |
| `gltf` | Loads the scene description when `model` is a separate buffer. |
| `markers`, `approaches` | Timing and positions for [props](companion.md#add-a-3d-prop). |

## Fix common problems

| Problem | Fix |
| --- | --- |
| Only the picture appears | Read the `[companion]` message in the browser console. |
| The feet are above or below the ground | Lower or raise `floor`. |
| It walks sideways or backward | Change `yaw`. `Math.PI` turns it around. |
| The feet slide while it walks | Change `speed` until the feet stay in place. |
| It is too small or too large | Change `scale`, then `floor` and `speed` by the same factor. |

## Let it look around

An idle character in `WindingTrail` turns its body from side to side. Name its head bone to turn the head too. `Companion` turns the head only, and needs both bones.

```ts
const joints = { head: 'Head', neck: 'Neck' };
```

## Add an accessory

`customize` receives the loaded model and the bones listed in `joints`. Import Three.js inside it to keep Three.js out of your first page load.

```ts
import type { Group, Object3D } from 'three';

export async function addHat(_model: Group, joints: Record<string, Object3D>) {
  const { ConeGeometry, Mesh, MeshStandardMaterial } = await import('three');
  const hat = new Mesh(new ConeGeometry(0.006, 0.01), new MeshStandardMaterial({ color: 'crimson' }));
  hat.position.y = 0.015;
  joints.head.add(hat);
}
```

Set `customize: addHat` on the character and add the head bone to `joints`. Sizes and positions use the bone's own units. These numbers fit the robot from the README, whose bones are scaled up 100 times. If your accessory is missing or huge, change them by a factor of 100. The package disposes the accessory with the model.

## Load the scene and the buffer separately

Set `model` to the URL of the binary buffer and `gltf` to a function that returns the scene description. The description needs one buffer with the exact length of the file, and textures inside that buffer.

```ts
const model = '/fox.bin';
const gltf = async () => (await fetch('/fox.json')).json();
```

## Use a file the visitor chose

`createGlbCharacter(url, settings, art)` builds a character from an object URL. See [Editor and saved settings](editor.md#open-a-visitors-model) and read [Security](security.md) first.
