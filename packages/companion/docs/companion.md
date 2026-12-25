# Companion

`Companion` keeps a character in a space you reserve, called a landing. It walks in when the page opens and offers a menu of things to say or do.

The snippets on this page import a `robot` character from `./robot`. [Set up a character](characters.md) shows how to write one.

## Add a landing

```svelte
<script lang="ts">
  import { Companion, createAnchors, type Stop } from '@westinperry/companion';
  import { robot } from './robot';

  const anchors = createAnchors();
  const desk: Stop = {
    id: 'desk',
    actions: [
      { id: 'hello', label: 'Wave', text: 'Hello!', steps: [{ clip: 'hello', duration: 1.8 }] },
      { id: 'hours', label: 'Opening hours', text: 'Open from 9 to 5.' }
    ]
  };
</script>

<div style="width: 360px; height: 160px" {@attach anchors.register(desk)}></div>
<Companion {anchors} actor={robot} />
```

Keep the landing empty, about 360 by 160 pixels, and away from links. Put `Companion` outside any element with a CSS transform.

With one landing, the character stands there while the landing fits on the screen. It waits in a corner of the window when the landing scrolls away.

The component adds a **Hide companion** button and remembers the choice in the browser.

## Use several landings

Register each landing with its own stop. The character goes to a landing that is on the screen.

Add `connected` to make it walk down the page between them. Give the landings the same size and right edge, and leave a clear column between them on the right.

## Stop fields

| Field | Value |
| --- | --- |
| `id` | A name for the landing. |
| `actions` | The menu. |
| `link` | An `href` and `label` for a link at the end of the menu. |
| `direct` | The ID of an action to run when the visitor clicks the prop. |
| `yaw` | The direction to face, in radians. Defaults to -0.4. |
| `approach` | Where to stand, measured from the prop. |
| `create` | Builds a 3D prop. |

Each action has an `id`, a `label` for the menu and a `text` to show. `steps` lists animations and their length in seconds. If the character does not have an animation, the visitor sees `fallback`, or `text` if there is none.

Run an action from your code with `perform`:

```svelte
<script lang="ts">
  import { Companion, type Anchors } from '@westinperry/companion';
  import { robot } from './robot';

  let { anchors }: { anchors: Anchors } = $props();
  let companion = $state<Companion>();
</script>

<button onclick={() => companion?.perform('hello')}>Wave</button>
<Companion bind:this={companion} {anchors} actor={robot} />
```

## Change how it enters a page

The character walks in from the nearest corner on each new page. In SvelteKit, pass the path so it knows when the page changed.

```svelte
<script lang="ts">
  import { page } from '$app/state';
  import { Companion, type Anchors } from '@westinperry/companion';
  import { robot } from './robot';

  let { anchors }: { anchors: Anchors } = $props();
</script>

<Companion {anchors} actor={robot} pageKey={page.url.pathname} entryCorner="bottom-left" />
```

## Props

| Prop | Value |
| --- | --- |
| `anchors` | The result of `createAnchors()`. Use one per `Companion`. Required. |
| `actor` | The character. Required. |
| `connected` | Walks between several landings. |
| `pageKey` | A string or number that changes with the page. Defaults to the URL path. |
| `pageEntry` | `'walk-in'` or `'appear'`. Defaults to `'walk-in'`. |
| `entryCorner` | `'nearest'`, `'bottom-left'`, `'bottom-right'`, `'top-left'` or `'top-right'`. Defaults to `'nearest'`. |
| `suspended` | Hides the companion, for example while a dialog is open. |
| `graphics` | `false` shows the picture and never loads Three.js. |
| `preference` | The browser storage key for the **Hide companion** choice. Defaults to `companion-hidden`. |

Visitors who prefer reduced motion always see the picture. The menu still works.

Set the colors and font with `--paper`, `--ink`, `--rule`, `--olive`, `--accent` and `--sans`.

An idle character is drawn about 20 times per second. Drawing stops when the browser tab is hidden and when `suspended` is set.

## Add a 3D prop

`create` returns a new Three.js object each time. The component disposes it, so do not share geometry or materials between props.

```ts
// desk.ts
import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from 'three';
import type { Stage } from '@westinperry/companion';

export function createDesk(): Stage {
  const root = new Group();
  const table = new Mesh(new BoxGeometry(1, 0.9, 0.6), new MeshStandardMaterial({ color: 'peru' }));
  table.position.y = 0.45;
  const cup = new Mesh(new BoxGeometry(0.2, 0.2, 0.2), new MeshStandardMaterial({ color: 'tomato' }));
  cup.position.y = 1;
  root.add(table, cup);
  return { root, prop: cup };
}
```

Load it with `create: async () => (await import('./desk')).createDesk()` on the stop. This keeps Three.js out of your first page load.

### Pick it up

This needs an animation in which the hand touches the prop. The example assumes one called `lift`.

Name the hand bone in the character's `sockets`. Give the times of the grip and the release in `markers`, in seconds from the start of the step. `offset` moves the grip point, in the bone's own units.

```ts
import type { Character, Choice } from '@westinperry/companion';

export const hand: Pick<Character, 'sockets' | 'markers'> = {
  sockets: { right: { node: 'Hand.R', offset: [0, 0, 0] } },
  markers: { grip: 0.6, release: 1.7 }
};

export const lift: Choice = {
  id: 'lift',
  label: 'Lift the cup',
  text: 'Still warm.',
  steps: [
    {
      clip: 'lift',
      duration: 2,
      events: [
        { marker: 'grip', attach: 'right' },
        { marker: 'release', restore: true }
      ]
    }
  ]
};
```

Spread `hand` into the character and add `lift` to the `actions` of the stop. The cup goes back to its place on release, or when the visitor interrupts the action. A step with the clip `walk` closes the gap between the character and the prop.

### Animate it

`routine` runs once per action. It can return a function that receives the current step and its time in seconds on every frame.

```ts
import { Group } from 'three';
import type { Stage } from '@westinperry/companion';

export function createFan(): Stage {
  const root = new Group();
  return {
    root,
    routine(actionId, { cleanup }) {
      if (actionId !== 'spin') return;
      cleanup(() => (root.rotation.y = 0));
      return (_step, time) => (root.rotation.y = time * 6);
    }
  };
}
```

`cleanup` functions run when the action ends or is interrupted. Check `signal.aborted` before you use the result of anything asynchronous.
