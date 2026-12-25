# WindingTrail

`WindingTrail` walks a character around the element that contains it. That element needs `position: relative`.

The snippets on this page import a `robot` character from `./robot`. [Set up a character](characters.md) shows how to write one.

## Follow a path between sections

Put an empty `data-trail` element wherever the path should cross the page. The path goes left to right at the first one and changes direction at each one after it.

```svelte
<script lang="ts">
  import { WindingTrail, type TrailStation } from '@westinperry/companion';
  import { robot } from './robot';

  const stations: (TrailStation | null)[] = [
    { id: 'intro', label: 'Wave', fraction: 0.64, clip: 'hello', duration: 1.8, yaw: 0.2 },
    null,
    { id: 'contact', label: 'Look out', fraction: 0.4, yaw: 0.8 }
  ];
</script>

<main style="position: relative; padding-bottom: 80px">
  <section style="min-height: 300px">Introduction</section>
  <div data-trail></div>
  <section style="min-height: 300px">Work</section>
  <div data-trail></div>
  <section style="min-height: 300px">Contact</section>
  <div data-trail></div>
  <WindingTrail actor={robot} {stations} />
</main>
```

Leave room above each crossing for the character and along the sides for the bends. In a narrow column, set a negative `--trail-inset` on the container to move the bends outside the text.

Place each station in one of two ways:

- `fraction` puts it on the next free crossing, from 0 to 1 in walking direction. It defaults to 0.5. Use `null` in the list to skip a crossing.
- `at` puts it at a fraction of the whole path, including bends. It does not use up a crossing.

## Follow your own path

Pass `path` with two or more points from 0 to 1. `smoothing` goes from 0 for straight lines to 1 for curves. Stations on your own path need `at`.

```svelte
<script lang="ts">
  import { WindingTrail } from '@westinperry/companion';
  import { robot } from './robot';
</script>

<main style="position: relative; height: 600px">
  <WindingTrail
    actor={robot}
    path={[{ x: 0.1, y: 0.3 }, { x: 0.8, y: 0.5 }, { x: 0.3, y: 0.9 }]}
    smoothing={1}
    stations={[{ id: 'bench', label: 'Rest', at: 0.35 }]}
  />
</main>
```

## Walk anywhere in an area

Set `mode="pane"`. Stations use `x` and `y` from 0 to 1, measured from the top left corner.

```svelte
<script lang="ts">
  import { WindingTrail } from '@westinperry/companion';
  import { robot } from './robot';
</script>

<main style="position: relative; min-height: 100dvh">
  <a href="/work" data-companion-ignore>Work</a>
  <WindingTrail
    actor={robot}
    mode="pane"
    stations={[
      { id: 'desk', label: 'Wave', x: 0.25, y: 0.4, clip: 'hello', yaw: 0.2 },
      { id: 'pier', label: 'Look out', x: 0.8, y: 0.75 }
    ]}
  />
</main>
```

Clicks on links, buttons and form fields do not move the character. Add `data-companion-ignore` to anything else that handles its own clicks. The character can walk in front of your content and does not avoid it.

## Show a message at a station

Stations have no message of their own. Use `onEvent` to change your page.

```svelte
<script lang="ts">
  import { WindingTrail, type StationEvent } from '@westinperry/companion';
  import { robot } from './robot';

  let message = $state('');

  function show({ type, cue }: StationEvent) {
    if (type === 'step' && cue === 'wave') message = 'Hello there!';
    if (type === 'complete' || type === 'cancel') message = '';
  }

  const desk = {
    id: 'desk',
    label: 'Say hello',
    x: 0.5,
    y: 0.6,
    steps: [
      { clip: 'idle', duration: 0.6 },
      { clip: 'hello', duration: 1.8, yaw: 0.2, event: 'wave' }
    ],
    onEvent: show
  };
</script>

<main style="position: relative; height: 500px">
  <p role="status">{message}</p>
  <WindingTrail actor={robot} mode="pane" stations={[desk]} />
</main>
```

| Event `type` | Sent |
| --- | --- |
| `start` | When the character arrives. |
| `step` | When each step begins. `cue` holds the `event` name of the step. |
| `complete` | After the last step. |
| `cancel` | When the visitor picks another place or scrolls away first, or the component is removed. |

If the model fails to load, clicking a station still sends these events. Your message appears without the character.

## Station fields

| Field | Value |
| --- | --- |
| `id` | A unique name. |
| `label` | The text on the button. |
| `at`, `fraction`, `x`, `y` | The position, as described above. |
| `clip` | The animation to play, using your name from the character's `clips`. Defaults to `idle`. |
| `duration` | Seconds. Defaults to 3.6. |
| `yaw` | The direction to face, in radians. 0 faces the visitor. Without it, the character turns side-on. |
| `steps` | A sequence to play instead. Each step has a `duration` and can have its own `clip`, `yaw`, `gesture` and `event`. |
| `onEvent` | Receives the events above. |
| `gesture` | A function that poses the bones. See [Pose the bones](#pose-the-bones). |

## Visitor controls

| Input | Result |
| --- | --- |
| Click | Walks there, or to the station that was clicked. |
| Double-click | Appears there. |
| Arrow keys | Move the destination. |
| Home, End | Go to either end of the path. |
| Enter | Appears at the destination. |

When the visitor scrolls, the character walks back into view.

With reduced motion turned on, the visitor sees the still picture and the model does not load. If they choose a destination, the character moves once and stops again.

## Change the behavior

`behavior` takes any of these fields:

| Field | Values |
| --- | --- |
| `idle` | `'look'` looks around. `'still'` only plays the idle animation. |
| `scroll` | `'follow'` walks into view after a scroll. `'stay'` does not. |
| `spawn` | `'double-click'` or `'disabled'`. |
| `autoInteract` | `true` walks to a station when it scrolls into view. |

The first value is the default. `autoInteract` defaults to `false`.

## Props

| Prop | Value |
| --- | --- |
| `actor` | The character. Required. |
| `mode` | `'trail'` or `'pane'`. Defaults to `'trail'`. |
| `stations` | A list of stations. |
| `path`, `smoothing` | Your own path. |
| `speed` | Walking speed multiplier. Defaults to 1. |
| `behavior` | See [Change the behavior](#change-the-behavior). |
| `paused` | Freezes the character, for example while a dialog is open. |
| `still` | Shows the picture instead of the character. |
| `showAgent` | `false` hides the character and keeps the path. |
| `reducedMotion` | Overrides the visitor's system setting. |
| `label` | Accessible name of the movement control. |
| `onPhaseChange` | Receives `still`, `spawning`, `walking`, `acting`, `idle` or `failed`. |
| `station`, `finish` | Snippets that draw a station and the end of the path. |
| `paint` | A function that draws the path. |
| `loadGesture` | Loads a gesture for stations that have none. |
| `editable` | Turns stations into drag handles. |
| `onStationSelect`, `onStationMove` | Receive the station ID, and its new position after a drag. |

## Play an animation from your code

```svelte
<script lang="ts">
  import { WindingTrail } from '@westinperry/companion';
  import { robot } from './robot';

  let trail = $state<WindingTrail>();
</script>

<button onclick={() => trail?.playInteraction({ id: 'hi', label: 'Hi', clip: 'hello', duration: 2 })}>
  Wave
</button>
<div style="position: relative; height: 400px">
  <WindingTrail bind:this={trail} actor={robot} mode="pane" />
</div>
```

The character stops walking and plays the animation where it stands.

## Change how it looks

Set these on the container:

| CSS property | Effect |
| --- | --- |
| `--trail-inset` | Space on each side of the path. Defaults to `5%`. |
| `--trail-focus` | Color of the path when it has keyboard focus. |
| `--trail-filter` | A CSS filter for a path drawn with `paint`. |

`station` replaces the default label. Your snippet goes inside the button, so do not add another one.

```svelte
<script lang="ts">
  import { WindingTrail, type TrailStation } from '@westinperry/companion';
  import { robot } from './robot';
</script>

<main style="position: relative; height: 500px; --trail-inset: -8%">
  <WindingTrail actor={robot} path={[{ x: 0, y: 0.5 }, { x: 1, y: 0.5 }]} stations={[{ id: 'post', label: 'Mail', at: 0.7 }]}>
    {#snippet station(stop: TrailStation, active: boolean)}
      <img src={active ? '/mailbox-open.png' : '/mailbox.png'} alt="" />
      {stop.label}
    {/snippet}
  </WindingTrail>
</main>
```

`paint(canvas, path, width, height)` draws your own path from `path.points`, in CSS pixels. The canvas is 32 pixels wider than the path on each side.

## Pose the bones

A gesture runs after the animation and can turn the bones listed in the character's `joints`. `progress` goes from 0 to 1. The bones go back afterward.

```ts
import type { TrailGesture } from '@westinperry/companion';

export const nod: TrailGesture = ({ joints }, _station, _facing, progress) => {
  joints.head?.rotateX(0.3 * Math.sin(progress * Math.PI * 4));
};
```

## Performance

An idle character is drawn about 20 times per second. Drawing stops when the component scrolls out of view, when the browser tab is hidden and when `paused` is set.
