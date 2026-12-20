import { Vector3, type OrthographicCamera } from 'three';
import type { EntryCorner } from './core.js';
import type { loadActor } from './renderer.js';

/** The normal canvas bounds and the temporary drawing area for a page entrance. */
export interface Entrance {
  corner: EntryCorner;
  left: number;
  top: number;
  width: number;
  height: number;
  viewportWidth: number;
  viewportHeight: number;
}

export function walkIn(
  rig: Awaited<ReturnType<typeof loadActor>>,
  view: OrthographicCamera,
  entry: Entrance
) {
  const { body, mixer, blend } = rig;
  const { corner, viewportWidth: width, viewportHeight: height } = entry;
  const end = body.position.clone();
  const yaw = body.rotation.y;
  const feet = body.getWorldPosition(new Vector3()).project(view);
  const targetX = (feet.x + 1) * width / 2;
  const targetY = (1 - feet.y) * height / 2;
  const size = Math.min(view.zoom * 2.95, height);
  const startX = corner.endsWith('left') ? -size * 0.35 : width + size * 0.35;
  const startY = corner.startsWith('bottom') ? height - size * 0.1 : size * 0.9;
  const dx = startX - targetX;
  const dy = startY - targetY;
  // Translate parallel to the camera plane so the prop and its shadow stay put.
  const offset = new Vector3(dx, -dy, 0).applyQuaternion(view.quaternion).divideScalar(view.zoom);
  const heading = Math.atan2(-dx, -dy);
  const turn = Math.atan2(Math.sin(yaw - heading), Math.cos(yaw - heading));
  const duration = Math.min(2.6, Math.max(0.85, Math.hypot(dx, dy) / 420));
  let elapsed = 0;
  blend('walk');

  function finish() {
    body.position.copy(end);
    body.rotation.y = yaw;
    blend('idle');
  }
  function update(dt: number) {
    elapsed += dt;
    if (elapsed >= duration) {
      finish();
      return false;
    }
    const progress = elapsed / duration;
    const faceProp = Math.max(0, (elapsed - duration + 0.22) / 0.22);
    body.rotation.y = heading + turn * faceProp;
    body.position.copy(end).addScaledVector(offset, 1 - progress);
    mixer.update(dt);
    return true;
  }
  return { update, finish };
}
