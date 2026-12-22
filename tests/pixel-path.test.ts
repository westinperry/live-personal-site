import { expect, it } from 'vitest';
import { trail } from '../src/lib/pixel/path';

for (const width of [276, 720, 1260]) {
  it('connects all three stops with the same continuous trail at ' + width + 'px', () => {
    const route = trail(width, [530, 1100, 1640], .7);
    expect(route.stops.map(stop => stop.kind)).toEqual(['fire', 'synth', 'camera']);
    expect(route.start).toBeLessThan(route.stops[0].d);
    for (const [index, stop] of route.stops.entries()) {
      const point = route.point(stop.d);
      expect(point.x).toBeCloseTo(stop.x);
      expect(point.y).toBeCloseTo(stop.y);
      expect(Math.sign(point.dx)).toEqual(index === 1 ? -1 : 1);
    }
    const steps = route.points.slice(1).map((p, i) => {
      const a = route.points[i];
      return Math.hypot(p.x - a.x, (p.y - a.y) / .7);
    });
    expect(Math.min(...steps)).toBeGreaterThan(0);
    expect(Math.max(...steps)).toBeLessThan(4);
    expect(steps.reduce((sum, d) => sum + d, 0)).toBeCloseTo(route.length);
    const middle = route.visibleRange(690, 1380);
    expect(route.point(middle.from).x).toBeGreaterThan(width * .98);
    expect(route.point(middle.to).x).toBeLessThan(width * .02);
    expect(route.stops.filter(stop => middle.from < stop.d && stop.d < middle.to))
      .toEqual([route.stops[1]]);
  });
}

it('selects a fully visible station and respects the approach from each side', () => {
  const path = trail(960, [530, 1100, 1640], .7);
  const [fire, synth, camera] = path.stops;
  const fromAbove = path.destination(fire.d, 100, 700, 1400, false)!;
  const fromBelow = path.destination(camera.d, 100, 700, 1400, false)!;
  expect(fromAbove.kind).toBe('synth');
  expect(fromBelow.kind).toBe('synth');
  expect(fromAbove.d).toBeCloseTo(synth.d - 29);
  expect(fromBelow.d).toBeCloseTo(synth.d + 29);
  expect(path.destination(fromAbove.d, 100, 720, 1420, false)).toEqual(fromAbove);
  expect(path.destination(fromAbove.d, 100, 900, 1760, true)?.kind).toBe('camera');
  expect(path.destination(synth.d, 100, synth.y - 35, 1400, false)?.kind).toBeUndefined();
  expect(path.destination(path.start, 100, 0, 350, false)).toBeUndefined();
});

it('enters a station-free gap from the correct edge without moving an already visible walker', () => {
  const path = trail(960, [530, 1100, 1640], .7);
  const [fire, synth] = path.stops;
  const top = 650, bottom = 950;
  for (const cursor of [fire.d, synth.d]) {
    const wait = path.destination(cursor, 100, top, bottom, false)!;
    expect(wait.kind).toBeUndefined();
    const start = path.entry(cursor, wait.d, 100, top, bottom);
    const { y } = path.point(start);
    if (cursor === fire.d) expect(y).toBeLessThan(top);
    else expect(y).toBeGreaterThan(bottom + 78);
    const parked = path.point(wait.d);
    expect(parked.y).toBeGreaterThan(top + 78);
    expect(parked.y).toBeLessThan(bottom - 8);
    expect(path.entry(wait.d, synth.d, 100, top, bottom)).toBe(wait.d);
  }
});
