import type { Character } from '@westinperry/companion';

const scale = .94;
const speed = 1.3596;
// The in-place walk takes 1.29 seconds and each boot travels .459 units per step.
const stride = 2 * .459 * scale;

export const alchemist: Character = {
  model: '/companion/models/Alchemist.glb',
  art: '/companion/alchemist.webp',
  alt: 'A voxel alchemist in a purple pointed hat and green robes carrying a pink potion.',
  scale,
  floor: 0,
  yaw: 0,
  speed,
  walkRate: 1.29 * speed / stride,
  verticalSpeedMultiplier: .7,
  clips: {
    idle: 'idle_loop',
    walk: 'walk_loop',
    inspect: 'inspect_potion_loop'
  },
  joints: {
    hips: 'body_bone',
    torso: 'torso_bone',
    head: 'head_bone',
    leftFoot: 'leg_lower_left_bone',
    rightFoot: 'leg_lower_right_bone',
    leftArm: 'arm_upper_left_bone',
    rightArm: 'arm_upper_right_bone',
    leftElbow: 'arm_lower_left_bone',
    rightElbow: 'arm_lower_right_bone'
  },
  sockets: {
    left: { node: 'arm_lower_left_bone', offset: [0, -4.5, -1] },
    right: { node: 'arm_lower_right_bone', offset: [0, -4.5, -1] }
  }
};
