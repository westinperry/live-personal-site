import { reach } from '$lib/companion/props';
import type { TrailGesture } from '@westinperry/companion';
import { MathUtils, Vector3 } from 'three';

const heights: Record<string, number> = { fire: .82, synth: 1.04, camera: 1.32, mailbox: 1.17 };

export const gesture: TrailGesture = (pose, { id: station, clip }, facing, progress) => {
  if (clip) return;
  const weight = MathUtils.smoothstep(Math.min(progress, 1 - progress), 0, 0.19);
  const height = heights[station];
  if (!height) return;
  // The alchemist's torso faces local -Z under a rotated parent.
  pose.joints.torso?.rotateX(-weight * (station === 'camera' ? .14 : .24));
  pose.joints.head?.rotateX(-weight * .12);
  for (const side of ['left', 'right'] as const) {
    const sign = side === 'left' ? 1 : -1;
    if (station === 'mailbox') {
      // Post with the free hand, leaving the potion in the other one.
      if (side === 'left') {
        const push = MathUtils.smoothstep(progress, .2, .36) - MathUtils.smoothstep(progress, .46, .68);
        reach(pose, side, new Vector3(facing * (.48 + .28 * push), height, .16), weight);
      }
      continue;
    }
    const wave = Math.sin(progress * Math.PI * (station === 'synth' ? 18 : 6));
    const lift = station === 'camera' ? 0 : .07 * sign * wave;
    reach(pose, side, new Vector3(facing * .67, height + lift, -facing * sign * .21), weight);
  }
};
