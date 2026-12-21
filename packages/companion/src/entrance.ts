import { Vector3, type OrthographicCamera } from 'three';
import type { EntryCorner } from './core.js';
import type { loadActor } from './renderer.js';

/** The normal canvas bounds and the temporary drawing area for a page entrance. */
export interface Entrance {
  page: string | number;
  corner: Exclude<EntryCorner, 'nearest'>;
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
  entry: Entrance,
  strideSpeed: number,
  resume?: { x: number; y: number },
  verticalSpeedMultiplier = 1
) {
  const { body, mixer, blend } = rig;
  const { corner, viewportWidth: width, viewportHeight: height } = entry;
  const standing = { position: body.position.clone(), yaw: body.rotation.y };
  const size = Math.min(view.zoom * 2.95, height);
  const point = resume ?? {
    x: corner.endsWith('left') ? -size * 0.35 : width + size * 0.35,
    y: corner.startsWith('bottom') ? height - size * 0.1 : size * 0.9
  };
  const feet = new Vector3();
  const offset = new Vector3();
  let heading: number | undefined;
  blend('walk');

  function update(dt: number, layout = entry, goal = standing) {
    // Keep the last rendered feet in viewport pixels. The station and even
    // the walker's parent can move by a whole screen between frames.
    body.position.copy(goal.position);
    body.getWorldPosition(feet).project(view);
    const targetX = (feet.x + 1) * layout.viewportWidth / 2;
    const targetY = (1 - feet.y) * layout.viewportHeight / 2;
    const dx = targetX - point.x;
    const dy = targetY - point.y;
    // A vertical screen pixel takes more of a stride than a horizontal pixel.
    const distance = Math.hypot(dx, dy / verticalSpeedMultiplier);
    const speed = strideSpeed * view.zoom;
    const step = speed * dt;
    // Advance by the actor's own travel, excluding scroll and target motion.
    mixer.update(Math.min(step, distance) / (view.zoom * strideSpeed));
    if (distance <= step) {
      body.rotation.y = goal.yaw;
      blend('idle');
      return false;
    }
    point.x += dx * step / distance;
    point.y += dy * step / distance;
    offset.set(point.x - targetX, targetY - point.y, 0)
      .applyQuaternion(view.quaternion).divideScalar(view.zoom);
    body.position.add(offset);

    const direction = Math.atan2(dx, dy);
    heading ??= direction;
    const turn = direction - heading;
    heading += Math.atan2(Math.sin(turn), Math.cos(turn)) * Math.min(1, dt * 12);
    const faceProp = Math.max(0, 1 - (distance - step) / (speed * 0.22));
    const yaw = goal.yaw - heading;
    body.rotation.y = heading + Math.atan2(Math.sin(yaw), Math.cos(yaw)) * faceProp;
    return true;
  }
  return { update, point, page: entry.page };
}
