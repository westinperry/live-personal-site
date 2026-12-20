import type { Character } from '@westinperry/companion';

export const rogue: Character = {
  model: '/companion/models/Rogue.glb',
  scale: 1,
  floor: 0,
  yaw: 0,
  speed: 1.46,
  // Walking_A covers roughly 0.86 units per second at its native frame rate.
  walkRate: 1.7,
  art: '/companion/visitor.svg',
  alt: 'A little cowboy in a curled brown hat, red bandana and blue denim.',
  clips: {
    idle: 'Idle',
    walk: 'Walking_A',
    run: 'Running_A',
    greet: 'Cheer',
    sit: 'Sit_Chair_Down',
    seated: 'Sit_Chair_Idle',
    stand: 'Sit_Chair_StandUp',
    pickup: 'PickUp',
    interact: 'Interact',
    use: 'Use_Item',
    cameraPickup: 'Interact',
    cameraShoot: 'Use_Item',
    cameraReturn: 'Interact',
    type: 'Idle',
    juggle: 'Idle',
    crouch: 'PickUp'
  },
  customize: async (model, joints) => (await import('./cowboy')).outfit(model, joints),
  hidden: ['Rogue_Cape', 'Knife_Offhand', 'Knife', '1H_Crossbow', '2H_Crossbow', 'Throwable'],
  joints: {
    hips: 'hips',
    spine: 'spine',
    head: 'head',
    leftFoot: 'foot.l',
    rightFoot: 'foot.r',
    leftHand: 'hand.l',
    rightHand: 'hand.r',
    leftArm: 'upperarm.l',
    rightArm: 'upperarm.r',
    leftElbow: 'lowerarm.l',
    rightElbow: 'lowerarm.r'
  },
  sockets: {
    right: { node: 'handslot.r', offset: [0, 0, 0] },
    left: { node: 'handslot.l', offset: [0, 0, 0] }
  },
  markers: { grip: 0.52, shutter: 0.75, release: 0.57, throw: 0.35, catch: 1.4 },
  approaches: { camera: [0.82, 0, -0.24], laptop: [0.95, 0, -0.12], friend: [1.09, 0, -0.08] }
};
