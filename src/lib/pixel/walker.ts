import { lean, reach } from '$lib/companion/props';
import type { Station } from './path';
import { MathUtils, OrthographicCamera, Scene, WebGLRenderer, Vector3 } from 'three';
import { addShadow, dispose, lighting, loadActor } from '@westinperry/companion/renderer';
import { siteActor } from '$lib/companion/characters/site';

export async function createWalker(canvas: HTMLCanvasElement, signal: AbortSignal) {
  const actor = siteActor;
  const pace = actor.walkSpeedMultiplier ?? 1;
  const rig = await loadActor(actor, signal);
  const scene = new Scene();
  scene.add(rig.body, lighting());
  addShadow(rig.body);
  const view = new OrthographicCamera(-1.55, 1.55, 2.65, -0.45, 0.1, 50);
  view.position.set(0, 2.68, 10);
  view.lookAt(0, 0, 0);
  view.updateMatrixWorld();
  let renderer: WebGLRenderer | undefined;
  const destroy = () => {
    rig.mixer.stopAllAction();
    dispose(scene);
    renderer?.dispose();
  };
  if (signal.aborted) return destroy();
  signal.addEventListener('abort', destroy, { once: true });
  renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setSize(256, 256, false);
  const feet = new Vector3().project(view);
  canvas.style.top = -((1 - feet.y) * 50) + '%';
  rig.body.rotation.y = Math.PI / 2;
  const pose = { joints: rig.joints, sockets: rig.sockets, actor: rig.body };
  return {
    speed: actor.speed * pace / (view.top - view.bottom),
    draw(dx: number, dy: number, elapsed: number, walking: boolean, station: Station | undefined, progress: number) {
      rig.blend(walking ? 'walk' : 'idle');
      const facing = walking ? Math.atan2(dx, dy) : Math.sign(dx) * (station ? Math.PI / 2 : .4);
      const turn = facing - rig.body.rotation.y;
      rig.body.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * Math.min(1, elapsed * 13);
      rig.mixer.update(walking ? elapsed * pace : elapsed);
      if (station) {
        const weight = MathUtils.smoothstep(Math.min(progress, 1 - progress), 0, 0.19);
        const height = { fire: .82, synth: 1.06, camera: 1.49 }[station];
        lean(pose, weight * (station === 'camera' ? .18 : .38));
        for (const side of ['left', 'right'] as const) {
          const sign = side === 'left' ? 1 : -1;
          const wave = Math.sin(progress * Math.PI * (station === 'synth' ? 18 : 6));
          const lift = station === 'camera' ? 0 : .07 * sign * wave;
          reach(pose, side, new Vector3(Math.sign(dx) * .77, height + lift, sign * .17), weight);
        }
      }
      renderer!.render(scene, view);
    }
  };
}
