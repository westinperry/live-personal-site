<script lang="ts">
  import type { CompanionConfig } from '../config.js';

  type Point = CompanionConfig['path'][number];

  let {
    path, selected, firstPoint, pending, drawing, onSelect, onMove, onAdd
  }: {
    path: Point[];
    selected: number;
    firstPoint?: Point;
    pending: boolean;
    drawing: boolean;
    onSelect: (index: number) => void;
    onMove: (index: number, point: Point) => void;
    onAdd: (point: Point, index: number) => void;
  } = $props();

  let surface: HTMLDivElement;
  let drag: { pointer: number; startX: number; startY: number; point: Point; index: number } | undefined;

  function clamp(value: number) {
    return Math.max(0, Math.min(1, value));
  }

  function normalized(x: number, y: number) {
    const bounds = surface.getBoundingClientRect();
    return {
      x: clamp((x - bounds.left) / bounds.width),
      y: clamp((y - bounds.top) / bounds.height)
    };
  }

  function nearestSegment(point: Point) {
    const { width, height } = surface.getBoundingClientRect();
    let best = 1;
    let distance = Infinity;
    for (let index = 1; index < path.length; index++) {
      const start = path[index - 1];
      const end = path[index];
      const dx = (end.x - start.x) * width;
      const dy = (end.y - start.y) * height;
      const px = (point.x - start.x) * width;
      const py = (point.y - start.y) * height;
      const lengthSquared = dx * dx + dy * dy;
      const t = lengthSquared ? clamp((px * dx + py * dy) / lengthSquared) : 0;
      const candidate = Math.hypot(px - t * dx, py - t * dy);
      if (candidate < distance) {
        best = index;
        distance = candidate;
      }
    }
    return best;
  }

  function add(event: MouseEvent) {
    const point = event.detail
      ? normalized(event.clientX, event.clientY)
      : { x: firstPoint ? .75 : .25, y: firstPoint ? .65 : .52 };
    onAdd(point, nearestSegment(point));
  }

  function startDrag(event: PointerEvent, index: number) {
    if (event.button !== 0 || drag) return;
    const handle = event.currentTarget as HTMLButtonElement;
    handle.setPointerCapture(event.pointerId);
    drag = { pointer: event.pointerId, startX: event.clientX, startY: event.clientY, point: path[index], index };
    onSelect(index);
  }

  function moveDrag(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.pointer) return;
    const { width, height } = surface.getBoundingClientRect();
    const x = clamp(drag.point.x + (event.clientX - drag.startX) / width);
    const y = clamp(drag.point.y + (event.clientY - drag.startY) / height);
    onMove(drag.index, { x, y });
  }

  function endDrag(event: PointerEvent) {
    if (drag?.pointer === event.pointerId) drag = undefined;
  }

  function nudge(event: KeyboardEvent, index: number) {
    const deltas: Record<string, readonly [number, number]> = {
      ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0]
    };
    const delta = deltas[event.key];
    if (!delta) return;
    event.preventDefault();
    const step = event.shiftKey ? .05 : .01;
    const { x, y } = path[index];
    onMove(index, { x: clamp(x + delta[0] * step), y: clamp(y + delta[1] * step) });
  }
</script>

<div class="overlay">
  <button type="button" class="surface" aria-label={drawing ? 'Place next waypoint' : 'Insert waypoint on stage'}
    onclick={add}></button>
  <div class="points" bind:this={surface}>
    {#if firstPoint}
      <span class="handle start" style:left={firstPoint.x * 100 + '%'} style:top={firstPoint.y * 100 + '%'}>1</span>
    {/if}
    {#if !pending}
      {#each path as point, index}
        <button type="button" class="handle" aria-label={'Stage waypoint ' + (index + 1)} aria-pressed={selected === index}
          style:left={point.x * 100 + '%'} style:top={point.y * 100 + '%'}
          style:z-index={selected === index ? 3 : 2}
          onclick={() => onSelect(index)} onkeydown={event => nudge(event, index)}
          onpointerdown={event => startDrag(event, index)} onpointermove={moveDrag}
          onpointerup={endDrag} onpointercancel={endDrag} onlostpointercapture={endDrag}>
          {index + 1}
        </button>
      {/each}
    {/if}
  </div>
</div>

<style>
  .overlay { position:absolute; inset:0; z-index:4; }
  .surface { position:absolute; inset:0; width:100%; background:transparent; border:0; padding:0; cursor:crosshair; }
  .points { position:absolute; inset:0 var(--trail-inset, 5%); pointer-events:none; }
  .surface:focus-visible { outline:2px solid #ffdf97; outline-offset:-3px; }
  .handle {
    position:absolute; transform:translate(-50%, -50%); display:grid; place-items:center;
    min-width:28px; height:28px; padding:0 2px; background:#191b2c; color:#fff4dc;
    border:2px solid #ffecce; border-radius:50%; box-shadow:0 1px 4px #0009;
    font:700 .72rem var(--mono, ui-monospace, monospace); cursor:grab; touch-action:none; user-select:none; pointer-events:auto;
  }
  .handle[aria-pressed=true], .handle.start { background:#ffdf97; color:#241a2a; border-color:#452a43; }
  .handle:active { cursor:grabbing; }
  .handle:focus-visible { outline:2px solid white; outline-offset:3px; }
  .handle.start { pointer-events:none; }
</style>
