import type { Character } from '@westinperry/companion';
export const robot: Character = {
  model: '/companion/models/RobotExpressive.glb',
  scale: 0.48,
  floor: 0.01,
  yaw: 0,
  speed: 1.55,
  art: '/companion/visitor.svg',
  alt: 'A hooded traveler stands in for the robot.',
  clips: {
    idle: 'Idle',
    walk: 'Walking',
    run: 'Running',
    greet: 'Wave',
    sit: 'Sitting',
    stand: 'Idle'
  },
  joints: {
    hips: 'Hips',
    head: 'Head',
    leftFoot: 'Foot.L',
    rightFoot: 'Foot.R',
    leftHand: 'Palm2.L',
    rightHand: 'Palm2.R'
  },
  sockets: {
    left: { node: 'Palm2.L', offset: [0, 0.1, 0] },
    right: { node: 'Palm2.R', offset: [0, 0.1, 0] }
  },
  approaches: { camera: [1, 0, -0.3] }
};
