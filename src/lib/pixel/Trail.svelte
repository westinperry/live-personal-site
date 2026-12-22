<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { siteActor } from '$lib/companion/characters/site';
  import { trail, type Station, type Destination } from './path';
  import { paint } from './ground';
  import Prop from './Station.svelte';

  let { paused, showAgent, still, failed = $bindable(false) }: { paused: boolean; showAgent: boolean; still: boolean; failed?: boolean } = $props();
  let overlay: HTMLDivElement;
  let ground: HTMLCanvasElement;
  let figure = $state<HTMLDivElement>();
  let canvas = $state<HTMLCanvasElement>();
  let route = $state.raw<ReturnType<typeof trail>>();
  let loaded = $state(false);
  let target = $state.raw<Destination>();
  let arrived = $state(false);
  let active = $state<Station>();
  let resume = () => {};

  onMount(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const stage = overlay.parentElement!;
    const rows = Array.from(stage.querySelectorAll<HTMLElement>('[data-trail]'));
    let walker: Awaited<ReturnType<typeof import('./walker').createWalker>>;
    let loading = false;
    let last = 0, frame = 0, size = 0;
    let cursor = 0, direction = 1, progress = 0;

    async function load() {
      loading = true;
      try {
        const { createWalker } = await import('./walker');
        if (signal.aborted || !canvas) return;
        walker = await createWalker(canvas, signal);
        if (signal.aborted) return;
        wake();
      } catch {
        if (!signal.aborted) failed = true;
      }
    }

    function advance(dt: number) {
      if (!target || !walker) return;
      if (arrived) {
        if (active) {
          progress += dt / 3.6;
          if (progress >= 1) active = undefined;
        }
        return;
      }
      const distance = target.d - cursor;
      const step = walker.speed * size * dt;
      if (distance) direction = Math.sign(distance);
      if (Math.abs(distance) > step) {
        cursor += direction * step;
        return;
      }
      cursor = target.d;
      direction = target.facing ?? direction;
      arrived = true;
      active = target.kind;
      progress = 0;
    }

    function render(now: number) {
      frame = 0;
      if (!figure || !route || signal.aborted || document.hidden) return;
      const dt = last ? Math.min((now - last) / 1000, .08) : 0;
      const playing = !paused && !still && !!target;
      last = playing && walker ? now : 0;
      if (playing && !loading) void load();
      if (playing) advance(dt);
      const { x, y, dx, dy } = route.point(cursor);
      figure.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)';
      if (playing && walker) {
        walker.draw(direction * dx, direction * dy, dt, !arrived, active, progress);
        loaded = true;
        wake();
      }
    }
    function wake() {
      if (showAgent && !frame && !signal.aborted) frame = requestAnimationFrame(render);
    }
    function scroll() {
      if (!route || !showAgent) return;
      const bounds = overlay.getBoundingClientRect();
      const top = -bounds.top;
      const bottom = top + innerHeight;
      if (!paused && !still) {
        const next = route.destination(cursor, size, top, bottom, top > 1 && bounds.bottom <= innerHeight + 1);
        if (next) cursor = route.entry(cursor, next.d, size, top, bottom);
        if (!next || next.kind !== target?.kind || next.d !== cursor) {
          arrived = false;
          active = undefined;
        }
        target = next;
      }
      wake();
    }
    function measure() {
      const bounds = overlay.getBoundingClientRect();
      if (!bounds.width) return;
      size = figure?.offsetWidth ?? 0;
      const heights = rows.map(row => Math.round(row.getBoundingClientRect().top - bounds.top));
      const next = trail(bounds.width, heights, siteActor.verticalSpeedMultiplier ?? 1);
      const stop = arrived && next.stops.find(s => s.kind === target?.kind);
      cursor = stop ? stop.d - direction * size * .29 : route ? cursor / route.length * next.length : next.start;
      route = next;
      paint(ground, route, bounds.width, bounds.height);
      scroll();
    }
    resume = scroll;
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    rows.forEach(row => observer.observe(row.parentElement!));
    window.addEventListener('resize', scroll, { signal });
    window.addEventListener('scroll', scroll, { passive: true, signal });
    document.addEventListener('visibilitychange', () => { last = 0; wake(); }, { signal });
    measure();
    return () => {
      controller.abort();
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  });
  $effect(() => {
    if (!paused) untrack(resume);
  });
</script>

<div class="route" class:paused aria-hidden="true" bind:this={overlay}>
  <canvas class="ground" bind:this={ground}></canvas>
  {#each route?.stops ?? [] as stop}
    <div class="prop" data-station={stop.kind} style:left={stop.x + 'px'} style:top={stop.y + 'px'}>
      <Prop kind={stop.kind} active={active === stop.kind} />
    </div>
  {/each}
  {#if route}
    {@const end = route.point(route.length)}
    <svg class="flag" viewBox="0 0 16 20" shape-rendering="crispEdges" style:left={end.x + 'px'} style:top={end.y + 'px'}>
      <path fill="#624233" d="M11 1h2v18h-2z"/>
      <path fill="#8c56d6" d="M1 2h10v8H1V8h2V6h2V5H3V4H1z"/>
      <path fill="#c89aff" d="M1 2h10v2H1z"/>
      <path fill="#ffb948" d="M10 0h4v2h-4z"/>
    </svg>
  {/if}
  {#if showAgent}
    <div class="walker" data-target={target?.kind} data-interacting={active} data-failed={failed}
      data-phase={!target ? 'still' : !arrived ? 'walking' : active ? 'acting' : 'idle'} bind:this={figure}>
      <canvas bind:this={canvas} hidden={!loaded}></canvas>
      {#if !loaded}<img src={siteActor.art} alt="" />{/if}
    </div>
  {/if}
</div>

<style>
  .route {
    --size:clamp(112px, 10vw, 156px);
    position:absolute; inset:0 var(--rail); pointer-events:none; z-index:2;
  }
  .ground { position:absolute; top:0; left:-32px; height:100%; width:calc(100% + 64px); image-rendering:pixelated; }
  :global([data-sky=sunrise]) .ground { filter:brightness(1.09) saturate(1.12); }
  .flag { position:absolute; width:calc(var(--size) * .32); transform:translate(-50%, -100%); }
  .prop { position:absolute; width:calc(var(--size) * .56); transform:translate(-50%, -105%); }
  .walker { position:absolute; top:0; left:0; width:var(--size); aspect-ratio:1; }
  .walker canvas, img { position:absolute; width:100%; left:-50%; }
  img { height:85%; object-fit:contain; bottom:94%; }
  @media(max-width:680px) { .route { --size:90px; } }
</style>
