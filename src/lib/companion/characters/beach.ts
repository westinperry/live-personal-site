import type { Character } from '@westinperry/companion';

export const beach: Character = {
  model: '/companion/models/Beach.bin',
  scale: 0.59,
  floor: 0,
  yaw: 0,
  // FBX forward travel × armature scale × model scale / clip duration.
  speed: (0.715653 * 4 * 0.59) / 1.033333,
  walkSpeedMultiplier: 0.756,
  verticalSpeedMultiplier: 0.7,
  art: '/companion/beach.png',
  alt: 'A beachgoer in sunglasses, an orange floral shirt, shorts and sandals.',
  // The prop routines animate the arms over the breathing pose.
  clips: {
    idle: 'Idle',
    walk: 'Walk',
    run: 'Run',
    greet: 'Talk',
    cameraPickup: 'Idle',
    cameraShoot: 'Idle',
    cameraReturn: 'Idle',
    type: 'Idle',
    juggle: 'Idle',
    crouch: 'Idle'
  },
  joints: {
    hips: 'mixamorig:Hips',
    torso: 'mixamorig:Spine',
    neck: 'mixamorig:Neck',
    head: 'mixamorig:Head',
    leftFoot: 'mixamorig:LeftFoot',
    rightFoot: 'mixamorig:RightFoot',
    leftHand: 'mixamorig:LeftHand',
    rightHand: 'mixamorig:RightHand',
    leftArm: 'mixamorig:LeftArm',
    rightArm: 'mixamorig:RightArm',
    leftElbow: 'mixamorig:LeftForeArm',
    rightElbow: 'mixamorig:RightForeArm'
  },
  sockets: {
    right: { node: 'mixamorig:RightHand', offset: [0, 0.041, 0] },
    left: { node: 'mixamorig:LeftHand', offset: [0, 0.041, 0] }
  },
  markers: { grip: 0.52, shutter: 0.75, release: 0.57, throw: 0.35, catch: 1.4 },
  approaches: { camera: [0.74, 0, -0.19], laptop: [0.8, 0, -0.04], friend: [0.98, 0, -0.08] }
};
