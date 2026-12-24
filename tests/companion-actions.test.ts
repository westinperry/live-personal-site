import { expect, it, vi } from 'vitest';
import { createCompanionActions } from '@westinperry/companion';

it('places the companion immediately and advances a short spawn effect on the host clock', () => {
  const walk = vi.fn(), place = vi.fn();
  const actions = createCompanionActions<number>({ walk, place });
  actions.emit('click', 20);
  expect(walk).toHaveBeenCalledWith(20);
  actions.emit('dblclick', 500);
  expect(place).toHaveBeenCalledWith(500);
  expect(actions.current).toEqual({ name: 'spawn', progress: 0 });
  expect(actions.advance(.26)?.progress).toBeCloseTo(.5);
  expect(actions.advance(.26)).toBeUndefined();
  expect(place).toHaveBeenCalledTimes(1);
  actions.emit('dblclick', 100, true);
  expect(place).toHaveBeenCalledWith(100);
  expect(actions.current).toBeUndefined();
});

it('restarts, replaces and cancels effects without replaying the previous action', () => {
  const actions = createCompanionActions({ walk: vi.fn(), place: vi.fn() });
  actions.perform('spawn', 1);
  actions.advance(.2);
  actions.perform('spawn', 2);
  expect(actions.current?.progress).toBe(0);
  actions.emit('click', 3);
  expect(actions.current).toBeUndefined();
  actions.perform('spawn', 4);
  actions.cancel();
  expect(actions.advance(.1)).toBeUndefined();
});

it('supports custom actions and event bindings local to one host', () => {
  const host = { walk: vi.fn(), place: vi.fn() };
  const a = createCompanionActions<string>(host);
  const b = createCompanionActions<string>(host);
  const wave = vi.fn();
  const remove = a.register('wave', wave, 1);
  a.bind('greet', 'wave');
  a.bind('dblclick', 'wave');
  expect(b.emit('greet', 'door')).toBe(false);
  expect(a.emit('greet', 'door')).toBe(true);
  expect(wave).toHaveBeenCalledWith('door');
  expect(a.advance(.25)).toEqual({ name: 'wave', progress: .25 });
  a.unbind('greet');
  expect(a.emit('greet', 'door')).toBe(false);
  remove();
  expect(a.current).toBeUndefined();
  expect(a.emit('dblclick', 'gate')).toBe(false);
  expect(b.emit('dblclick', 'gate')).toBe(true);
  expect(host.place).toHaveBeenCalledWith('gate');
});
