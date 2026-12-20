import { createAnchors, type Stop } from '@westinperry/companion';
import { dateLabel } from '../format';
import { writable } from 'svelte/store';

export const anchors = createAnchors();
export const viewing = writable(false);
export const navigationOpen = writable(false);
const step = { clip: 'walk', duration: 0.19 };
export const fence: Stop = {
  id: 'fence',
  direct: 'hi',
  yaw: -0.15,
  approach: [1, 0, 0.94],
  create: async () => (await import('./props')).fence(),
  actions: [
    {
      id: 'hi',
      label: 'Say hi',
      text: 'Hi, I’m Westin. Thanks for stopping by.',
      steps: [{ clip: 'greet', duration: 1.72 }]
    },
    {
      id: 'juggle',
      label: 'Juggle',
      text: 'One, two, three… and back in my pocket.',
      steps: [{ clip: 'juggle', duration: 4.2, events: [{ marker: 'throw' }, { marker: 'catch' }] }],
      fallback: 'I’ll leave the juggling to my traveling companion.'
    }
  ]
};
export const camera: Stop = {
  id: 'camera',
  direct: 'picture',
  yaw: -0.82,
  create: async () => (await import('./props')).camera(),
  actions: [
    {
      id: 'picture',
      label: 'Take a picture',
      text: 'Click. One for the archive.',
      fallback: 'I can’t lift this camera yet. The photos are just below.',
      steps: [
        step,
        { clip: 'cameraPickup', duration: 0.78, events: [{ marker: 'grip', attach: 'right' }] },
        { clip: 'cameraShoot', duration: 1.28, events: [{ marker: 'shutter' }] },
        { clip: 'cameraReturn', duration: 1.2, events: [{ marker: 'release', restore: true }] }
      ]
    },
    {
      id: 'photos',
      label: 'About these photos',
      text: 'A few things I’ve noticed on the road and around home.'
    }
  ]
};
export function laptop(entry?: { event_date: string | Date; title: string }): Stop {
  return {
    id: 'laptop',
    direct: 'type',
    yaw: -1.24,
    create: async () => (await import('./props')).laptop(),
    actions: [
      {
        id: 'type',
        label: 'Use the laptop',
        text: 'Making a note for the log.',
        steps: [step, { clip: 'type', duration: 2.7 }]
      },
      {
        id: 'latest',
        label: 'Latest update',
        text: entry ? dateLabel(entry.event_date) + ' · ' + entry.title : 'Nothing in the log just yet.'
      }
    ]
  };
}

// Westin can add his own Samoyed story in the About editor.
export const friend: Stop = {
  id: 'friend',
  direct: 'pet',
  yaw: -1.08,
  create: async () => (await import('./friend')).samoyed(),
  actions: [
    { id: 'meet', label: 'Meet my Samoyed', text: 'This is my Samoyed.' },
    {
      id: 'pet',
      label: 'Pet the dog',
      text: 'A little scratch behind the ears.',
      steps: [step, { clip: 'crouch', duration: 1.29 }]
    }
  ],
  link: {
    href: 'https://huggingface.co/spaces/Deus358/image-to-rigged-3d',
    label: 'How I made this character'
  }
};
