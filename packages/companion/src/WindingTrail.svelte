<script lang="ts">
  import { untrack, type Snippet } from 'svelte';
  import { prefersReducedMotion } from 'svelte/motion';
  import { createCompanionActions, type ActionFrame } from './actions.js';
  import type { CompanionBehavior } from './config.js';
  import type { Character } from './core.js';
  import { createStationInteraction } from './station-interaction.js';
  import { createCustomPath, createWindingPath, type CustomWaypoint, type TrailDestination, type TrailGesture, type TrailStation, type WindingPath } from './winding-path.js';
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
    label, path, smoothing = 0, behavior, editable = false, onStationMove, onStationSelect, ...layout
  }: Layout & {
    actor: Character;
    /** Walking speed multiplier. */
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
    path?: readonly CustomWaypoint[];
    smoothing?: number;
    behavior?: Partial<CompanionBehavior>;
    editable?: boolean;
    onStationMove?: (id: string, position: { at: number } | CustomWaypoint) => void;
    onStationSelect?: (id: string) => void;
  } = $props();
  const controlsId = $props.id();
  const reduced = $derived(reducedMotion ?? prefersReducedMotion.current);
  let failed = $state(false);
  let interactive = $derived(showAgent && !still && !failed);
  /** Stations still send their events when the character fails to load. */
  const announces = $derived(showAgent && !still && !paused && failed);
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
  let updateGeometry = () => {};
  let go = (_to: number | string | PanePoint, _event = 'click') => {};
  let actionFrame = $state.raw<ActionFrame>();
  const spawning = $derived(actionFrame?.name === 'spawn');
  const pace = $derived(Number.isFinite(speed) && speed > 0 ? speed : 1);
  const phase = $derived(!target ? 'still' : spawning ? 'spawning' : !arrived ? 'walking' : active ? 'acting' : 'idle');
  $effect(() => { onPhaseChange?.(failed ? 'failed' : phase); });
  let playHere = (_action: TrailStation) => {};
  /** Play an action where the character stands. */
  export function playInteraction(action: TrailStation) {
    if (interactive && !paused) playHere(action);
  }
  let pathPoints = $derived(route?.points.map(p => Math.round(p.x) + ',' + Math.round(p.y)).join(' '));

  function select(event: MouseEvent, to: number | string | PanePoint) {
    // A double-click sends two clicks first. Act on the first and ignore the second.
    if (editable) {
      if (typeof to === 'string' && event.type === 'click' && event.detail === 0) onStationSelect?.(to);
      return;
    }
    if (event.type === 'click' && event.detail === 2) return;
    go(to, event.shiftKey && behavior?.spawn !== 'disabled' ? 'dblclick' : event.type);
  }

  function clickPath(event: MouseEvent) {
    if (!route) return;
    const rect = overlay.getBoundingClientRect();
    select(event, route.nearest(event.clientX - rect.left, event.clientY - rect.top));
  }

  function moveInPane(event: MouseEvent) {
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

  type StationDrag = {
    id: string;
    pointerId: number;
    startX: number;
    startY: number;
    x: number;
    y: number;
    position?: { at: number } | CustomWaypoint;
  };
  let drag = $state.raw<StationDrag>();

  function startDrag(event: PointerEvent, id: string, x: number, y: number) {
    if (!editable || event.button !== 0 || drag) return;
    const button = event.currentTarget as HTMLButtonElement;
    button.setPointerCapture(event.pointerId);
    drag = { id, pointerId: event.pointerId, startX: event.clientX - x, startY: event.clientY - y, x, y };
    onStationSelect?.(id);
  }

  function moveDrag(event: PointerEvent) {
    if (!editable || drag?.pointerId !== event.pointerId) return;
    const x = event.clientX - drag.startX, y = event.clientY - drag.startY;
    if (!drag.position && Math.hypot(x - drag.x, y - drag.y) < 3) return;
    if (pane) {
      const point = pane.point(x, y);
      drag = { ...drag, ...point, position: { x: point.x / pane.width, y: point.y / pane.height } };
    } else if (route) {
      const d = route.nearest(x, y);
      drag = { ...drag, ...route.point(d), position: { at: d / route.length } };
    }
  }

  function endDrag(event: PointerEvent) {
    if (drag?.pointerId !== event.pointerId) return;
    if (event.type === 'pointerup') moveDrag(event);
    const completed = drag;
    drag = undefined;
    if (editable && event.type === 'pointerup' && completed?.position)
      onStationMove?.(completed.id, completed.position);
  }

  $effect(() => {
    const character = actor;
    const visible = showAgent;
    const gesture = loadGesture;
    return untrack(() => mount(character, visible, gesture));
  });

  $effect(() => {
    // Read what the geometry depends on, so a change updates it without reloading the model.
    actor; showAgent; loadGesture; smoothing; paint; ground;
    path?.forEach(point => { point.x; point.y; });
    if (layout.mode === 'pane') {
      layout.stations?.forEach(station => { station.id; station.x; station.y; });
    } else {
      layout.stations?.forEach(station => { station?.id; station?.at; station?.fraction; });
    }
    untrack(updateGeometry);
  });

  function mount(character: Character, visible: boolean, gestureLoader?: () => Promise<TrailGesture>) {
    drag = undefined;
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
    let automaticStation: string | undefined;

    function visibleStations(top: number) {
      return (pane ?? route)?.stops.filter(stop => stop.y >= top && stop.y <= top + innerHeight) ?? [];
    }

    function deferAutomaticSelection(preferred?: string) {
      if (!behavior?.autoInteract || previousTop === undefined) return;
      const candidates = visibleStations(previousTop);
      automaticStation = candidates.find(stop => stop.station.id === preferred)?.station.id
        ?? candidates.find(stop => stop.station.id === automaticStation)?.station.id
        ?? candidates[0]?.station.id;
    }

    async function load() {
      loading = true;
      try {
        const [{ createWalker }, gesture] = await Promise.all([
          import('./winding-walker.js'), gestureLoader?.()
        ]);
        if (signal.aborted || !canvas) return;
        walker = await createWalker(canvas, signal, character, gesture);
        if (signal.aborted) return;
        wake();
      } catch (error) {
        if (signal.aborted) return;
        failed = true;
        console.error('[companion]', error);
        // The visitor chose this station while the model was loading.
        if (target?.station) announce(target.station.id);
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

    function announce(id: string) {
      const stop = (pane ?? route)?.stops.find(s => s.station.id === id);
      if (!stop) return;
      interaction?.cancel();
      const current = interaction = createStationInteraction(stop.station);
      active = stop.station;
      let before = performance.now();
      function tick(now: number) {
        if (interaction !== current) return;
        if (current.advance((now - before) / 1000)) {
          before = now;
          requestAnimationFrame(tick);
        } else {
          interaction = active = undefined;
        }
      }
      tick(before);
    }

    go = (to, event = 'click') => {
      if (announces) {
        if (typeof to === 'string' && event === 'click') announce(to);
        return;
      }
      if ((!route && !pane) || paused || !interactive || editable) return;
      // Ignore a scroll event that was queued before this click.
      previousTop = -overlay.getBoundingClientRect().top;
      const next: Destination | undefined = typeof to === 'string' ? approach(to)
        : typeof to === 'number' ? onTrail({ d: to }) : to;
      if (next && (event !== 'dblclick' || behavior?.spawn !== 'disabled')) {
        deferAutomaticSelection(next.station?.id);
        actions.emit(event, next, reduced);
      }
    };

    playHere = action => {
      if (!route && !pane) return;
      deferAutomaticSelection();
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
          if (settling >= .65) {
            manual = false;
            if (behavior?.autoInteract) scroll();
          }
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
        // Keep walking offscreen, but draw only near the viewport.
        const screenY = y - (previousTop ?? 0);
        if (screenY >= -size && screenY <= innerHeight + size) {
          walker.draw(dx, dy, dt, !arrived && !spawning, interaction?.current, interaction?.progress ?? 0, pace, behavior?.idle !== 'still');
          loaded = true;
        }
        if (arrived && !active && !spawning && moving) {
          // Draw the idle clip at a lower rate.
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
      // Only a real scroll may interrupt something the visitor chose.
      if (!moving || (manual && (!scrolled || behavior?.autoInteract || behavior?.scroll === 'stay'))) return wake();
      if (behavior?.autoInteract && !editable) {
        const visibleStops = visibleStations(top);
        if (visibleStops.some(stop => stop.station.id === automaticStation)) {
          if (target && (!arrived || active || (cursor.y >= top + size * .8 && cursor.y <= bottom))) return wake();
        } else {
          const nextStation = visibleStops[0]?.station.id;
          const next = nextStation ? approach(nextStation) : undefined;
          if (next) {
            automaticStation = nextStation;
            actions.cancel();
            actionFrame = undefined;
            return setTarget(next, false);
          }
          automaticStation = undefined;
        }
      } else {
        automaticStation = undefined;
      }
      if (behavior?.scroll === 'stay' && target) return wake();
      const next = pane ? pane.rest(cursor, top, bottom) : onTrail(route?.rest(cursor.d!, size, top, bottom));
      if ((active || actions.current) && next && samePosition(next, cursor)) return wake();
      actions.cancel();
      actionFrame = undefined;
      setTarget(next, false);
    }
    let problem = '';
    /** Log each problem once instead of on every resize. */
    function report(level: 'warn' | 'error', message: string) {
      if (message !== problem) console[level]('[companion] ' + message);
      problem = message;
    }
    if (getComputedStyle(stage).position === 'static' && (stage === document.body || overlay.offsetParent !== stage))
      report('warn', 'The parent of WindingTrail needs position: relative.');

    let measured = '';
    function measure(force = true) {
      const bounds = overlay.getBoundingClientRect();
      if (!bounds.width || !bounds.height) return;
      size = figure?.offsetWidth ?? 0;
      const heights = rows.map(row => Math.round(row.getBoundingClientRect().top - bounds.top));
      // The default trail depends on its crossings, not on the container's height.
      const usesHeight = layout.mode === 'pane' || path || paint;
      const inputs = [size, bounds.width, usesHeight ? bounds.height : '', ...heights].join();
      if (!force && inputs === measured) return scroll();
      measured = inputs;
      try {
        updateRoute(bounds, heights);
      } catch (error) {
        clearRoute();
        report('error', error instanceof Error ? error.message : String(error));
      }
    }
    function clearRoute() {
      pane = route = undefined;
      setTarget(undefined, false);
    }
    function updateRoute(bounds: DOMRect, heights: number[]) {
      if (layout.mode === 'pane') {
        const previous = pane;
        const next = createWalkingPane(bounds.width, bounds.height, layout.stations, size, vertical);
        const scale = (p: Position) => previous
          ? next.point(p.x * next.width / previous.width, p.y * next.height / previous.height)
          : next.start;
        route = undefined;
        pane = next;
        cursor = scale(cursor);
        if (target) target = target.station ? approach(target.station.id) : scale(target);
      } else {
        if (!path && !heights.length) {
          report('warn', 'WindingTrail found no data-trail elements in its parent. Add one for each crossing, or set path or mode="pane".');
          return clearRoute();
        }
        if (!path && heights.some((y, i) => i > 0 && y <= heights[i - 1])) {
          report('warn', 'Each data-trail element must be lower on the page than the one before it.');
          return clearRoute();
        }
        const next = path
          ? createCustomPath(bounds.width, bounds.height, path,
            layout.stations?.filter((station): station is TrailStation => !!station), smoothing, vertical)
          : createWindingPath(bounds.width, heights, layout.stations, vertical);
        const ratio = route ? next.length / route.length : 1;
        const d = route ? cursor.d! * ratio : next.start;
        pane = undefined;
        route = next;
        cursor = onTrail({ d })!;
        if (target) target = target.station ? approach(target.station.id) : onTrail({ d: (target.d ?? 0) * ratio });
        if (ground) paint?.(ground, route, bounds.width, bounds.height);
      }
      if (!target && (interaction || actions.current || manual)) {
        actions.cancel();
        actionFrame = undefined;
        setTarget(undefined, false);
      }
      if (target && (arrived || actions.current?.name === 'spawn')) cursor = target;
      scroll();
    }
    resume = scroll;
    const observer = new ResizeObserver(() => measure(false));
    observer.observe(stage);
    observer.observe(overlay);
    rows.forEach(row => observer.observe(row.parentElement!));
    stage.addEventListener('click', moveInPane, { signal });
    stage.addEventListener('dblclick', moveInPane, { signal });
    window.addEventListener('resize', scroll, { signal });
    window.addEventListener('scroll', scroll, { passive: true, signal });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) stopFrames();
      else wake();
    }, { signal });
    updateGeometry = measure;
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
    if (!editable) drag = undefined;
  });
  $effect(() => {
    behavior?.idle; behavior?.scroll; behavior?.autoInteract; editable;
    if (moving) untrack(resume);
  });
</script>

<div class="route" class:free={layout.mode === 'pane'} class:paused class:editable bind:this={overlay}>
  {#if paint && layout.mode !== 'pane'}
    <canvas class="ground" aria-hidden="true" bind:this={ground}></canvas>
  {:else if route}
    <svg class="hit" aria-hidden="true" width="100%" height="100%">
      <polyline points={pathPoints} fill="none" stroke="currentColor" opacity=".45" stroke-width="4"
        stroke-linecap="round" stroke-dasharray="2 9" />
    </svg>
  {/if}
  {#if route || pane}
    {#if interactive && !editable}
      {#if pane}
        <button class="pane-control" type="button" aria-describedby={controlsId}
          onkeydown={moveByKey} onclick={() => go(target ?? pane!.start, 'dblclick')}>
          {label ?? 'Move companion'}
        </button>
        <span id={controlsId} hidden>{behavior?.spawn === 'disabled' ? 'Use the arrow keys to walk.' : 'Use the arrow keys to walk and Enter to spawn.'}</span>
      {:else if route}
        <svg class="hit" width="100%" height="100%">
          <polyline class="track" points={pathPoints} fill="none" stroke="transparent" stroke-width="36"
            stroke-linecap="round" stroke-linejoin="round" role="slider" tabindex="0"
            aria-label={label ?? 'Companion destination along the trail'}
            aria-describedby={controlsId}
            aria-valuenow={Math.round(100 * (target?.d ?? route.start) / route.length)}
            onclick={clickPath} ondblclick={clickPath} onkeydown={moveByKey}>
            <desc id={controlsId}>{behavior?.spawn === 'disabled' ? 'Click or use the arrow keys to walk.' : 'Click to walk. Double-click to spawn, or use the arrow keys and press Enter.'}</desc>
          </polyline>
          <polyline class="focus" points={pathPoints} fill="none" stroke-width="4" />
        </svg>
      {/if}
      {#if target && !arrived && !target.station && manual}
        <div class="marker" aria-hidden="true" style:left={target.x + 'px'} style:top={target.y + 'px'}></div>
      {/if}
    {/if}
    {#each pane?.stops ?? route?.stops ?? [] as stop (stop.station.id)}
      {@const preview = drag?.id === stop.station.id ? drag : stop}
      <button type="button" class="prop" data-station={stop.station.id} disabled={!interactive && !editable && !announces}
        class:chosen={target?.station?.id === stop.station.id && !arrived && !spawning}
        aria-label={stop.station.label} title={interactive || editable || announces ? stop.station.label : undefined}
        style:left={preview.x + 'px'} style:top={preview.y + 'px'}
        onpointerdown={event => startDrag(event, stop.station.id, stop.x, stop.y)}
        onpointermove={moveDrag} onpointerup={endDrag} onpointercancel={endDrag} onlostpointercapture={endDrag}
        onclick={event => select(event, stop.station.id)} ondblclick={event => select(event, stop.station.id)}>
        {#if station}
          {@render station(stop.station, active?.id === stop.station.id)}
        {:else}
          <span class:active={active?.id === stop.station.id}>{stop.station.label}</span>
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
      data-phase={phase} style:visibility={route || pane ? undefined : 'hidden'} bind:this={figure}>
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
  .track { pointer-events:stroke; cursor:pointer; outline:none; -webkit-tap-highlight-color:transparent; }
  .track, .prop { touch-action:manipulation; user-select:none; }
  .focus { visibility:hidden; stroke:var(--trail-focus, currentColor); }
  .track:focus-visible + .focus { visibility:visible; }
  .marker {
    position:absolute; width:10px; height:10px; transform:translate(-50%, -50%) rotate(45deg);
    background:#fff6ba; border:2px solid #4c2b65; box-shadow:0 0 0 1px #ffe682;
  }
  .prop {
    position:absolute; width:calc(var(--size) * .56); transform:translate(-50%, -105%);
    border:0; background:none; padding:0;
  }
  .prop span { display:block; padding:.5em .25em; background:Canvas; color:CanvasText; border:1px solid; border-radius:4px; }
  .prop span.active { background:Highlight; color:HighlightText; }
  .prop:disabled { opacity:1; }
  .prop:enabled { pointer-events:auto; }
  .editable .prop { touch-action:none; cursor:grab; }
  .editable .prop:active { cursor:grabbing; }
  .prop:enabled:hover, .prop.chosen, .prop:focus-visible { filter:drop-shadow(0 0 4px #ffbf55); }
  .walker { position:absolute; top:0; left:0; width:var(--size); aspect-ratio:1; }
  .walker canvas, img { position:absolute; width:100%; left:-50%; }
  img { height:96%; object-fit:contain; bottom:90%; }
  @media(max-width:680px) { .route { --size:90px; } }
</style>
