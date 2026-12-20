import { describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';
import { acquire, createAnchors, destination, supported, Timeline } from '@westinperry/companion';
import { rogue } from '../src/lib/companion/characters/rogue';
import { robot } from '../src/lib/companion/characters/robot';
import { camera, laptop } from '../src/lib/companion/stops';
import { camera as buildCamera } from '../src/lib/companion/props';
import { arrive } from '../packages/companion/src/renderer';
import { createTrail } from '../packages/companion/src/trail';
import { AnimationMixer, Group, OrthographicCamera, Scene, Vector3 } from 'three';

const picture = camera.actions[0];

describe('companion', () => {
  it('breaks ties in document order and reaches short final sections', () => {
    const first = { top: 220, bottom: 340 };
    const last = { top: 540, bottom: 650 };
    expect(destination([first, last], 800, false)).toBe(first);
    expect(destination([first, last], 800, true)).toBe(last);
    expect(destination([first, last], 250, true)).toBe(first);
    expect(destination([first, last], 200, false)).toBeUndefined();
  });
  it('waits for the last visible pixel of the current station in either scroll direction', () => {
    const leaving = { top: -150, bottom: 1 };
    const entering = { top: 340, bottom: 500 };
    expect(destination([leaving, entering], 800, true, leaving)).toBe(leaving);
    leaving.bottom = 0;
    expect(destination([leaving, entering], 800, false, leaving)).toBe(entering);
    leaving.top = 799;
    leaving.bottom = 950;
    expect(destination([entering, leaving], 800, false, leaving)).toBe(leaving);
    leaving.top = 800;
    expect(destination([entering, leaving], 800, false, leaving)).toBe(entering);
    expect(destination([leaving], 800, false, leaving)).toBeUndefined();
  });
  it('walks the same rig between fixed props, including equal-height scroll jumps', () => {
    const scene = new Scene();
    const view = new OrthographicCamera(-180, 180, 400, -400);
    view.zoom = 50;
    const body = new Group();
    const blend = vi.fn();
    const rig = { body, mixer: new AnimationMixer(body), blend, sockets: {}, joints: {} };
    const stops = [camera, laptop()];
    const stages = [{ root: new Group() }, { root: new Group() }];
    const status = vi.fn();
    const trail = createTrail(scene, view, rig, rogue, stops, stages, status);
    const layout = { stops, centers: [200, 1300], viewport: 800, index: 0, height: 150 };
    const position = () => body.getWorldPosition(new Vector3()).multiplyScalar(view.zoom);
    const step = () => trail.update(1 / 60, layout);
    step();
    const walker = body.parent;
    const start = position();
    layout.centers = [-900, 200];
    layout.index = 1;
    step();
    expect(blend).toHaveBeenLastCalledWith('walk');
    expect(position().distanceTo(start)).toBeLessThan(5);
    const desk = stages[1].root.getWorldPosition(new Vector3());
    for (let i = 0; i < 15; i++) step();
    expect(position().x).toBeGreaterThan(start.x + 10);
    expect(stages[1].root.getWorldPosition(new Vector3())).toEqual(desk);
    for (let i = 0; i < 100; i++) step();
    expect(status).toHaveBeenLastCalledWith('idle');
    expect(body.parent).toBe(walker);

    layout.centers = [-150, 950];
    step();
    const bottom = position();
    layout.centers = [130, 1230];
    layout.index = 0;
    for (let i = 0; i < 24; i++) step();
    const halfway = position();
    expect(halfway.y).toBeGreaterThan(bottom.y + 100);
    expect(halfway.y).toBeLessThan(400 - 130);
    expect(status).toHaveBeenLastCalledWith('walking');
    // A reversal should turn the existing walk around without a jump.
    layout.centers = [-500, 600];
    layout.index = 1;
    step();
    expect(position().distanceTo(halfway)).toBeLessThan(8);
    for (let i = 0; i < 180; i++) step();
    expect(position().y).toBeCloseTo(400 - 600);
    expect(status).toHaveBeenLastCalledWith('idle');
    trail.destroy();
    expect(scene.children).toHaveLength(0);
    expect(body.parent).toBeNull();
  });
  it('keeps the same prop registered at two independent stops', () => {
    const anchors = createAnchors();
    const a = anchors.register({} as HTMLElement, camera);
    const b = anchors.register({} as HTMLElement, camera);
    expect(get(anchors)).toHaveLength(2);
    expect(get(anchors)[0].stop).not.toBe(get(anchors)[1].stop);
    a.destroy();
    expect(get(anchors)).toHaveLength(1);
    b.destroy();
    expect(get(anchors)).toHaveLength(0);
  });
  it('disposes late loads after route teardown', async () => {
    const abort = new AbortController();
    const dispose = vi.fn();
    const result = acquire(Promise.resolve(3), abort.signal, dispose);
    abort.abort();
    expect(await result).toBeUndefined();
    expect(dispose).toHaveBeenCalledWith(3);
  });
  it('handles missing animation, socket and reduced motion without starting', () => {
    expect(supported(robot, picture)).toBe(false);
    expect(supported({ ...rogue, sockets: {} }, picture)).toBe(false);
    expect(new Timeline().start(rogue, picture, true)).toBeUndefined();
    expect(laptop().actions[1].text).toContain('just yet');
  });
  it('crosses every marker and includes follow-through on a slow frame', () => {
    const timeline = new Timeline();
    const cleanup = vi.fn();
    const session = timeline.start(rogue, picture, false)!;
    session.cleanup(cleanup);
    expect(timeline.start(rogue, picture, false)).toBeUndefined();
    const events: string[] = [];
    timeline.tick(10, rogue.markers, (step, t, dt, first, event) => {
      if (event) events.push(event.marker);
      if (step.clip === 'cameraReturn' && t === step.duration) events.push('finish');
    });
    expect(events).toEqual(['grip', 'shutter', 'release', 'finish']);
    expect(session.signal.aborted).toBe(true);
    expect(cleanup).toHaveBeenCalledOnce();
  });
  it.each([0.72, 2.85])('restores a separate runtime instance on interruption at %s', (time) => {
    const stage = buildCamera();
    const other = buildCamera();
    const body = new Group();
    const right = new Group();
    body.add(right);
    const rig = {
      body,
      mixer: new AnimationMixer(body),
      blend: vi.fn(),
      sockets: { right },
      joints: {}
    };
    const scene = arrive(rig, rogue, camera, stage, vi.fn());
    scene.update(1);
    expect(scene.action(picture)).toBe(true);
    expect(scene.action(picture)).toBe(false);
    scene.update(time);
    expect(stage.prop?.parent).toBe(time < 1 ? right : stage.root);
    expect(other.prop?.parent).toBe(other.root);
    scene.destroy();
    expect(stage.prop?.parent).toBe(stage.root);
    expect(stage.prop?.position.toArray()).toEqual(other.prop?.position.toArray());
    expect(body.parent).toBeNull();
  });
});
