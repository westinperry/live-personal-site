import { expect, it } from 'vitest';
import { createCustomPath } from '@westinperry/companion';

const corners = [{ x: 0, y: 0 }, { x: .5, y: 1 }, { x: 1, y: 0 }];

it('uses an exact polyline and projects onto each segment', () => {
  const route = createCustomPath(100, 100, corners, [], 0, 2);
  expect(route.length).toBeCloseTo(2 * Math.hypot(50, 50));
  const distance = route.nearest(12.345, 24.69);
  expect(route.point(distance).x).toBeCloseTo(12.345);
  expect(route.point(distance).y).toBeCloseTo(24.69);
});

it('keeps the smooth curve inside the overlay and passes through every waypoint', () => {
  const waypoints = [...corners, { x: .8, y: 0 }];
  const straight = createCustomPath(100, 150, waypoints);
  const smooth = createCustomPath(100, 150, waypoints, [], 1);
  expect(smooth.length).toBeGreaterThan(straight.length);
  for (const { x, y } of waypoints) {
    expect(smooth.point(smooth.nearest(x * 100, y * 150))).toMatchObject({
      x: expect.closeTo(x * 100), y: expect.closeTo(y * 150)
    });
  }
  expect(smooth.points.every(({ x, y }) => x >= 0 && x <= 100 && y >= 0 && y <= 150)).toBe(true);
});

it('places any number of at-based stops and shares approach and rest behavior', () => {
  const stations = Array.from({ length: 5 }, (_, i) => ({ id: String(i), label: String(i), at: i / 4 }));
  const route = createCustomPath(100, 200, [{ x: .5, y: 0 }, { x: .5, y: 1 }], stations, 0, 2);
  route.stops.forEach((stop, i) => expect(stop.y).toBeCloseTo(i * 50));
  const approach = route.approach('0', 0, 100);
  expect(approach?.facing).toBe(-1);
  expect(route.point(approach!.d).y).toBeCloseTo(29);
  const rest = route.rest(0, 25, 100, 200);
  expect(route.point(rest!.d).y).toBeGreaterThanOrEqual(120);
});

it('deduplicates consecutive waypoints and rejects invalid geometry', () => {
  const route = createCustomPath(100, 100, [corners[0], ...corners], [], .5);
  expect(Number.isFinite(route.point(0).dx)).toBe(true);
  expect(route.points.every((point, i) => i === 0 || point.d > route.points[i - 1].d)).toBe(true);
  expect(() => createCustomPath(100, 100, [corners[0], corners[0]])).toThrow(RangeError);
  expect(() => createCustomPath(Infinity, 100, corners)).toThrow(RangeError);
  expect(() => createCustomPath(100, 100, corners, [], NaN)).toThrow(RangeError);
  expect(() => createCustomPath(100, 100, [corners[0], { x: 1.5, y: 0 }])).toThrow(RangeError);
});

it('limits the detail of a path that crosses a tall page hundreds of times', () => {
  const zigzag = Array.from({ length: 512 }, (_, i) => ({ x: i % 2, y: i % 2 }));
  const route = createCustomPath(1200, 9000, zigzag, [], 1);
  expect(route.points.length).toBeLessThan(70_000);
  expect(route.length).toBeGreaterThan(511 * 9000);
});
