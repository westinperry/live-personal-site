<script module lang="ts">
  // Vite holds on to the scope that calls import(). At module level that scope has no component in it.
  const loadScene = () => import('./Scene.svelte');
</script>

<script lang="ts">
  import { onMount, tick } from 'svelte';
  import type { Anchors, PathLayout, Stop } from './anchors.js';
  import { destination, resolveCorner, supported, type Character, type EntryCorner, type PageEntry, type Phase } from './core.js';
  import { restingCrop, type Resting } from './crop.js';
  import type { Entrance } from './entrance.js';
  import type SceneComponent from './Scene.svelte';

  let {
    anchors,
    actor,
    suspended = false,
    graphics = true,
    connected = false,
    pageKey,
    pageEntry = 'walk-in',
    entryCorner = 'nearest',
    preference = 'companion-hidden'
  }: {
    anchors: Anchors;
    actor: Character;
    suspended?: boolean;
    graphics?: boolean;
    connected?: boolean;
    pageKey?: string | number;
    pageEntry?: PageEntry;
    entryCorner?: EntryCorner;
    preference?: string;
  } = $props();
  let Scene = $state.raw<typeof SceneComponent>();
  let scene = $state<ReturnType<typeof SceneComponent>>();
  let reduced = $state(false);
  let hidden = $state(false);
  let paused = $state(false);
  let failed = $state(false);
  let ready = $state(false);
  let active = $state.raw<Stop>();
  let path = $state.raw<PathLayout>();
  const linked = $derived(!!path);
  let lastPage: string | number | undefined;
  let entry = $state.raw<Entrance>();
  let lastStation: HTMLElement | undefined;
  let resting = $state.raw<Resting>();
  const crop = $derived(path && !entry ? restingCrop(path, resting) : undefined);
  /** Position of the canvas relative to the landing. */
  const area = $derived.by(() => {
    if (path?.single) {
      const { left, top, width, height } = crop
        ?? { left: 0, top: 0, width: path.single.viewport, height: path.viewport };
      return { left: left - path.single.left, top: top - path.centers[0] + path.height / 2, width, height };
    }
    if (entry) return { left: -entry.left, top: -entry.top, width: entry.viewportWidth, height: entry.viewportHeight };
  });
  let walk = $state(false);
  let phase = $state<Phase>('suspended');
  let menu = $state(false);
  let dialogue = $state('');
  let trigger = $state<HTMLButtonElement>();
  let panel = $state<HTMLElement>();
  let position = $state('');
  let current = $derived(suspended || hidden ? undefined : active);
  let still = $derived(!graphics || reduced || failed);
  const connectedLayout = $derived(connected && !hidden && !still);
  const displayPhase = $derived.by(() => {
    if (still) return 'still';
    if (entry) return 'walking';
    if (linked && !ready) return 'arriving';
    return dialogue && phase === 'idle' ? 'talking' : phase;
  });
  let measure = () => {};

  $effect(() => {
    actor;
    failed = false;
  });

  function fail(error: unknown) {
    failed = true;
    console.error('[companion]', error);
  }

  onMount(() => {
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const change = () => {
      reduced = motion.matches;
    };
    const visibility = () => {
      paused = document.hidden;
      measure();
    };
    change();
    visibility();
    try {
      hidden = localStorage.getItem(preference) === '1';
    } catch {}
    motion.addEventListener('change', change);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      motion.removeEventListener('change', change);
      document.removeEventListener('visibilitychange', visibility);
    };
  });

  $effect(() => {
    const entries = [...$anchors].sort((a, b) =>
      a.node.compareDocumentPosition(b.node) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
    const page = pageKey ?? location.pathname;
    if (lastPage !== page) {
      lastStation = undefined;
      active = undefined;
      path = undefined;
      walk = false;
    }
    entry = undefined;
    const single = entries.length === 1 && !hidden && !still;
    const connect = single || (connectedLayout && entries.length > 1);
    const stops = entries.map((entry) => entry.stop);
    if (!connect) path = undefined;
    if (suspended || !entries.length) {
      path = undefined;
      active = undefined;
      return;
    }
    let frame = 0;
    let timer = 0;
    let pending: Stop | undefined;
    let lastScroll = scrollY;
    function measureEntry(column: Pick<DOMRectReadOnly, 'left' | 'top' | 'width' | 'height'>) {
      if (!entry) {
        if (lastPage === page) return;
        lastPage = page;
        if (pageEntry !== 'walk-in' || still || hidden || (!active && !connect)) return;
      }
      entry = {
        page,
        corner: entry?.corner ?? resolveCorner(entryCorner, column, innerWidth, innerHeight),
        left: column.left,
        top: column.top,
        // See the .art widths below.
        width: single ? innerWidth : connect ? column.width : column.width * 0.55 * 1.5,
        height: connect ? innerHeight : column.height,
        viewportWidth: innerWidth,
        viewportHeight: innerHeight
      };
    }
    function read(settled = false) {
      frame = 0;
      const spots = entries
        .map(({ node, stop }) => {
          const { top, bottom, left, width, height } = node.getBoundingClientRect();
          return { node, stop, top, bottom, left, width, height };
        })
        .filter((s) => s.width && s.height);
      // Scroll positions can be off by part of a device pixel.
      const tolerance = 0.5 / devicePixelRatio;
      const full = spots.filter((s) => s.top >= -tolerance && s.bottom <= innerHeight + tolerance);
      const previous = spots.find((s) => s.stop === active);
      const end = scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
      if (connect && spots.length === stops.length) {
        if (lastScroll !== scrollY) {
          lastScroll = scrollY;
          clearTimeout(timer);
          timer = window.setTimeout(() => {
            timer = 0;
            read();
          }, 120);
        }
        const station = destination(full, innerHeight, end, previous);
        const column = station ?? spots[0];
        path = {
          stops,
          single: single ? { left: column.left, width: column.width, viewport: innerWidth } : undefined,
          centers: spots.map((s) => s.top + s.height / 2),
          index: station ? spots.indexOf(station) : null,
          height: column.height,
          viewport: innerHeight,
          // With one landing the character walks in viewport coordinates.
          scroll: single ? 0 : scrollY,
          settled: !timer
        };
        walk = false;
        active = station?.stop;
        if (station) lastStation = station.node;
        measureEntry(column);
        position = style(column) +
          `;--track-top:${-column.top}px;--track-height:${innerHeight}px`;
        return;
      }
      lastScroll = scrollY;
      path = undefined;
      const next = destination(entry && full.length ? full : spots, innerHeight, end, previous);
      if (entry && (next || previous)) {
        const target = next ?? previous!;
        active = target.stop;
        pending = target.stop;
        lastStation = target.node;
        measureEntry(target);
        position = style(target);
        return;
      }
      if (next && next === previous) {
        position = style(next);
        return;
      }
      active = undefined;
      if (next?.stop !== pending) {
        clearTimeout(timer);
        pending = next?.stop;
        // Measure again once scrolling settles.
        if (pending) timer = window.setTimeout(() => read(true), 120);
      } else if (settled && next) {
        walk = !hidden && !still && lastStation !== undefined && lastStation !== next.node;
        lastStation = next.node;
        position = style(next);
        active = next.stop;
        measureEntry(next);
      }
    }
    function style(s: { top: number; left: number; width: number; height: number }) {
      return (
        'transform:translate3d(' +
        s.left +
        'px,' +
        s.top +
        'px,0);width:' +
        s.width +
        'px;height:' +
        s.height +
        'px'
      );
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(() => read());
    }
    measure = schedule;
    const resize = new ResizeObserver(schedule);
    const observer = new IntersectionObserver(schedule);
    resize.observe(document.body);
    for (const { node } of entries) {
      resize.observe(node);
      observer.observe(node);
    }
    const events = ['scroll', 'resize', 'pageshow', 'load'];
    for (const name of events)
      window.addEventListener(name, schedule, { passive: true, capture: true });
    document.fonts?.addEventListener('loadingdone', schedule);
    schedule();
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      resize.disconnect();
      observer.disconnect();
      for (const name of events) window.removeEventListener(name, schedule, true);
      document.fonts?.removeEventListener('loadingdone', schedule);
    };
  });

  $effect(() => {
    if ((current || linked) && !still && !Scene)
      loadScene().then((m) => (Scene = m.default)).catch(fail);
  });
  $effect(() => {
    const stop = current;
    const disabled = still;
    if (disabled || hidden) {
      entry = undefined;
      walk = false;
    }
    if (!linked) {
      ready = false;
      phase = stop ? (disabled ? 'idle' : 'arriving') : 'suspended';
    }
    menu = false;
    dialogue = '';
  });
  function toggle() {
    walk = false;
    hidden = !hidden;
    try {
      localStorage.setItem(preference, hidden ? '1' : '0');
    } catch {}
    measure();
  }
  function close() {
    menu = false;
    dialogue = '';
    trigger?.focus({ preventScroll: true });
  }
  async function open() {
    menu = true;
    await tick();
    panel?.querySelector('button')?.focus({ preventScroll: true });
  }
  export function perform(id: string) {
    const choice = current?.actions.find((c) => c.id === id);
    if (entry || !choice || phase !== 'idle' || paused) return;
    const available = supported(actor, choice);
    if (!still && ready && available && choice.steps && !scene?.play(choice)) return;
    dialogue = available ? choice.text : (choice.fallback ?? choice.text);
    menu = false;
    trigger?.focus({ preventScroll: true });
  }
</script>

<svelte:window
  onkeydown={(e) => {
    if (!suspended && e.key === 'Escape' && (menu || dialogue)) {
      e.preventDefault();
      close();
    }
  }}
/>
<div
  class="companion"
  class:linked
  class:single={!!path?.single}
  class:connected={connectedLayout}
  style={position}
  hidden={(!active && !linked) || suspended}
  data-stop={current?.id}
  data-entry={entry?.corner}
  data-phase={displayPhase}
>
  {#if !hidden}
    <div class="art">
      {#if Scene && !still}
        <svelte:boundary onerror={fail}>
          <div
            aria-hidden="true"
            style:visibility={ready ? 'visible' : 'hidden'}
            style:position={area && 'absolute'}
            style:left={area && area.left + 'px'}
            style:top={area && area.top + 'px'}
            style:width={area && area.width + 'px'}
            style:height={area && area.height + 'px'}
          >
            <Scene
              bind:this={scene}
              {actor}
              stop={current}
              {walk}
              {path}
              {entry}
              {crop}
              rested={(value) => (resting = value)}
              entered={() => {
                entry = undefined;
                measure();
              }}
              {paused}
              status={(value) => {
                if (value === 'walking' || value === 'arriving' || value === 'waiting') {
                  menu = false;
                  dialogue = '';
                }
                phase = value;
                ready = value !== 'suspended';
              }}
              {fail}
            />
          </div>
        </svelte:boundary>
      {/if}
      {#if current && (still || (!ready && !walk && !entry))}
        <img src={actor.art} alt={actor.alt} />
      {/if}
      {#if current?.direct}
        <button
          type="button"
          class="prop"
          aria-label={'Activate ' + current.actions.find((a) => a.id === current?.direct)?.label}
          onclick={() => perform(current!.direct!)}
        ></button>
      {/if}
    </div>
    <button
      class="trigger"
      type="button"
      bind:this={trigger}
      aria-expanded={menu}
      aria-label={menu || dialogue ? 'Close companion' : 'Companion choices'}
      onclick={() => (menu || dialogue ? close() : open())}
    >
      {menu || dialogue ? '×' : '•••'}
    </button>
    <div class="panel" bind:this={panel}>
      {#if menu && current}
        {#each current.actions as action}
          <button
            type="button"
            disabled={phase === 'acting' || phase === 'walking'}
            onclick={() => perform(action.id)}
          >
            {action.label}
          </button>
        {/each}
        {#if current.link}<a href={current.link.href} target="_blank" rel="noreferrer">
            {current.link.label}
          </a>{/if}
      {/if}
      <span aria-live="polite">{dialogue}</span>
    </div>
  {/if}
  <button type="button" class="preference" onclick={toggle}>
    {hidden ? 'Show' : 'Hide'} companion
  </button>
</div>

<style>
  .companion {
    position: fixed;
    inset: 0 auto auto 0;
    z-index: 8;
    pointer-events: none;
    font: 13px/1.3 var(--sans, system-ui);
    color: var(--ink, #29251d);
  }
  .art {
    position: absolute;
    inset: 0 45% 0 0;
  }
  .art > div,
  img {
    width: 100%;
    height: 100%;
    object-fit: contain;
  }
  /* The canvas is wider than the landing so the character can walk in from the right. */
  .art > div {
    width: 150%;
  }
  /* With `connected`, one canvas covers the column beside all the landings. */
  .linked .art {
    inset: 0;
  }
  .linked .art > div {
    position: absolute;
    top: var(--track-top);
    width: 100%;
    height: var(--track-height);
  }
  .linked .art img {
    left: 35%;
    width: 55%;
  }
  .linked:not(.single) .prop {
    left: 43%;
    width: 21%;
  }
  .linked:not(.single) .trigger {
    left: 32%;
  }
  .linked:not(.single) .panel {
    left: 0;
    right: 68%;
  }
  .linked:not(.single) .preference {
    left: 0;
    right: auto;
  }
  .linked:not([data-stop]) :is(.panel, .prop, .trigger, .preference),
  .linked:is([data-phase='walking'], [data-phase='arriving'], [data-phase='waiting']) :is(.panel, .prop, .trigger),
  .companion[data-phase='walking'] :is(.trigger, .prop) {
    visibility: hidden;
  }
  img {
    position: absolute;
    inset: 0;
  }
  button,
  a {
    pointer-events: auto;
    cursor: pointer;
    background: transparent;
    border: 0;
    padding: 0;
    font: inherit;
    color: inherit;
  }
  button:hover,
  a:hover {
    color: var(--accent, #935330);
    text-decoration: underline;
  }
  button:focus-visible,
  a:focus-visible {
    outline: 2px solid var(--accent, #935330);
    outline-offset: 1px;
  }
  button:disabled {
    cursor: default;
  }
  .prop {
    position: absolute;
    left: 5%;
    width: 41%;
    top: 38%;
    height: 56%;
  }
  .trigger {
    position: absolute;
    left: 48%;
    top: 8%;
    border: 1px solid var(--rule, #ccc);
    background: var(--paper, #fff);
    border-radius: 50% 50% 50% 4px;
    width: 37px;
    height: 33px;
    font-size: 17px;
  }
  .preference {
    position: absolute;
    bottom: 2px;
    right: 0;
    font-size: 12px;
    padding: 6px 1px;
    color: var(--olive, #484438);
  }
  .panel {
    position: absolute;
    left: 60%;
    right: 0;
    top: 4px;
    bottom: 30px;
    display: flex;
    flex-direction: column;
    justify-content: safe center;
    align-items: flex-start;
    overflow: auto;
    overflow-wrap: anywhere;
    pointer-events: auto;
    padding: 3px;
  }
  .panel:has(span:only-child:empty) {
    pointer-events: none;
  }
  .panel button,
  .panel a {
    text-align: left;
    padding: 5px 1px;
  }
  .panel a {
    font-size: 12px;
  }
</style>
