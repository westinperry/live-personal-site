import { describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';
import { acquire, createAnchors, destination, resolveCorner, supported, Timeline } from '@westinperry/companion';
import { beach } from '../src/lib/companion/characters/beach';
import { rogue } from '../src/lib/companion/characters/rogue';
import { robot } from '../src/lib/companion/characters/robot';
import { camera, fence, friend, laptop } from '../src/lib/companion/stops';
import { camera as buildCamera } from '../src/lib/companion/props';
import { arrive } from '../packages/companion/src/renderer';
import type { PathLayout } from '../packages/companion/src/anchors';
import { restingCrop } from '../packages/companion/src/crop';
import { idleGaze } from '../packages/companion/src/gaze';
import { walkIn } from '../packages/companion/src/entrance';
import { createTrail } from '../packages/companion/src/trail';
import { AnimationMixer, Group, OrthographicCamera, Scene, Vector3 } from 'three';

const picture = camera.actions[0];

describe('companion', () => {
  it('eases the idle gaze toward the camera without changing the underlying pose', () => {
    const view = new OrthographicCamera();
    view.position.set(0, 3.87, 10);
    view.lookAt(0, 1.19, 0);
    const body = new Group();
    const neck = new Group();
    const head = new Group();
    body.add(neck);
    neck.add(head);
    body.rotation.y = -1.2;
    const gaze = idleGaze({ neck, head }, view, undefined, () => 0)!;
    const target = view.getWorldDirection(new Vector3()).negate();
    const angle = () => head.getWorldDirection(new Vector3()).angleTo(target);
    const start = angle();
    expect(gaze.update(1.75, true)).toBe(false);
    expect(angle()).toBeCloseTo(start);
    expect(gaze.update(0.25, true)).toBe(true);
    expect(angle()).toBeLessThan(start);
    expect(angle()).toBeGreaterThan(0.2);
    gaze.restore();
    expect(angle()).toBeCloseTo(start);
    expect(gaze.update(0.25, true)).toBe(false);
    expect(angle()).toBeCloseTo(0);
    gaze.restore();
    expect(gaze.update(0.2, false)).toBe(false);
    expect(angle()).toBeCloseTo(start);
    expect(idleGaze({}, view)).toBeUndefined();
  });
  it('samples the mouse once per glance and naturally looks away again', () => {
    const view = new OrthographicCamera(-5, 5, 4, -4);
    const neck = new Group();
    const head = new Group();
    new Group().add(neck);
    neck.add(head);
    const mouse = vi.fn(() => ({ x: -0.9, y: 0.5 }));
    const gaze = idleGaze({ neck, head }, view, mouse, () => 0)!;
    const tick = (frames: number) => {
      for (let i = 0; i < frames; i++) {
        gaze.restore();
        gaze.update(0.05, true);
      }
      return head.getWorldDirection(new Vector3());
    };
    expect(tick(30).x).toBeCloseTo(0);
    const look = tick(25);
    expect(look.x).toBeLessThan(-0.3);
    expect(look.y).toBeGreaterThan(0);
    expect(tick(35).x).toBeCloseTo(0);
    expect(mouse).toHaveBeenCalledTimes(1);
  });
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
  it('chooses the nearest corner by station center unless a corner is specified', () => {
    const station = { left: 350, top: 260, width: 200, height: 100 };
    const corner = () => resolveCorner('nearest', station, 800, 600);
    expect(corner()).toBe('bottom-right');
    station.top = 20;
    expect(corner()).toBe('top-right');
    station.left = 50;
    expect(corner()).toBe('top-left');
    station.top = 450;
    expect(corner()).toBe('bottom-left');
    expect(resolveCorner('top-right', station, 800, 600)).toBe('top-right');
  });
  it.each(['bottom-left', 'bottom-right', 'top-left', 'top-right'] as const)(
    'enters from the %s viewport corner and restores the original pose',
    (corner) => {
      const view = new OrthographicCamera(-150, 150, 80, -80);
      view.position.set(0, 3.87, 10);
      view.lookAt(0, 1.19, 0);
      view.zoom = 50;
      view.updateMatrixWorld();
      const entry = {
        page: 'test', corner, left: 810, top: 440, width: 300, height: 160, viewportWidth: 1280, viewportHeight: 800
      };
      view.setViewOffset(300, 160, -810, -440, 1280, 800);
      const body = new Group();
      const parent = new Group();
      parent.position.x = 0.5;
      parent.add(body);
      body.position.set(0.7, 0, 0.1);
      body.rotation.y = -0.8;
      const end = body.position.clone();
      const blend = vi.fn();
      const rig = { body, mixer: new AnimationMixer(body), blend, sockets: {}, joints: {} };
      const walk = walkIn(rig, view, entry, rogue.speed);
      expect(blend).toHaveBeenCalledWith('walk');
      expect(walk.update(0)).toBe(true);
      const start = body.getWorldPosition(new Vector3()).project(view);
      expect(corner.endsWith('left') ? start.x : -start.x).toBeLessThan(-1);
      expect(corner.startsWith('top') ? start.y : -start.y).toBeGreaterThan(0.55);
      expect(walk.update(2)).toBe(true);
      const middle = body.getWorldPosition(new Vector3()).project(view);
      expect(Math.abs(middle.x)).toBeLessThan(1);
      expect(walk.update(25)).toBe(false);
      expect(body.position).toEqual(end);
      expect(body.rotation.y).toBe(-0.8);
      expect(blend).toHaveBeenLastCalledWith('idle');
    }
  );
  it('keeps a continuous stride when scrolling moves and replaces the entrance target', () => {
    const view = new OrthographicCamera(-180, 180, 400, -400);
    view.position.set(0, 3.87, 10);
    view.lookAt(0, 1.19, 0);
    view.zoom = 50;
    view.updateMatrixWorld();
    const entry = {
      page: '/', corner: 'bottom-right', left: 820, top: 620, width: 360, height: 800,
      viewportWidth: 1280, viewportHeight: 800
    } as const;
    view.setViewOffset(360, 800, -entry.left, 0, 1280, 800);
    const body = new Group();
    const rig = { body, mixer: new AnimationMixer(body), blend: vi.fn(), sockets: {}, joints: {} };
    const stops = [camera, laptop()];
    const stages = stops.map(() => ({ root: new Group() }));
    const status = vi.fn();
    const trail = createTrail(new Scene(), view, rig, rogue, stops, stages, status);
    const path: PathLayout = {
      stops, centers: [700, 1800], viewport: 800, height: 150, index: 0, scroll: 0, settled: true
    };
    const walk = walkIn(rig, view, entry, rogue.speed);
    const screen = () => {
      const p = body.getWorldPosition(new Vector3()).project(view);
      return [(p.x + 1) * 640, (1 - p.y) * 400];
    };
    const step = (dt: number) => walk.update(dt, entry, trail.entryTarget(path, walk.point.y < 400));
    expect(step(1.8)).toBe(true);
    for (const [scroll, index] of [[300, 0], [900, null], [1600, 1]] as const) {
      const [x, y] = screen();
      const before = rig.mixer.time;
      path.scroll = scroll;
      path.index = index;
      path.centers = [700 - scroll, 1800 - scroll];
      expect(step(1 / 60)).toBe(true);
      const [nextX, nextY] = screen();
      const stride = Math.hypot(nextX - x, nextY - y);
      expect((rig.mixer.time - before) * rogue.speed * view.zoom).toBeCloseTo(stride);
      expect(stride).toBeGreaterThan(0);
      expect(stride).toBeCloseTo(rogue.speed * view.zoom / 60, 6);
      expect(Math.sign(nextY - y)).toBe(index === null ? 1 : -1);
    }
    expect(status).not.toHaveBeenCalled();
    expect(step(15)).toBe(false);
    const landed = screen();
    trail.update(0, path);
    expect(screen()).toEqual(landed);
    expect(status).toHaveBeenCalledWith('idle');
    trail.destroy();
  });
  it('shortens vertical travel without changing stride cadence', () => {
    const body = new Group();
    const rig = { body, mixer: new AnimationMixer(body), blend: vi.fn(), sockets: {}, joints: {} };
    const view = new OrthographicCamera(-180, 180, 400, -400);
    view.zoom = 50;
    const stops = [camera, laptop()];
    const actor = { ...beach, walkSpeedMultiplier: 0.5, verticalSpeedMultiplier: 0.7 };
    const stages = stops.map(() => ({ root: new Group() }));
    const trail = createTrail(new Scene(), view, rig, actor, stops, stages, vi.fn());
    const path = {
      stops, centers: [100, 680], viewport: 800, height: 150, index: 0, scroll: 0, settled: true
    };
    trail.update(0, path);
    path.index = 1;
    const position = () => body.getWorldPosition(new Vector3());
    for (let i = 0; i < 850; i++) {
      const before = position();
      const time = rig.mixer.time;
      trail.update(1 / 60, path);
      const delta = position().sub(before);
      const distance = Math.hypot(delta.x, delta.y / actor.verticalSpeedMultiplier);
      expect(distance).toBeCloseTo(actor.speed * actor.walkSpeedMultiplier / 60, 6);
      expect((rig.mixer.time - time) * beach.speed).toBeCloseTo(distance, 6);
    }
    trail.destroy();
  });
  it('scrolls with the document, enters from either edge and walks to a station or corner', () => {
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
    const layout: PathLayout = {
      stops, centers: [200, 1300], viewport: 800, index: 0, height: 150, scroll: 0, settled: true
    };
    const y = () => 400 - body.getWorldPosition(new Vector3()).y * view.zoom;
    const step = () => trail.update(1 / 60, layout);
    const scroll = (offset: number, index: number | null, settled = true) => {
      layout.scroll = offset;
      layout.centers = [200 - offset, 1300 - offset];
      layout.index = index;
      layout.settled = settled;
      step();
    };
    const rest = () => {
      for (let i = 0; i < 720; i++) if (!step()) return;
      throw Error('expected on-demand rendering to stop');
    };
    step();
    const walker = body.parent;
    scroll(220, 0);
    expect(y()).toBeCloseTo(-20); // even a partly clipped actor follows the prop
    scroll(1100, 1, false);
    expect(y()).toBeCloseTo(-900);
    expect(blend).not.toHaveBeenCalledWith('walk');
    scroll(1100, 1);
    expect(blend).toHaveBeenLastCalledWith('walk');
    expect(y()).toBeLessThan(0);
    const desk = stages[1].root.getWorldPosition(new Vector3());
    for (let i = 0; i < 90; i++) step();
    expect(y()).toBeGreaterThan(0);
    expect(y()).toBeLessThan(200);
    expect(stages[1].root.getWorldPosition(new Vector3())).toEqual(desk);
    rest();
    expect(y()).toBeCloseTo(200);
    expect(status).toHaveBeenLastCalledWith('idle');
    expect(body.parent).toBe(walker);

    scroll(400, null);
    expect(y()).toBeGreaterThan(800);
    rest();
    expect(status).toHaveBeenLastCalledWith('waiting');
    expect(y()).toBeCloseTo(713, 0);
    const parked = y();
    scroll(430, null, false);
    expect(y()).toBeCloseTo(parked - 30);
    scroll(0, 0);
    expect(y()).toBeGreaterThan(800);
    rest();
    expect(y()).toBeCloseTo(200);

    scroll(400, null);
    rest();
    expect(y()).toBeCloseTo(87, 0);
    expect(status).toHaveBeenLastCalledWith('waiting');
    expect(trail.action(picture)).toBe(false);
    scroll(900, 1);
    for (let i = 0; i < 120; i++) step();
    const before = y();
    scroll(940, 1, false);
    expect(Math.abs(y() - (before - 40))).toBeLessThan(8);
    // A reversal skips the abandoned destination and enters from below.
    scroll(0, 0);
    expect(y()).toBeGreaterThan(800);
    rest();
    expect(status).toHaveBeenLastCalledWith('idle');
    expect(y()).toBeCloseTo(200);
    trail.destroy();
    expect(scene.children).toHaveLength(0);
    expect(body.parent).toBeNull();
  });
  it('draws only the area around a resting walker, and the whole viewport otherwise', () => {
    const path: PathLayout = {
      stops: [camera], single: { left: 100, width: 360, viewport: 1280 },
      centers: [400], viewport: 800, height: 160, index: 0, scroll: 0, settled: true
    };
    const contains = (x: number, y: number, crop = restingCrop(path, 'landing')!) =>
      x > crop.left && x < crop.left + crop.width && y > crop.top && y < crop.top + crop.height;
    expect(restingCrop(path, undefined)).toBeUndefined();
    expect(contains(100, 320) && contains(460, 480)).toBe(true);
    const corner = { x: 1226, y: 708 };
    expect(restingCrop(path, corner)).toBeUndefined();
    const away = { ...path, centers: [-300], index: null };
    expect(contains(corner.x, corner.y, restingCrop(away, corner))).toBe(true);
    expect(restingCrop(away, corner)!.width).toBeLessThan(400);
    expect(restingCrop({ ...path, single: undefined }, 'landing')).toBeUndefined();
  });
  it('keeps the same prop registered at two independent stops', () => {
    const anchors = createAnchors();
    const a = anchors.register(camera)({} as HTMLElement) as () => void;
    const b = anchors.register(camera)({} as HTMLElement) as () => void;
    expect(get(anchors)).toHaveLength(2);
    expect(get(anchors)[0].stop).not.toBe(get(anchors)[1].stop);
    a();
    expect(get(anchors)).toHaveLength(1);
    b();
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
    expect(supported(robot, { id: 'x', label: 'x', text: 'x', steps: [{ clip: 'constructor', duration: 1 }] })).toBe(false);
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
  it('maps all station activities for the beach rig', () => {
    for (const stop of [fence, camera, laptop(), friend])
      for (const choice of stop.actions) expect(supported(beach, choice)).toBe(true);
  });
  it('keeps the camera grip in the palm as the wrist turns', () => {
    const stage = buildCamera();
    const body = new Group();
    const right = new Group();
    body.add(right);
    const rig = { body, mixer: new AnimationMixer(body), blend: vi.fn(), sockets: { right }, joints: {} };
    const runtime = arrive(rig, beach, camera, stage, vi.fn());
    runtime.action(picture);
    runtime.update(0.8);
    const grip = stage.prop!.worldToLocal(right.getWorldPosition(new Vector3()));
    right.rotation.z = 1.2;
    runtime.update(0.1);
    const after = stage.prop!.localToWorld(grip);
    expect(after.distanceTo(right.getWorldPosition(new Vector3()))).toBeLessThan(0.001);
    runtime.destroy();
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
