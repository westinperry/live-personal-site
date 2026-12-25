<script lang="ts">
  import { untrack, type Snippet } from 'svelte';
  import { prefersReducedMotion } from 'svelte/motion';
  import { createCompanionActions, type ActionFrame } from './actions.js';
  import type { Character } from './core.js';
  import { createStationInteraction } from './station-interaction.js';
  import { createWindingPath, type TrailDestination, type TrailGesture, type TrailStation, type WindingPath } from './winding-path.js';
  import { createWalkingPane, type PanePoint, type PaneStation, type WalkingPane } from './walking-pane.js';
  import SpawnEffect from './SpawnEffect.svelte';

  type Layout =
    | { mode?: 'trail'; stations?: readonly (TrailStation | null)[] }
    | { mode: 'pane'; stations?: readonly PaneStation[] };
  type Position = PanePoint & { d?: number };
  type Destination = Position & { station?: TrailStation; facing?: number };
  let {
    actor, station, finish, paint, loadGesture, speed = 1, onPhaseChange,
    paused = false, showAgent = true, still = false, reducedMotion,
    label, ...layout
  }: Layout & {
    actor: Character;
    /** Live multiplier applied to both walking distance and stride rate. */
    speed?: number;
    onPhaseChange?: (phase: 'still' | 'spawning' | 'walking' | 'acting' | 'idle' | 'failed') => void;
    station?: Snippet<[TrailStation, boolean]>;
    finish?: Snippet;
    paint?: (canvas: HTMLCanvasElement, path: WindingPath, width: number, height: number) => void;
    loadGesture?: () => Promise<TrailGesture>;
    paused?: boolean;
    showAgent?: boolean;
    still?: boolean;
    reducedMotion?: boolean;
    label?: string;
  } = $props();
  const controlsId = $props.id();
  const reduced = $derived(reducedMotion ?? prefersReducedMotion.current);
  let failed = $state(false);
  let interactive = $derived(showAgent && !still && !failed);
  let manual = $state(false);
  let moving = $derived(interactive && !paused && (!reduced || manual));
  let overlay: HTMLDivElement;
  let ground = $state<HTMLCanvasElement>();
  let figure = $state<HTMLDivElement>();
  let canvas = $state<HTMLCanvasElement>();
  let route = $state.raw<WindingPath>();
  let pane = $state.raw<WalkingPane>();
  let loaded = $state(false);
  let target = $state.raw<Destination>();
  let arrived = $state(false);
  let active = $state.raw<TrailStation>();
  let resume = () => {};
  let go = (_to: number | string | PanePoint, _event = 'click') => {};
  let actionFrame = $state.raw<ActionFrame>();
  const spawning = $derived(actionFrame?.name === 'spawn');
  const pace = $derived(Number.isFinite(speed) && speed > 0 ? speed : 1);
  const phase = $derived(!target ? 'still' : spawning ? 'spawning' : !arrived ? 'walking' : active ? 'acting' : 'idle');
  $effect(() => { onPhaseChange?.(failed ? 'failed' : phase); });
  let playHere = (_action: TrailStation) => {};
  /** Start an interaction where the character is standing, without travel. */
  export function playInteraction(action: TrailStation) {
    if (interactive && !paused) playHere(action);
  }
  let pathPoints = $derived(route?.points.map(p => Math.round(p.x) + ',' + Math.round(p.y)).join(' '));

  function select(event: MouseEvent, to: number | string | PanePoint) {
    // The browser sends two clicks before dblclick. Let the first start
    // walking immediately and let dblclick replace that destination.
    if (event.type === 'click' && event.detail === 2) return;
    go(to, event.shiftKey ? 'dblclick' : event.type);
  }

  function clickPath(event: MouseEvent) {
    if (!route) return;
    const rect = overlay.getBoundingClientRect();
    select(event, route.nearest(event.clientX - rect.left, event.clientY - rect.top));
  }

  function moveInPane(event: MouseEvent) {
    // Listen on the parent so the transparent layer never blocks page controls.
    if (!pane || event.defaultPrevented || !(event.target instanceof Element)) return;
    if (event.target.closest('a, button, input, select, textarea, label, summary, video, audio, [contenteditable], [role="button"], [role="link"], [data-companion-ignore]')) return;
    const rect = overlay.getBoundingClientRect();
    select(event, pane.point(event.clientX - rect.left, event.clientY - rect.top));
  }

  function moveByKey(event: KeyboardEvent) {
    if (pane) {
      const { x, y } = target ?? pane.start;
      const choices: Record<string, PanePoint> = {
        ArrowRight: pane.point(x + 40, y), ArrowLeft: pane.point(x - 40, y),
        ArrowUp: pane.point(x, y - 40), ArrowDown: pane.point(x, y + 40)
      };
      if (event.key in choices) {
        event.preventDefault();
        go(choices[event.key]);
      }
      return;
    }
    if (!route) return;
    const d = target?.d ?? route.start;
    if (event.key === 'Enter') {
      event.preventDefault();
      go(d, 'dblclick');
      return;
    }
    const choices: Record<string, number> = {
      ArrowRight: d + 40, ArrowUp: d + 40, ArrowLeft: d - 40, ArrowDown: d - 40,
      Home: 0, End: route.length
    };
    if (!(event.key in choices)) return;
    event.preventDefault();
    go(Math.max(0, Math.min(route.length, choices[event.key])));
  }

  // Recreate owned resources only when the host configuration changes.
  $effect(() => {
    const character = actor;
    const config: Layout = layout.mode === 'pane'
      ? { mode: 'pane', stations: layout.stations }
      : { mode: 'trail', stations: layout.stations };
    const visible = showAgent;
    return untrack(() => mount(character, config, visible));
  });

  function mount(character: Character, config: Layout, visible: boolean) {
    failed = loaded = manual = arrived = false;
    target = active = actionFrame = route = pane = undefined;
    const controller = new AbortController();
    const { signal } = controller;
    const stage = overlay.parentElement!;
    const rows = Array.from(stage.querySelectorAll<HTMLElement>('[data-trail]'));
    let walker: Awaited<ReturnType<typeof import('./winding-walker.js').createWalker>>;
    let loading = false;
    let last = 0, frame = 0, size = 0;
    let inView = true;
    let idleTimer: ReturnType<typeof setTimeout> | undefined;
    let renderedX = Number.NaN, renderedY = Number.NaN;
    let cursor: Position = { x: 0, y: 0 };
    let interaction: ReturnType<typeof createStationInteraction> | undefined;
    let dx = 1, dy = 0;
    const vertical = character.verticalSpeedMultiplier ?? 1;
    let settling = 0;
    let previousTop: number | undefined;

    async function load() {
      loading = true;
      try {
        const [{ createWalker }, gesture] = await Promise.all([
          import('./winding-walker.js'), loadGesture?.()
        ]);
        if (signal.aborted || !canvas) return;
        walker = await createWalker(canvas, signal, character, gesture);
        if (signal.aborted) return;
        wake();
      } catch {
        if (!signal.aborted) failed = true;
      }
    }

    function onTrail(next?: TrailDestination): Destination | undefined {
      if (!next || !route) return;
      const { x, y } = route.point(next.d);
      return { ...next, x, y };
    }
    function approach(id: string) {
      return pane ? pane.approach(id, cursor) : onTrail(route?.approach(id, cursor.d!, size));
    }
    function samePosition(a: Position, b: Position) {
      return a.d === b.d && a.x === b.x && a.y === b.y;
    }
    // Only the explicit spawn action may skip distance.
    function setTarget(next: Destination | undefined, selected: boolean) {
      interaction?.cancel();
      interaction = undefined;
      manual = selected;
      settling = 0;
      target = next;
      arrived = !!next && samePosition(next, cursor) && !next.station;
      active = undefined;
      wake();
    }

    const actions = createCompanionActions<Destination>({
      walk: next => setTarget(next, true),
      place(next) {
        cursor = next;
        setTarget(next, true);
      }
    });

    go = (to, event = 'click') => {
      if ((!route && !pane) || paused || !interactive) return;
      // A scroll event queued before this input must not cancel the new action.
      previousTop = -overlay.getBoundingClientRect().top;
      const next = typeof to === 'string' ? approach(to) : typeof to === 'number' ? onTrail({ d: to }) : to;
      if (next) actions.emit(event, next, reduced);
    };

    playHere = action => {
      if (!route && !pane) return;
      actions.cancel();
      actionFrame = undefined;
      setTarget({ x: cursor.x, y: cursor.y, d: cursor.d }, true);
      dx = 1;
      dy = 0;
      active = action;
      interaction = createStationInteraction(action);
      interaction.advance(0);
    };

    function advance(dt: number) {
      if (!target || !walker) return;
      // The same clock drives the burst and the station gesture, so a
      // paused or loading renderer cannot consume either animation.
      actionFrame = actions.advance(dt);
      if (actionFrame) return;
      if (arrived) {
        if (interaction) {
          if (!interaction.advance(dt)) {
            interaction = undefined;
            active = undefined;
          }
        } else if (manual) {
          settling += dt;
          if (settling >= .65) manual = false;
        }
        return;
      }
      const step = walker.speed * pace * size * dt;
      if (pane) {
        dx = target.x - cursor.x;
        dy = target.y - cursor.y;
        cursor = pane.step(cursor, target, step);
        if (!samePosition(cursor, target)) return;
      } else if (route) {
        const distance = target.d! - cursor.d!;
        const direction = Math.sign(distance);
        if (Math.abs(distance) > step) {
          const d = cursor.d! + direction * step;
          const p = route.point(d);
          dx = direction * p.dx;
          dy = direction * p.dy;
          cursor = { x: p.x, y: p.y, d };
          return;
        }
        cursor = target;
      }
      if (target.station) {
        const stop = (pane ?? route)?.stops.find(s => s.station.id === target?.station?.id);
        dx = stop ? stop.x - cursor.x : target.facing ?? 1;
        dy = stop ? stop.y - cursor.y : 0;
      }
      arrived = true;
      active = target.station;
      if (target.station) {
        interaction = createStationInteraction(target.station);
        interaction.advance(0);
      }
    }

    function render(now: number) {
      frame = 0;
      if (!figure || (!route && !pane) || signal.aborted || document.hidden || !inView || paused) return;
      const dt = last ? Math.min((now - last) / 1000, .08) : 0;
      const playing = moving && !!target;
      last = playing && walker ? now : 0;
      if (playing && !loading) void load();
      if (playing) advance(dt);
      const { x, y } = cursor;
      if (x !== renderedX || y !== renderedY) {
        figure.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)';
        renderedX = x; renderedY = y;
      }
      if (playing && walker) {
        // Keep advancing on a long scroll, but skip WebGL until the actor
        // gets close to the viewport. The route can span the whole page.
        const screenY = y - (previousTop ?? 0);
        if (screenY >= -size && screenY <= innerHeight + size) {
          walker.draw(dx, dy, dt, !arrived && !spawning, interaction?.current, interaction?.progress ?? 0, pace);
          loaded = true;
        }
        if (arrived && !active && !spawning && moving) {
          // Keep the idle glance without waking on every monitor refresh.
          idleTimer = setTimeout(() => {
            idleTimer = undefined;
            wake();
          }, 1000 / 24);
        } else wake();
      }
    }
    function stopFrames() {
      cancelAnimationFrame(frame);
      frame = last = 0;
      clearTimeout(idleTimer);
      idleTimer = undefined;
    }
    function wake() {
      clearTimeout(idleTimer);
      idleTimer = undefined;
      if (visible && inView && !paused && !document.hidden && !frame && !signal.aborted)
        frame = requestAnimationFrame(render);
    }
    const visibility = new IntersectionObserver(entries => {
      inView = entries[entries.length - 1].isIntersecting;
      if (inView) wake();
      else stopFrames();
    });
    visibility.observe(overlay);
    function scroll() {
      if ((!route && !pane) || !visible) return;
      const top = -overlay.getBoundingClientRect().top;
      const bottom = top + innerHeight;
      const scrolled = previousTop !== undefined && Math.abs(top - previousTop) > .5;
      previousTop = top;
      // Resuming a dialog or loading the model must not discard a click.
      if (!moving || (manual && !scrolled)) return wake();
      const next = pane ? pane.rest(cursor, top, bottom) : onTrail(route?.rest(cursor.d!, size, top, bottom));
      if ((active || actions.current) && next && samePosition(next, cursor)) return wake();
      actions.cancel();
      actionFrame = undefined;
      setTarget(next, false);
    }
    function measure() {
      const bounds = overlay.getBoundingClientRect();
      if (!bounds.width || !bounds.height) return;
      size = figure?.offsetWidth ?? 0;
      if (config.mode === 'pane') {
        const previous = pane;
        const next = createWalkingPane(bounds.width, bounds.height, config.stations, size, vertical);
        const scale = (p: Position) => previous
          ? next.point(p.x * next.width / previous.width, p.y * next.height / previous.height)
          : next.start;
        pane = next;
        cursor = scale(cursor);
        if (manual && target) target = target.station ? approach(target.station.id) : scale(target);
      } else {
        const heights = rows.map(row => Math.round(row.getBoundingClientRect().top - bounds.top));
        if (!heights.length || heights.some((y, i) => i > 0 && y <= heights[i - 1])) return;
        const next = createWindingPath(bounds.width, heights, config.stations, vertical);
        const ratio = route ? next.length / route.length : 1;
        const d = route ? cursor.d! * ratio : next.start;
        route = next;
        cursor = onTrail({ d })!;
        if (manual && target) target = target.station ? approach(target.station.id) : onTrail({ d: target.d! * ratio });
        if (ground) paint?.(ground, route, bounds.width, bounds.height);
      }
      if (manual && target && (arrived || actions.current?.name === 'spawn')) cursor = target;
      scroll();
    }
    resume = scroll;
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    observer.observe(overlay);
    rows.forEach(row => observer.observe(row.parentElement!));
    if (config.mode === 'pane') {
      stage.addEventListener('click', moveInPane, { signal });
      stage.addEventListener('dblclick', moveInPane, { signal });
    }
    window.addEventListener('resize', scroll, { signal });
    window.addEventListener('scroll', scroll, { passive: true, signal });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) stopFrames();
      else wake();
    }, { signal });
    measure();
    return () => {
      actions.cancel();
      interaction?.cancel();
      controller.abort();
      observer.disconnect();
      visibility.disconnect();
      stopFrames();
    };
  }
  $effect(() => {
    if (moving) untrack(resume);
  });
</script>

<div class="route" class:free={layout.mode === 'pane'} class:paused bind:this={overlay}>
  {#if paint && layout.mode !== 'pane'}
    <canvas class="ground" aria-hidden="true" bind:this={ground}></canvas>
  {:else if route}
    <svg class="hit" aria-hidden="true" width="100%" height="100%">
      <polyline points={pathPoints} fill="none" stroke="currentColor" opacity=".45" stroke-width="4"
        stroke-linecap="round" stroke-dasharray="2 9" />
    </svg>
  {/if}
  {#if route || pane}
    {#if interactive}
      {#if pane}
        <button class="pane-control" type="button" aria-describedby={controlsId}
          onkeydown={moveByKey} onclick={() => go(target ?? pane!.start, 'dblclick')}>
          {label ?? 'Move companion'}
        </button>
        <span id={controlsId} hidden>Use the arrow keys to walk and Enter to spawn.</span>
      {:else if route}
        <svg class="hit" width="100%" height="100%">
          <polyline points={pathPoints} fill="none" stroke="transparent" stroke-width="36"
            stroke-linecap="round" stroke-linejoin="round" role="slider" tabindex="0"
            aria-label={label ?? 'Companion destination along the trail'}
            aria-describedby={controlsId}
            aria-valuenow={Math.round(100 * (target?.d ?? route.start) / route.length)}
            onclick={clickPath} ondblclick={clickPath} onkeydown={moveByKey}>
            <desc id={controlsId}>Click to walk. Double-click to spawn, or use the arrow keys and press Enter.</desc>
          </polyline>
        </svg>
      {/if}
      {#if target && !arrived && !target.station && manual}
        <div class="marker" aria-hidden="true" style:left={target.x + 'px'} style:top={target.y + 'px'}></div>
      {/if}
    {/if}
    {#each pane?.stops ?? route?.stops ?? [] as stop}
      <button type="button" class="prop" data-station={stop.station.id} disabled={!interactive}
        class:chosen={target?.station?.id === stop.station.id && !arrived && !spawning}
        aria-label={stop.station.label} title={interactive ? stop.station.label : undefined}
        style:left={stop.x + 'px'} style:top={stop.y + 'px'}
        onclick={event => select(event, stop.station.id)} ondblclick={event => select(event, stop.station.id)}>
        {#if station}
          {@render station(stop.station, active === stop.station)}
        {:else}
          <span class:active={active === stop.station}>{stop.station.label}</span>
        {/if}
      </button>
    {/each}
    {#if finish && route}
      {@const end = route.point(route.length)}
      <div class="finish" aria-hidden="true" style:left={end.x + 'px'} style:top={end.y + 'px'}>
        {@render finish()}
      </div>
    {/if}
  {/if}
  {#if showAgent}
    <div class="walker" aria-hidden="true" data-target={target?.station?.id} data-interacting={active?.id} data-failed={failed}
      data-phase={phase} bind:this={figure}>
      <SpawnEffect progress={spawning ? actionFrame?.progress : undefined}>
        <canvas bind:this={canvas} hidden={!loaded}></canvas>
        {#if !loaded}<img src={actor.art} alt="" />{/if}
      </SpawnEffect>
    </div>
  {/if}
</div>

<style>
  .route {
    --size:clamp(112px, 10vw, 156px);
    position:absolute; inset:0 var(--trail-inset, 5%); pointer-events:none; z-index:2;
  }
  .route.free { inset:0; }
  .pane-control { position:absolute; opacity:0; }
  .pane-control:focus-visible { opacity:1; }
  .ground { position:absolute; top:0; left:-32px; height:100%; width:calc(100% + 64px); image-rendering:pixelated; }
  .ground { filter:var(--trail-filter, none); }
  .finish { line-height:0; position:absolute; width:calc(var(--size) * .32); transform:translate(-50%, -100%); }
  .hit { position:absolute; inset:0; overflow:visible; }
  .hit[aria-hidden] { opacity:.8; }
  .hit:not([aria-hidden]) polyline { pointer-events:stroke; cursor:pointer; outline:none; -webkit-tap-highlight-color:transparent; }
  .hit polyline, .prop { touch-action:manipulation; user-select:none; }
  .hit polyline:focus-visible { outline:none; stroke:var(--trail-focus, currentColor); stroke-opacity:.35; }
  .marker {
    position:absolute; width:10px; height:10px; transform:translate(-50%, -50%) rotate(45deg);
    background:#fff6ba; border:2px solid #4c2b65; box-shadow:0 0 0 1px #ffe682;
  }
  .prop {
    position:absolute; width:calc(var(--size) * .56); transform:translate(-50%, -105%);
    border:0; background:none; padding:0;
  }
  .prop span { display:block; padding:.25em; background:Canvas; color:CanvasText; border:1px solid; border-radius:4px; }
  .prop span.active { background:Highlight; color:HighlightText; }
  .prop:disabled { opacity:1; }
  .prop:enabled { pointer-events:auto; }
  .prop:enabled:hover, .prop.chosen, .prop:focus-visible { filter:drop-shadow(0 0 4px #ffbf55); }
  .walker { position:absolute; top:0; left:0; width:var(--size); aspect-ratio:1; }
  .walker canvas, img { position:absolute; width:100%; left:-50%; }
  img { height:96%; object-fit:contain; bottom:90%; }
  @media(max-width:680px) { .route { --size:90px; } }
</style>
