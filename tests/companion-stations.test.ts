import { expect, it, vi } from 'vitest';
import { createStationInteraction, createWalkingPane, createWindingPath, type TrailStation } from '@westinperry/companion';

function station(overrides: Partial<TrailStation> = {}): TrailStation {
  return { id: 's', label: 'Station', ...overrides };
}

it('runs steps in order, emits custom cues and preserves duration overshoot', () => {
  const events = vi.fn();
  const source = station({ onEvent: events, steps: [
    { duration: 1, clip: 'a', event: 'hello' },
    { duration: 2, yaw: 1, event: 'turn' }
  ] });
  const interaction = createStationInteraction(source);
  interaction.advance(0);
  expect(events.mock.calls.map(([event]) => [event.type, event.stepIndex, event.cue])).toEqual([
    ['start', 0, undefined], ['step', 0, 'hello']
  ]);
  expect(interaction.current.clip).toBe('a');
  interaction.advance(1.5);
  expect(interaction.stepIndex).toBe(1);
  expect(interaction.progress).toBeCloseTo(.25);
  expect(interaction.current.yaw).toBe(1);
  interaction.advance(1.5);
  expect(interaction.complete).toBe(true);
  expect(interaction.progress).toBe(1);
  expect(events.mock.calls.map(([event]) => event.type)).toEqual(['start', 'step', 'step', 'complete']);
});

it('supports a single station duration and idempotent cancellation', () => {
  const events = vi.fn();
  const interaction = createStationInteraction(station({ duration: 2, onEvent: events }));
  interaction.advance(0);
  interaction.advance(.5);
  interaction.cancel(); interaction.cancel();
  expect(events.mock.calls.map(([event]) => event.type)).toEqual(['start', 'cancel']);
});

it('rejects empty steps and invalid durations in both layouts', () => {
  const bad = { id: 's', label: 'Station', steps: [] };
  expect(() => createWindingPath(300, [50], [bad])).toThrow(/empty/);
  expect(() => createWalkingPane(300, 200, [{ ...bad, x: .5, y: .5 }])).toThrow(/empty/);
  expect(() => createWindingPath(300, [50], [station({ steps: [{ duration: Infinity }] })])).toThrow(/finite/);
  expect(() => createWalkingPane(300, 200, [{ ...bad, steps: [{ duration: 0 }], x: .5, y: .5 }])).toThrow(/finite/);
});

it('restores station defaults between steps and preserves the callback source', () => {
  const base = vi.fn(), special = vi.fn(), events = vi.fn();
  const source = station({
    clip: 'idle', yaw: .8, gesture: base, onEvent: events,
    steps: [
      { duration: .5, clip: 'wave', yaw: 0, gesture: special },
      { duration: 1 }
    ]
  });
  const interaction = createStationInteraction(source);
  interaction.advance(0);
  expect(interaction.current).toMatchObject({ clip: 'wave', yaw: 0, gesture: special });
  interaction.advance(.5);
  expect(interaction.current).toMatchObject({ clip: 'idle', yaw: .8, gesture: base });
  expect(interaction.progress).toBe(0);
  interaction.advance(2);
  interaction.cancel();
  interaction.advance(1);
  expect(events.mock.calls.every(([event]) => event.station === source)).toBe(true);
  expect(events.mock.calls.map(([event]) => event.type)).toEqual(['start', 'step', 'step', 'complete']);
});

it('keeps legacy gestures and the default duration for stations without steps', () => {
  const source = station();
  const interaction = createStationInteraction(source);
  expect(interaction.current).toBe(source);
  expect(interaction.advance(1.8)).toBe(true);
  expect(interaction.progress).toBeCloseTo(.5);
  expect(interaction.advance(1.8)).toBe(false);
  expect(interaction.complete).toBe(true);
});

it('names the station ID that appears twice', () => {
  const desk = { id: 'desk', label: 'Desk' };
  expect(() => createWindingPath(300, [50, 200], [desk, desk])).toThrow('"desk"');
  expect(() => createWalkingPane(300, 200, [{ ...desk, x: .1, y: .5 }, { ...desk, x: .9, y: .5 }])).toThrow('"desk"');
});
