import { validateStation } from './station-interaction.js';
import type { TrailStation } from './winding-path.js';

export type PanePoint = { x: number; y: number };
/** `x` and `y` run from 0 to 1, measured from the pane's top left corner. */
export interface PaneStation extends TrailStation, PanePoint {
  at?: never;
  fraction?: never;
}

export type WalkingPane = ReturnType<typeof createWalkingPane>;

/** Lay out stations on an open area. Returned positions are the character's feet in CSS pixels. */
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
    validateStation(station, ids);
    const { x, y } = station;
    if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1))
      throw new RangeError(`Station "${station.id}" needs x and y between 0 and 1`);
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
