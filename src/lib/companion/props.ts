import {
  BoxGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  SphereGeometry,
  Vector3
} from 'three';
import type { Stage } from '@westinperry/companion';
type Routine = NonNullable<Stage['routine']>;
type Rig = Parameters<Routine>[1];

export function piece(
  parent: Object3D,
  color: number,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  round = false
) {
  const obj = new Mesh(
    round ? new SphereGeometry(0.5, 16, 12) : new BoxGeometry(),
    new MeshStandardMaterial({ color, roughness: 0.95 })
  );
  obj.scale.set(w, h, d);
  obj.position.set(x, y, z);
  parent.add(obj);
  return obj;
}
const position = (node: Object3D) => node.getWorldPosition(new Vector3());
const ease = (x: number) => {
  const v = Math.max(0, Math.min(1, x));
  return v * v * (3 - 2 * v);
};

// For a standing rig, lean from the waist over the current animated pose.
// The mixer supplies fresh joint rotations before each routine frame.
export function lean(rig: Pick<Rig, 'joints'>, angle: number) {
  rig.joints.torso?.rotateX(angle);
  rig.joints.neck?.rotateX(-angle * 0.5);
}

// Aim the arm chain in world space, preserving the shoulder and elbow lengths.
export function reach(rig: Pick<Rig, 'joints' | 'actor' | 'sockets'>, side: 'left' | 'right', target: Vector3, weight = 1) {
  const shoulder = rig.joints[side + 'Arm'];
  const elbow = rig.joints[side + 'Elbow'];
  const grip = rig.sockets[side];
  if (!shoulder || !elbow || !grip) return;
  const start = position(shoulder);
  const hand = position(grip);
  const goal = hand.clone().lerp(target, weight);
  const a = start.distanceTo(position(elbow));
  const b = position(elbow).distanceTo(hand);
  const axis = goal.clone().sub(start);
  const dist = Math.max(Math.abs(a - b) + 0.001, Math.min(a + b - 0.001, axis.length()));
  axis.normalize();
  const along = (dist * dist + a * a - b * b) / (2 * dist);
  const bend = new Vector3(side === 'left' ? 1 : -1, -1, 0).applyQuaternion(rig.actor.quaternion);
  bend.addScaledVector(axis, -bend.dot(axis)).normalize();
  const joint = start
    .clone()
    .addScaledVector(axis, along)
    .addScaledVector(bend, Math.sqrt(Math.max(0, a * a - along * along)));
  function aim(node: Object3D, end: Object3D, to: Vector3) {
    const origin = position(node);
    const q = node.parent!.getWorldQuaternion(new Quaternion()).invert();
    const direction = (v: Vector3) => v.sub(origin).normalize().applyQuaternion(q);
    node.quaternion.premultiply(
      new Quaternion().setFromUnitVectors(direction(position(end)), direction(to))
    );
  }
  aim(shoulder, elbow, joint);
  aim(elbow, grip, goal);
}

export function camera(): Stage {
  const root = new Group();
  root.position.set(-0.59, 0, 0.1);
  root.rotation.y = -0.38;
  for (let i = 0; i < 4; i++)
    piece(root, i % 2 ? 0xa17247 : 0xae8056, 0, 0.09 + i * 0.17, 0, 0.9, 0.155, 0.74);
  for (const x of [-0.38, 0.38]) piece(root, 0x805330, x, 0.35, 0.38, 0.11, 0.7, 0.07);
  piece(root, 0x996439, 0, 0.34, 0.42, 0.09, 0.87, 0.045).rotation.z = -0.77;
  const prop = new Group();
  root.add(prop);
  prop.position.set(0, 0.88, 0);
  piece(prop, 0x313733, 0, 0, 0, 0.59, 0.36, 0.28);
  piece(prop, 0xaeaa93, 0, 0.14, 0, 0.6, 0.08, 0.29);
  piece(prop, 0x252922, 0, 0.21, 0, 0.23, 0.09, 0.17);
  for (const [z, r, c] of [
    [0.19, 0.146, 0x171c1a],
    [0.26, 0.122, 0xb3b19f],
    [0.285, 0.095, 0x244355]
  ]) {
    const lens = new Mesh(
      new CylinderGeometry(r, r, 0.075, 24),
      new MeshStandardMaterial({ color: c })
    );
    lens.rotation.x = Math.PI / 2;
    lens.position.z = z;
    prop.add(lens);
  }
  return {
    root,
    prop,
    routine(id, rig) {
      if (id !== 'picture') return;
      const { grip: pickupAt, release, shutter } = rig.markers;
      const rest = prop.position.clone();
      return (step, t) => {
        if (step.clip === 'walk') return;
        const pickup = step.clip === 'cameraPickup';
        const shoot = step.clip === 'cameraShoot';
        const lift = pickup
          ? 0.28 * ease((t - pickupAt) / 0.26)
          : shoot
            ? 0.28 +
              0.72 * ease(t / 0.48) -
              0.055 * Math.exp(-(((t - shutter) * 22) ** 2)) -
              0.4 * ease((t - 0.94) / 0.34)
            : 0.6 * (1 - ease(t / release));
        const weight = pickup ? ease(t / 0.45) : shoot ? 1 : 1 - ease((t - release - 0.02) / 0.53);
        lean(rig, 0.46 * weight * (1 - lift));
        const standing = !!rig.joints.torso;
        const up = standing
          ? position(rig.joints.head).add(new Vector3(-0.28, 0.08, 0.29))
          : position(rig.actor).add(new Vector3(-0.46, 1.52, 0.23));
        const handle = standing ? new Vector3(0.18, 0.04, -0.045) : new Vector3(0.11, 0, 0.02);
        const grip = root.localToWorld(rest.clone()).add(handle).lerp(up, lift);
        reach(rig, 'right', grip, weight);
        const support = standing ? new Vector3(-0.03, -0.15, 0.18) : new Vector3(0.08, -0.13, 0.26);
        reach(rig, 'left', grip.clone().add(support), weight * lift);
      };
    }
  };
}

export function fence(): Stage {
  const root = new Group();
  root.position.set(-0.64, 0, -0.78);
  root.rotation.y = 0.12;
  for (const x of [-0.66, 0.58, 1.82]) {
    piece(root, 0x885b37, x, 0.55, 0, 0.15, 1.1, 0.16);
    piece(root, 0xb48658, x, 1.11, 0, 0.17, 0.06, 0.18);
  }
  for (const y of [0.39, 0.86]) piece(root, 0x996c44, 0.57, y, 0.09, 2.81, 0.14, 0.1);
  for (let i = 0; i < 9; i++)
    piece(
      root,
      0x757543,
      -0.68 + 0.2 * Math.sin(3 * i),
      0.12,
      0.15 + 0.06 * Math.cos(i),
      0.063,
      0.35,
      0.06,
      true
    ).rotation.z = Math.sin(i) * 0.88;
  const balls = [0xb05232, 0x738650, 0xd79b33].map((c) =>
    piece(root, c, 0, 0, 0, 0.215, 0.215, 0.215, true)
  );
  const clear = () => balls.forEach((ball) => (ball.visible = false));
  clear();
  return {
    root,
    routine(id, rig) {
      if (id !== 'juggle') return;
      rig.cleanup(clear);
      const beat = rig.markers.throw;
      const flight = rig.markers.catch - beat;
      return (step, t) => {
        const weight = ease(t / beat) * ease((step.duration - t) / beat);
        const hand = (side: number, time: number) =>
          rig.actor.localToWorld(
            new Vector3(
              side * 0.5,
              1 + 0.13 * Math.sin(((time - beat) * Math.PI) / beat + (side < 0 ? Math.PI : 0)),
              0.34
            )
          );
        reach(rig, 'right', hand(-1, t), weight);
        reach(rig, 'left', hand(1, t), weight);
        balls.forEach((ball, i) => {
          const elapsed = t - (i + 1) * beat;
          const pass = Math.max(0, Math.min(1, Math.floor(elapsed / flight)));
          const side = (pass + i) % 2 ? -1 : 1;
          const u = Math.min(1, Math.max(0, elapsed / flight - pass));
          const launch = (i + 1) * beat + pass * flight;
          const p = hand(side, launch).lerp(hand(-side, launch + flight), u);
          p.y += 0.1 + 4 * u * (1 - u) * (1.35 + i * 0.06);
          ball.visible = true;
          ball.scale.setScalar(
            0.215 * ease((elapsed + beat) / beat) * ease((2 * flight + 0.45 - elapsed) / 0.45)
          );
          ball.position.copy(root.worldToLocal(p));
        });
      };
    }
  };
}

export function laptop(): Stage {
  const root = new Group();
  root.position.set(-0.59, 0, 0.03);
  for (const x of [-0.43, 0.43])
    for (const z of [-0.45, 0.45]) piece(root, 0x78482b, x, 0.41, z, 0.12, 0.82, 0.12);
  piece(root, 0xa57546, 0, 0.815, 0, 1.12, 0.12, 1.08);
  piece(root, 0x343c39, 0, 0.91, 0, 0.86, 0.07, 0.93);
  piece(root, 0x988e7a, 0.16, 0.95, 0, 0.42, 0.02, 0.75);
  const lid = piece(root, 0x414849, -0.43, 1.25, 0, 0.066, 0.7, 0.93);
  lid.rotation.z = 0.18;
  piece(lid, 0xb8c2ad, 0.55, 0, 0, 0.02, 0.91, 0.91);
  root.rotation.y = 0.26;
  return {
    root,
    routine(id, rig) {
      if (id !== 'type') return;
      return (step, t) => {
        if (step.clip === 'walk') return;
        const weight = ease(t / 0.36) * ease((2.7 - t) / 0.34);
        lean(rig, 0.29 * weight);
        for (const sign of [-1, 1]) {
          const goal = root.localToWorld(
            new Vector3(0.29, 1.01 + sign * 0.052 * Math.sin(t * 24), sign * 0.26)
          );
          reach(rig, sign === 1 ? 'left' : 'right', goal, weight);
        }
      };
    }
  };
}
