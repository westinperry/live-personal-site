<script lang="ts">
  import { T, useTask, useThrelte } from '@threlte/core';
  import { OrthographicCamera, Group } from 'three';
  import { acquire, type Character, type Choice, type Phase } from './core.js';
  import { arrive, dispose, lighting, loadActor } from './renderer.js';
  import { walkIn, type Entrance } from './entrance.js';
  import { createTrail } from './trail.js';
  import type { PathLayout, Stage, Stop } from './anchors.js';
  let {
    actor,
    stop,
    walk,
    path,
    entry,
    entered,
    paused,
    status,
    fail
  }: {
    actor: Character;
    stop?: Stop;
    walk: boolean;
    path?: PathLayout;
    entry?: Entrance;
    entered: () => void;
    paused: boolean;
    status: (value: Phase) => void;
    fail: () => void;
  } = $props();
  const { scene, size, invalidate, renderer } = useThrelte();
  const view = new OrthographicCamera(-1, 1, 1, -1, 0.01, 50);
  view.position.set(0, 3.15, 10);
  view.lookAt(0, 1.19, 0);
  view.updateMatrixWorld();
  const lights = lighting();
  scene.add(lights);
  $effect(() => {
    const { width, height } = entry ?? $size;
    // Standalone scenes leave an extra third on the right for the approach.
    view.left = -width / 2;
    view.right = width / 2;
    view.bottom = -height / 2;
    view.top = height / 2;
    view.zoom = (path ? path.height / 2.95 : Math.min((width * 2 / 3) / 3.5, height / 2.95)) || 1;
    view.position.x = path ? 0 : width / (6 * view.zoom);
    view.updateMatrixWorld();
    // Expand the drawing area during a page entrance, keeping the same
    // projection at the station. The connected canvas already spans its column.
    if (entry) {
      view.setViewOffset(width, height, -entry.left, path ? 0 : -entry.top,
        entry.viewportWidth, entry.viewportHeight);
    } else {
      view.clearViewOffset();
    }
    invalidate();
  });
  let rig = $state.raw<Awaited<ReturnType<typeof loadActor>>>();
  let entrance: ReturnType<typeof walkIn> | undefined;
  let resume: Pick<ReturnType<typeof walkIn>, 'page' | 'point'> | undefined;
  let runtime: ReturnType<typeof arrive> | undefined;
  let trail: ReturnType<typeof createTrail> | undefined;
  const route = $derived(path?.stops);
  const standalone = $derived(route ? undefined : stop);
  let moving = $state(false);

  $effect(() => {
    const controller = new AbortController();
    const canvas = renderer.domElement;
    canvas.addEventListener('webglcontextlost', fail, { signal: controller.signal });
    let owned: typeof rig;
    loadActor(actor, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return dispose(result.body);
        rig = owned = result;
      })
      .catch(() => {
        if (!controller.signal.aborted) fail();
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
        trail = createTrail(scene, view, model, actor, stops, loaded, status);
      } else if (here) {
        scene.add(model.body, loaded[0].root);
        runtime = arrive(model, actor, here, loaded[0], status, walk ? 'walk' : 'idle');
      }
      moving = true;
      invalidate();
    };
    prepare(stops ?? (here ? [here] : [])).catch(() => {
      if (!signal.aborted) fail();
    });
    return () => {
      controller.abort();
      if (entrance) resume = { page: entrance.page, point: entrance.point };
      entrance = undefined;
      if (!runtime && !trail) loaded.forEach((stage) => dispose(stage.root));
      runtime?.destroy();
      trail?.destroy();
      runtime = undefined;
      trail = undefined;
      moving = false;
      invalidate();
    };
  });
  $effect(() => {
    if (path) {
      moving = true;
      invalidate();
    }
  });
  export function play(choice: Choice) {
    if (entry || !(trail ?? runtime)?.action(choice)) return false;
    moving = true;
    return true;
  }
  useTask(
    (delta) => {
      const dt = Math.min(delta, 0.1);
      if (entry && rig && (runtime || (trail && path))) {
        if (!entrance) {
          const point = resume?.page === entry.page ? resume.point : undefined;
          entrance = walkIn(rig, view, entry, point);
          resume = undefined;
          status('walking');
        }
        const goal = trail && path
          ? trail.entryTarget(path, entrance.point.y < path.viewport / 2)
          : undefined;
        if (entrance.update(dt, entry, goal)) return;
        entrance = undefined;
        entered();
        if (runtime) status('idle');
      }
      if (trail && path) moving = trail.update(dt, path);
      else if (runtime) moving = runtime.update(dt);
    },
    { running: () => moving && !paused }
  );
</script>

<T is={view} makeDefault manual />
