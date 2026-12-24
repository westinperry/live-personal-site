import type { TrailStation } from './winding-path.js';

export type PanePoint = { x: number; y: number };
/** Coordinates are fractions of the pane, measured from its upper left. */
export interface PaneStation extends TrailStation, PanePoint {
  at?: never;
  fraction?: never;
}

export type WalkingPane = ReturnType<typeof createWalkingPane>;

/** Positions returned by the pane are in CSS pixels, anchored at the feet. */
export function createWalkingPane(
  width: number, height: number, stations: readonly PaneStation[] = [], size = 0, vertical = 1
) {
  if (!(width > 0 && height > 0 && size >= 0 && vertical > 0))
    throw new RangeError('Invalid pane dimensions or speed');
  const side = Math.min(width / 2, size * .29);
  const head = Math.min(height, size * .8);
  const feet = Math.max(head, height - size * .06);
  const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
  function point(x: number, y: number): PanePoint {
    return { x: clamp(x, side, width - side), y: clamp(y, head, feet) };
  }
  const ids = new Set<string>();
  const stops = stations.map(station => {
    if (!station.id || ids.has(station.id)) throw new Error('Pane stations need unique, nonempty IDs');
    ids.add(station.id);
    if (station.duration != null && !(station.duration > 0)) throw new RangeError('Station duration must be positive');
    const { x, y } = station;
    if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1))
      throw new RangeError('Pane station coordinates must be between 0 and 1');
    return { ...point(x * width, y * height), station };
  });

  function approach(id: string, cursor: PanePoint) {
    const stop = stops.find(s => s.station.id === id);
    if (!stop) return;
    let facing = cursor.x <= stop.x ? 1 : -1;
    if (stop.x < side * 2) facing = -1;
    else if (stop.x > width - 2 * side) facing = 1;
    return { ...point(stop.x - facing * side, stop.y), station: stop.station, facing };
  }

  function rest(cursor: PanePoint, top: number, bottom: number) {
    const near = Math.max(0, top) + size * .8;
    const far = Math.min(height, bottom) - size * .06;
    if (near > far) return;
    const margin = Math.min(size * .32, (far - near) / 2);
    return point(cursor.x, clamp(cursor.y, near + margin, far - margin));
  }

  function step(from: PanePoint, to: PanePoint, distance: number) {
    const dx = to.x - from.x, dy = to.y - from.y;
    const remaining = Math.hypot(dx, dy / vertical);
    if (remaining <= distance) return to;
    const ratio = distance / remaining;
    return { x: from.x + dx * ratio, y: from.y + dy * ratio };
  }

  return { width, height, stops, start: point(width / 2, size * 1.5), point, approach, rest, step };
}
