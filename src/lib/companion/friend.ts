import { Group, Vector3 } from 'three';
import type { Stage } from '@westinperry/companion';
import { lean, piece, reach } from './props';

export function samoyed(): Stage {
  const root = new Group();
  root.position.set(-0.68, 0, 0.06);
  root.rotation.y = 0.64;
  const cream = 0xfff8e5,
    snow = 0xfffef7,
    dark = 0x302621;
  const fluff = (x: number, y: number, z: number, w: number, h: number, d: number) =>
    piece(root, cream, x, y, z, w, h, d, true);
  fluff(0, 0.42, -0.09, 0.79, 0.85, 0.86);
  for (const s of [-1, 1]) {
    fluff(0.25 * s, 0.24, 0.12, 0.28, 0.47, 0.29);
    fluff(0.25 * s, 0.115, 0.27, 0.29, 0.21, 0.34);
  }
  const tail = new Group();
  root.add(tail);
  tail.position.set(-0.25, 0.24, -0.3);
  for (let i = 0; i < 10; i++) {
    const a = -1.4 + i * 0.45;
    piece(
      tail,
      snow,
      -0.25 - 0.26 * Math.cos(a),
      0.33 + 0.29 * Math.sin(a),
      0,
      0.255,
      0.26,
      0.28,
      true
    );
  }
  const head = new Group();
  root.add(head);
  head.position.set(0, 0.83, 0.12);
  piece(head, snow, 0, 0, 0, 0.94, 0.81, 0.79, true);
  for (const s of [-1, 1]) {
    piece(head, cream, s * 0.31, 0.27, 0, 0.25, 0.5, 0.26, true).rotation.z = -s * 0.32;
    piece(head, 0xd29d82, s * 0.32, 0.31, 0.085, 0.115, 0.26, 0.09, true).rotation.z = -s * 0.32;
    piece(head, dark, s * 0.164, 0.045, 0.364, 0.09, 0.103, 0.085, true);
    piece(head, snow, s * 0.38, -0.095, 0.17, 0.25, 0.31, 0.28, true);
  }
  piece(head, cream, 0, -0.1, 0.345, 0.44, 0.3, 0.29, true);
  piece(head, dark, 0, -0.055, 0.49, 0.155, 0.1, 0.08, true);
  piece(head, 0xc2655b, 0, -0.205, 0.47, 0.11, 0.15, 0.04, true);
  return {
    root,
    routine(id, rig) {
      if (id !== 'pet') return;
      rig.cleanup(() => {
        head.rotation.x = tail.rotation.z = 0;
      });
      return (step, t) => {
        if (step.clip === 'walk') return;
        const weight = Math.sin((Math.PI * t) / step.duration);
        lean(rig, 0.53 * weight);
        head.rotation.x = -0.32 * weight;
        tail.rotation.z = 0.45 * Math.sin(t * 17) * weight;
        const contact = head.localToWorld(new Vector3(0.34, 0.185, 0.14 + 0.1 * Math.sin(13 * t)));
        reach(rig, 'left', contact, weight);
      };
    }
  };
}
