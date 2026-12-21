import { Euler, MathUtils, Quaternion, Vector3, type OrthographicCamera, type Object3D } from 'three';

/** Briefly glance at the viewer or a snapshot of the mouse, then resume the idle pose. */
export function idleGaze(
  joints: Record<string, Object3D>,
  view: OrthographicCamera,
  pointer: () => { x: number; y: number } | undefined = () => undefined,
  random = Math.random
) {
  const { neck, head } = joints;
  if (!neck || !head) return;
  const neckPose = new Quaternion();
  const headPose = new Quaternion();
  const direction = new Vector3();
  const angles = new Euler(0, 0, 0, 'XYZ');
  const correction = new Quaternion();
  const rotation = new Quaternion();
  const parent = new Quaternion();
  let applied = false;
  let progress = 0;
  let delay = 0;
  let hold = 0;

  function restore() {
    if (!applied) return;
    neck.quaternion.copy(neckPose);
    head.quaternion.copy(headPose);
    applied = false;
  }

  function turn(bone: Object3D, amount: number) {
    bone.parent!.getWorldQuaternion(parent);
    rotation.identity().slerp(correction, amount);
    // Convert the world-space correction into this joint's local frame.
    rotation.multiply(parent).premultiply(parent.invert());
    bone.quaternion.premultiply(rotation);
  }

  function chooseTarget() {
    head.getWorldDirection(direction);
    const facing = Math.atan2(direction.x, direction.z);
    const tilt = Math.asin(MathUtils.clamp(direction.y, -1, 1));
    view.getWorldDirection(direction).negate();
    let yaw = Math.atan2(direction.x, direction.z);
    let pitch = Math.asin(direction.y);
    const mouse = random() < 0.55 ? pointer() : undefined;
    if (mouse) {
      head.getWorldPosition(direction).project(view);
      // Convert the pointer offset to scene units, limiting the neck's range.
      const dx = (mouse.x - direction.x) * view.right / view.zoom;
      const dy = (mouse.y - direction.y) * view.top / view.zoom;
      yaw += Math.atan2(dx, 4) * 0.75;
      pitch += Math.atan2(dy, Math.hypot(dx, 4)) * 0.6;
    }
    const turn = MathUtils.clamp(yaw - facing, -1.2, 1.2);
    const lift = MathUtils.clamp(pitch - tilt, -0.42, 0.42);
    correction.setFromEuler(angles.set(-lift, turn, 0));
  }

  function update(dt: number, idle: boolean) {
    if (!idle) {
      hold = 0;
      delay = 0;
    } else if (hold > 0) {
      hold = Math.max(0, hold - dt);
    } else if (!progress) {
      if (!delay) delay = 2 + random() * 3;
      delay -= dt;
      if (delay <= 0) {
        chooseTarget();
        hold = 1.25 + random() * 1.1;
        delay = 3 + random() * 5;
      }
    }
    const rate = hold > 0 ? 1 / 0.5 : idle ? -1 / 0.65 : -1 / 0.2;
    progress = MathUtils.clamp(progress + dt * rate, 0, 1);
    if (!progress) return false;
    neckPose.copy(neck.quaternion);
    headPose.copy(head.quaternion);
    applied = true;
    const weight = MathUtils.smoothstep(progress, 0, 1);
    turn(neck, weight * 0.42);
    turn(head, weight * 0.58);
    return progress < 1;
  }
  return { restore, update };
}
