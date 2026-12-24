import { validateStationSteps, type StationEvent, type StationStep } from './station-interaction.js';
import type { Group, Object3D } from 'three';

export interface TrailStation {
  id: string;
  label: string;
  /** Fraction of the entire trail, including bends. Does not consume a crossing. */
  at?: number;
  /** Fraction of this crossing, measured in travel order. Defaults to the center. */
  fraction?: number;
  /** Interaction length in seconds. */
  duration?: number;
  /** Logical clip key from the character manifest. */
  clip?: string;
  /** Rotation toward the station in radians. */
  yaw?: number;
  gesture?: TrailGesture;
  steps?: readonly StationStep[];
  onEvent?: (event: StationEvent) => void;
}

export type TrailGesture = (
  pose: { actor: Group; joints: Record<string, Object3D>; sockets: Record<string, Object3D> },
  station: TrailStation,
  facing: number,
  progress: number
) => void;

export type TrailDestination = { d: number; station?: TrailStation; facing?: number };
type Sample = { x: number; y: number; d: number };
export type WindingPath = ReturnType<typeof createWindingPath>;
const tau = 2 * Math.PI;

// Both the pixel art and the walker use the same distance along the trail.
// A vertical step takes longer because the scene is viewed from above.
export function createWindingPath(
  width: number,
  rows: readonly number[],
  stations: readonly (TrailStation | null)[] = [],
  vertical = 1
) {
  if (!rows.length || !(width > 0) || !(vertical > 0))
    throw new RangeError('A winding path needs a crossing, positive width and positive vertical speed');
  const ids = new Set<string>();
  const crossings: (TrailStation | null)[] = [];
  for (const station of stations) {
    if (station?.at == null) crossings.push(station);
    if (!station) continue;
    if (!station.id || ids.has(station.id)) throw new Error('Trail stations need unique, nonempty IDs');
    ids.add(station.id);
    if (station.at != null && station.fraction != null)
      throw new Error('Choose either at for the trail or fraction for a crossing');
    const fraction = station.at ?? station.fraction ?? .5;
    if (!(fraction >= 0 && fraction <= 1)) throw new RangeError('Station fraction must be between 0 and 1');
    validateStationSteps(station);
  }
  const points: Sample[] = [];
  const stops: (Sample & { station: TrailStation })[] = [];
  let bend = Math.min(82, width * .1);
  for (let i = 1; i < rows.length; i++) {
    const gap = rows[i] - rows[i - 1];
    if (!(gap > 0)) throw new RangeError('Crossings must be in increasing vertical order');
    bend = Math.min(bend, gap / 2);
  }
  const amplitude = Math.min(27, width * 0.036);
  let length = 0;
  function add(x: number, y: number) {
    const prev = points.at(-1);
    if (prev) length += Math.hypot(x - prev.x, (y - prev.y) / vertical);
    points.push({ x, y, d: length });
  }
  let start = 0;
  rows.forEach((base, index) => {
    const sign = index % 2 ? -1 : 1;
    const edge = sign > 0 ? width : 0;
    const x0 = index === 0 ? Math.min(width / 4, 17) : bend;
    const x1 = width - (index === rows.length - 1 ? Math.min(width / 4, 16) : bend);
    const steps = Math.ceil((x1 - x0) / 2);
    const station = crossings[index];
    const stop = Math.round(steps * (station?.fraction ?? .5));
    if (station && index && !stop) stops.push({ ...points.at(-1)!, station });
    const wave = (u: number) => Math.sin(tau * (1.75 * u + .32 * index)) * Math.sin(Math.PI * u);
    // The preceding bend already includes the first point of the next row.
    for (let i = index === 0 ? 0 : 1; i <= steps; i++) {
      const u = i / steps;
      const x = x0 + u * (x1 - x0);
      // Level the patch under each prop, including the approach from either side.
      const flat = Math.min(1, Math.abs(i - stop) / Math.min(55, steps * .25));
      const level = station ? (1 + Math.cos(Math.PI * flat)) / 2 : 0;
      const elevation = wave(u) * (1 - level) + wave(stop / steps) * level;
      add(sign > 0 ? x : width - x, base + amplitude * elevation);
      if (!index && i === Math.round(steps * .44)) start = length;
      if (station && i === stop) stops.push({ ...points.at(-1)!, station });
    }
    if (index === rows.length - 1) return;
    const next = rows[index + 1];
    const height = next - base - 2 * bend;
    const arc = Math.ceil(bend * Math.PI / 4);
    for (let i = 1; i <= arc; i++) {
      const a = Math.PI / 2 * i / arc;
      add(edge - sign * bend * (1 - Math.sin(a)), base + bend * (1 - Math.cos(a)));
    }
    for (let y = 2; y < height; y += 2) {
      const u = y / height;
      add(edge - sign * Math.min(12, width * .009) * Math.sin(tau * u) ** 3, base + bend + y);
    }
    for (let i = height > 0 ? 0 : 1; i <= arc; i++) {
      const a = Math.PI / 2 * i / arc;
      add(edge - sign * bend * (1 - Math.cos(a)), next - bend * (1 - Math.sin(a)));
    }
  });

  function point(d: number) {
    let lo = 0, hi = points.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (points[m].d < d) lo = m;
      else hi = m;
    }
    const a = points[lo], b = points[hi];
    const t = Math.max(0, Math.min(1, (d - a.d) / (b.d - a.d)));
    const dx = b.x - a.x, dy = b.y - a.y;
    return { x: a.x + t * dx, y: a.y + t * dy, dx, dy };
  }

  for (const station of stations) {
    if (station?.at == null) continue;
    const d = station.at * length;
    const { x, y } = point(d);
    stops.push({ station, x, y, d });
  }
  stops.sort((a, b) => a.d - b.d);

  function nearest(x: number, y: number) {
    // The painted line is sampled roughly every two CSS pixels.
    let closest = points[0];
    let distance = Infinity;
    for (const p of points) {
      const squared = (x - p.x) ** 2 + (y - p.y) ** 2;
      if (squared < distance) {
        closest = p;
        distance = squared;
      }
    }
    return closest.d;
  }

  function approach(id: string, cursor: number, size: number): TrailDestination | undefined {
    const stop = stops.find(s => s.station.id === id);
    if (!stop) return;
    let facing = cursor <= stop.d ? 1 : -1;
    const gap = size * .29;
    let offset = gap;
    if (stop.station.at != null) {
      // Keep the same screen-space gap on vertical stretches and use the
      // other side if the requested approach falls beyond an endpoint.
      const spacing = (sign: number) => {
        const available = sign > 0 ? stop.d : length - stop.d;
        let distance = gap;
        // Use the actual chord, since a single approach can span a bend.
        for (let i = 0; i < 5 && distance <= available; i++) {
          const p = point(stop.d - sign * distance);
          const chord = Math.hypot(p.x - stop.x, p.y - stop.y);
          if (Math.abs(chord - gap) < .05 || !chord) break;
          distance *= gap / chord;
        }
        return distance;
      };
      offset = spacing(facing);
      if (offset > (facing > 0 ? stop.d : length - stop.d)) {
        facing *= -1;
        offset = spacing(facing);
      }
    }
    const d = Math.max(0, Math.min(length, stop.d - facing * offset));
    return { d, station: stop.station, facing };
  }

  function rest(cursor: number, size: number, top: number, bottom: number): TrailDestination | undefined {
    // The trail coordinates are at the boots. Leave room for the hat above them.
    const margin = Math.min(size * .32, Math.max(0, (bottom - top - size * .86) / 2));
    const near = top + size * .8 + margin;
    const far = bottom - size * .06 - margin;
    const y = point(cursor).y;
    if (y >= near && y <= far) return { d: cursor };
    // A winding row may enter the viewport several times. Pick the closest
    // safe spot along the path, relaxing the margin only on short screens.
    function closest(min: number, max: number) {
      let best: Sample | undefined;
      for (const p of points) {
        if (p.y < min || p.y > max) continue;
        if (!best || Math.abs(p.d - cursor) < Math.abs(best.d - cursor)) best = p;
      }
      return best;
    }
    const visible = closest(near, far) ?? closest(top + size * .8, bottom - size * .06);
    if (visible) return { d: visible.d };
  }

  return { points, stops, start, length, point, nearest, approach, rest };
}
