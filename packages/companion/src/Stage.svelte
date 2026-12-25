<script lang="ts">
  import { onDestroy } from 'svelte';
  import { T, useTask, useThrelte } from '@threlte/core';
  import { OrthographicCamera, Group } from 'three';
  import { acquire, type Character, type Choice, type Phase } from './core.js';
  import { arrive, dispose, lighting, loadActor } from './renderer.js';
  import type { Crop, Resting } from './crop.js';
  import { walkIn, type Entrance } from './entrance.js';
  import { idleGaze } from './gaze.js';
  import { createTrail } from './trail.js';
  import type { PathLayout, Stage, Stop } from './anchors.js';
  let {
    actor,
    stop,
    walk,
    path,
    entry,
    crop,
    entered,
    rested,
    paused,
    status,
    fail
  }: {
    actor: Character;
    stop?: Stop;
    walk: boolean;
    path?: PathLayout;
    entry?: Entrance;
    crop?: Crop;
    entered: () => void;
    rested: (value: Resting | undefined) => void;
    paused: boolean;
    status: (value: Phase) => void;
    fail: (error: unknown) => void;
  } = $props();
  const { scene, size, invalidate, renderer } = useThrelte();
  const view = new OrthographicCamera(-1, 1, 1, -1, 0.01, 50);
  view.position.set(0, 3.87, 10);
  view.lookAt(0, 1.19, 0);
  view.updateMatrixWorld();
  const lights = lighting();
  scene.add(lights);
  $effect(() => {
    const { width, height } = path?.single
      ? { width: path.single.viewport, height: path.viewport }
      : entry ?? $size;
    // With several landings, the right third of the canvas is walking room.
    view.left = -width / 2;
    view.right = width / 2;
    view.bottom = -height / 2;
    view.top = height / 2;
    const artWidth = path?.single ? path.single.width * 0.55 : width * 2 / 3;
    view.zoom = path && !path.single
      ? path.height / 2.95
      : Math.min(artWidth / 3.5, (path?.height ?? height) / 2.95) || 1;
    view.position.x = path ? 0 : width / (6 * view.zoom);
    view.updateMatrixWorld();
    if (entry && !path?.single) {
      view.setViewOffset(width, height, -entry.left, path ? 0 : -entry.top,
        entry.viewportWidth, entry.viewportHeight);
    } else if (crop) {
      view.setViewOffset(width, height, crop.left, crop.top, crop.width, crop.height);
    } else {
      view.clearViewOffset();
    }
    invalidate();
  });
  const drawWidth = $derived(path?.single && (crop?.width ?? path.single.viewport));
  const drawHeight = $derived(path?.single && (crop?.height ?? path.viewport));
  $effect(() => {
    if (!drawWidth || !drawHeight) return;
    // Threlte resizes one frame late, which cuts off the character for that frame.
    renderer.setSize(drawWidth, drawHeight);
    renderer.render(scene, view);
  });
  let rig = $state.raw<Awaited<ReturnType<typeof loadActor>>>();
  let entrance: ReturnType<typeof walkIn> | undefined;
  let resume: Pick<ReturnType<typeof walkIn>, 'page' | 'point'> | undefined;
  let runtime: ReturnType<typeof arrive> | undefined;
  let trail: ReturnType<typeof createTrail> | undefined;
  const route = $derived(path?.stops);
  const standalone = $derived(route ? undefined : stop);
  let moving = $state(false);
  let gaze: ReturnType<typeof idleGaze>;
  let idle = false;
  let mouse: { x: number; y: number } | undefined;
  function pointerTarget() {
    if (!mouse) return;
    const bounds = renderer.domElement.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    return {
      x: 2 * (mouse.x - bounds.left) / bounds.width - 1,
      y: 1 - 2 * (mouse.y - bounds.top) / bounds.height
    };
  }
  function report(phase: Phase) {
    idle = phase === 'idle' || phase === 'waiting';
    status(phase);
  }

  $effect(() => {
    const controller = new AbortController();
    const canvas = renderer.domElement;
    const { signal } = controller;
    window.addEventListener('pointermove', (event) => {
      mouse = event.pointerType === 'mouse' ? { x: event.clientX, y: event.clientY } : undefined;
    }, { signal, passive: true });
    const clearMouse = () => { mouse = undefined; };
    document.documentElement.addEventListener('pointerleave', clearMouse, { signal });
    window.addEventListener('blur', clearMouse, { signal });
    canvas.addEventListener('webglcontextlost', () => fail(Error('The browser dropped the WebGL context.')), { signal });
    let owned: typeof rig;
    loadActor(actor, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return dispose(result.body);
        rig = owned = result;
      })
      .catch((error) => {
        if (!controller.signal.aborted) fail(error);
      });
    return () => {
      controller.abort();
      owned?.mixer.stopAllAction();
      if (owned) dispose(owned.body);
      rig = undefined;
    };
  });
  $effect(() => {
    const here = standalone;
    const stops = route;
    const model = rig;
    if (!model || (!here && !stops)) return;
    gaze = idleGaze(model.joints, view, pointerTarget);
    const controller = new AbortController();
    const { signal } = controller;
    const loaded: Stage[] = [];
    const prepare = async (entries: Stop[]) => {
      for (const entry of entries) {
        const stage = await acquire<Stage>(
          entry.create?.() ?? Promise.resolve({ root: new Group() }),
          signal,
          (item) => dispose(item.root)
        );
        if (!stage) return;
        if (signal.aborted) return dispose(stage.root);
        loaded.push(stage);
      }
      if (stops) {
        trail = createTrail(scene, view, model, actor, stops, loaded, report);
      } else if (here) {
        scene.add(model.body, loaded[0].root);
        runtime = arrive(model, actor, here, loaded[0], report, walk ? 'walk' : 'idle');
      }
      moving = true;
      invalidate();
    };
    prepare(stops ?? (here ? [here] : [])).catch((error) => {
      if (!signal.aborted) fail(error);
    });
    return () => {
      controller.abort();
      gaze?.restore();
      gaze = undefined;
      idle = false;
      if (entrance) resume = { page: entrance.page, point: entrance.point };
      entrance = undefined;
      if (!runtime && !trail) loaded.forEach((stage) => dispose(stage.root));
      runtime?.destroy();
      trail?.destroy();
      runtime = undefined;
      trail = undefined;
      rested(undefined);
      moving = false;
      invalidate();
    };
  });
  $effect(() => {
    if (path) {
      moving = moved = true;
      invalidate();
    }
  });
  export function play(choice: Choice) {
    if (entry || !(trail ?? runtime)?.action(choice)) return false;
    moving = true;
    return true;
  }
  const idleInterval = 1 / 24;
  let elapsed = 0;
  let moved = false;
  useTask(
    (delta) => {
      elapsed += delta;
      // Draw the idle clip at a lower rate, unless scrolling moved the landing.
      if (idle && !moved && elapsed < idleInterval) return;
      const dt = Math.min(elapsed, 0.1);
      elapsed = 0;
      moved = false;
      invalidate();
      gaze?.restore();
      if (entry && rig && (runtime || (trail && path))) {
        if (!entrance) {
          const point = resume?.page === entry.page ? resume.point : undefined;
          entrance = walkIn(rig, view, entry, actor.speed, point, actor.verticalSpeedMultiplier);
          resume = undefined;
          report('walking');
        }
        const goal = trail && path
          ? trail.entryTarget(path, entrance.point.y < path.viewport / 2, entrance.point.x)
          : undefined;
        if (entrance.update(dt * (actor.walkSpeedMultiplier ?? 1), entry, goal)) return;
        entrance = undefined;
        entered();
        if (runtime) report('idle');
      }
      if (trail && path) {
        moving = trail.update(dt, path);
        rested(trail.resting);
      } else if (runtime) moving = runtime.update(dt);
      const glancing = gaze?.update(dt, idle);
      if (idle || glancing) moving = true;
    },
    { running: () => moving && !paused, autoInvalidate: false }
  );
  // Free the GPU memory now instead of at garbage collection.
  onDestroy(() => renderer.forceContextLoss());
</script>

<T is={view} makeDefault manual />
