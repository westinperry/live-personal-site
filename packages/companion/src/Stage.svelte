<script lang="ts">
  import { T, useTask, useThrelte } from '@threlte/core';
  import { OrthographicCamera, Group } from 'three';
  import { acquire, type Character, type Choice, type Phase } from './core.js';
  import { arrive, dispose, lighting, loadActor } from './renderer.js';
  import type { Stop } from './anchors.js';
  let {
    actor,
    stop,
    walk,
    paused,
    status,
    fail
  }: {
    actor: Character;
    stop?: Stop;
    walk: boolean;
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
    const { width, height } = $size;
    // The left two thirds frame the station. The extra third is the approach.
    view.left = -width / 2;
    view.right = width / 2;
    view.bottom = -height / 2;
    view.top = height / 2;
    view.zoom = Math.min((width * 2 / 3) / 3.5, height / 2.95) || 1;
    view.position.x = width / (6 * view.zoom);
    view.updateProjectionMatrix();
    invalidate();
  });
  let rig = $state.raw<Awaited<ReturnType<typeof loadActor>>>();
  let runtime: ReturnType<typeof arrive> | undefined;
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
    const here = stop;
    const model = rig;
    if (!model || !here) return;
    const controller = new AbortController();
    acquire(here.create?.() ?? Promise.resolve({ root: new Group() }), controller.signal, (stage) =>
      dispose(stage.root)
    )
      .then((stage) => {
        if (!stage || controller.signal.aborted) {
          if (stage) dispose(stage.root);
          return;
        }
        scene.add(model.body, stage.root);
        runtime = arrive(model, actor, here, stage, status, walk);
        moving = true;
        invalidate();
      })
      .catch(() => {
        if (!controller.signal.aborted) fail();
      });
    return () => {
      controller.abort();
      runtime?.destroy();
      runtime = undefined;
      moving = false;
      invalidate();
    };
  });
  export function play(choice: Choice) {
    if (!runtime?.action(choice)) return false;
    moving = true;
    return true;
  }
  useTask(
    (delta) => {
      if (runtime) moving = runtime.update(Math.min(delta, 0.1));
    },
    { running: () => moving && !paused }
  );
</script>

<T is={view} makeDefault manual />
