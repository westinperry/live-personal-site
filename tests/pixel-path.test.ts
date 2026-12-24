import { expect, it } from 'vitest';
import { createWalkingPane, createWindingPath } from '@westinperry/companion';

const stations = [
  { id: 'fire', label: 'Fire', fraction: .64 },
  { id: 'synth', label: 'Synth', fraction: .46 },
  { id: 'camera', label: 'Camera', fraction: .39 },
  { id: 'mailbox', label: 'Mailbox', fraction: .36 }
];

for (const width of [276, 720, 1260]) {
  it('connects all four stops with the same continuous trail at ' + width + 'px', () => {
    const route = createWindingPath(width, [530, 1100, 1640, 2080], stations, .7);
    expect(route.stops.map(stop => stop.station.id)).toEqual(['fire', 'synth', 'camera', 'mailbox']);
    expect(route.start).toBeLessThan(route.stops[0].d);
    for (const [index, stop] of route.stops.entries()) {
      const point = route.point(stop.d);
      expect(point.x).toBeCloseTo(stop.x);
      expect(point.y).toBeCloseTo(stop.y);
      expect(Math.sign(point.dx)).toEqual(index % 2 ? -1 : 1);
    }
    const steps = route.points.slice(1).map((p, i) => {
      const a = route.points[i];
      return Math.hypot(p.x - a.x, (p.y - a.y) / .7);
    });
    expect(Math.min(...steps)).toBeGreaterThan(0);
    expect(Math.max(...steps)).toBeLessThan(4);
    expect(steps.reduce((sum, d) => sum + d, 0)).toBeCloseTo(route.length);
    for (const p of route.points) {
      if (p.d < 5 || p.d % 133 > 2) continue;
      const d = route.nearest(p.x, p.y);
      expect(d).toBeCloseTo(p.d);
    }
    const right = route.rest(0, 100, 690, 1380)!;
    const left = route.rest(route.length, 100, 690, 1380)!;
    expect(route.point(right.d).x).toBeGreaterThan(width * .98);
    expect(route.point(left.d).x).toBeLessThan(width * .02);
  });
}

it('approaches a clicked station from either side and ignores visible stations on scroll', () => {
  const path = createWindingPath(960, [530, 1100, 1640], stations, .7);
  const [fire, synth, camera] = path.stops;
  const fromAbove = path.approach('synth', fire.d, 100)!;
  const fromBelow = path.approach('synth', camera.d, 100)!;
  expect(fromAbove.station?.id).toBe('synth');
  expect(fromBelow.station?.id).toBe('synth');
  expect(fromAbove.d).toBeCloseTo(synth.d - 29);
  expect(fromBelow.d).toBeCloseTo(synth.d + 29);
  expect(path.approach('synth', fromAbove.d, 100)).toEqual(fromAbove);
  expect(path.rest(fromAbove.d, 100, 720, 1420)).toEqual({ d: fromAbove.d });
  expect(path.rest(fire.d, 100, 720, 1420)?.station).toBeUndefined();
  expect(path.rest(path.start, 100, 0, 350)).toBeUndefined();
});

it('enters a station-free gap from the correct edge without moving an already visible walker', () => {
  const path = createWindingPath(960, [530, 1100, 1640], stations, .7);
  const [fire, synth] = path.stops;
  const top = 650, bottom = 950;
  for (const cursor of [fire.d, synth.d]) {
    const wait = path.rest(cursor, 100, top, bottom)!;
    expect(wait.station).toBeUndefined();
    expect(wait.d).toBeGreaterThan(fire.d);
    expect(wait.d).toBeLessThan(synth.d);
    const parked = path.point(wait.d);
    expect(parked.y).toBeGreaterThanOrEqual(top + 112);
    expect(parked.y).toBeLessThanOrEqual(bottom - 38);
    expect(path.rest(wait.d, 100, top, bottom)).toEqual(wait);
    if (cursor === fire.d) expect(parked.y).toBeLessThan(top + 115);
    else expect(parked.y).toBeGreaterThan(bottom - 41);
  }
});

it('allows any number of crossings, gaps and site-defined stations', () => {
  const desk = { id: 'desk', label: 'Wave' };
  const route = createWindingPath(960, [150, 400, 650, 900, 1150, 1400], [
    ...stations.slice(0, 3), null, desk
  ]);
  expect(route.stops.map(stop => stop.station.id)).toEqual(['fire', 'synth', 'camera', 'desk']);
  expect(route.approach('desk', route.start, 100)?.station).toBe(desk);
  expect(route.approach('absent', route.start, 100)).toBeUndefined();
  expect(route.point(route.length).y).toBeCloseTo(1400);
  expect(createWindingPath(300, [200]).stops).toHaveLength(0);
});

it('keeps closely spaced rows continuous and endpoints reachable', () => {
  const first = { id: 'start', label: 'Start', fraction: 0 };
  const last = { id: 'finish', label: 'Finish', fraction: 1 };
  const route = createWindingPath(400, [160, 210], [first, last]);
  expect(route.stops.map(stop => stop.d)).toEqual([0, route.length]);
  expect(route.points.every((p, i) => !i || p.d > route.points[i - 1].d)).toBe(true);
  expect(route.approach('start', 0, 100)?.d).toBe(0);
  expect(() => createWindingPath(400, [160, 210], [first, first])).toThrow(/unique/);
});

it('places multiple stations anywhere along the full trail without consuming crossings', () => {
  const station = (at: number) => ({ id: String(at), label: 'Wave', at });
  const path = createWindingPath(600, [150, 850], [
    station(1), station(.1), stations[0], station(.5), station(0), station(.12), stations[1]
  ], .7);
  expect(path.stops.map(s => s.station.id)).toEqual(['0', '0.1', '0.12', 'fire', '0.5', 'synth', '1']);
  for (const stop of path.stops) {
    if (stop.station.at == null) continue;
    expect(stop.d).toBeCloseTo(stop.station.at * path.length);
    expect(path.point(stop.d)).toMatchObject({ x: stop.x, y: stop.y });
    const nearby = path.point(path.approach(stop.station.id, 0, 100)!.d);
    expect(Math.hypot(nearby.x - stop.x, nearby.y - stop.y)).toBeCloseTo(29, 0);
  }
  expect(path.stops[4].y).toBeGreaterThan(350);
  expect(path.stops[4].y).toBeLessThan(650);
  expect(() => createWindingPath(600, [150], [station(1.1)])).toThrow(/between/);
  expect(() => createWindingPath(600, [150], [{ ...stations[0], at: .2 }])).toThrow(/either/);
});

it('walks freely across a pane with perspective, viewport margins and responsive stations', () => {
  const stops = [{ id: 'camp', label: 'Rest', x: .7, y: .4 }, { id: 'edge', label: 'Wave', x: 0, y: 1 }];
  const pane = createWalkingPane(800, 1200, stops, 100, .5);
  expect(pane.stops[0]).toMatchObject({ x: 560, y: 480 });
  expect(createWalkingPane(500, 900, stops).stops[0]).toMatchObject({ x: 350, y: 360 });
  expect(pane.approach('camp', pane.start)).toMatchObject({ x: 531, y: 480, facing: 1 });
  expect(pane.approach('camp', pane.point(700, 800))).toMatchObject({ x: 589, y: 480, facing: -1 });
  expect(pane.approach('edge', pane.start)!.x).toBeGreaterThan(pane.stops[1].x);
  const from = pane.point(200, 100), to = pane.point(260, 140);
  expect(pane.step(from, to, 50)).toEqual({ x: 230, y: 120 });
  expect(pane.step(from, to, 120)).toEqual(to);
  expect(pane.step(from, from, 0)).toEqual(from);
  expect(pane.rest(from, 500, 900)).toEqual({ x: 200, y: 612 });
  expect(pane.rest(to, 0, 400)).toEqual(to);
  expect(pane.rest(to, 1250, 1700)).toBeUndefined();
  expect(() => createWalkingPane(400, 400, [{ ...stops[0], y: -1 }])).toThrow(/between/);
  expect(() => createWalkingPane(400, 400, [...stops, stops[0]])).toThrow(/unique/);
});
