export type Station = 'fire' | 'synth' | 'camera';
export type Destination = { d: number; kind?: Station; facing?: number };
type Sample = { x: number; y: number; d: number };
const stations: { kind: Station; fraction: number }[] = [
  { kind: 'fire', fraction: .64 },
  { kind: 'synth', fraction: .46 },
  { kind: 'camera', fraction: .39 }
];
const tau = 2 * Math.PI;

// Both the pixel art and the walker use the same distance along the trail.
// A vertical step takes longer because the scene is viewed from above.
export function trail(width: number, rows: number[], vertical: number) {
  const points: Sample[] = [];
  const stops: (Sample & { kind: Station })[] = [];
  const bend = Math.min(82, width * 0.1);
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
    const x0 = index === 0 ? 17 : bend;
    const x1 = width - (index === rows.length - 1 ? 16 : bend);
    const steps = Math.ceil((x1 - x0) / 2);
    const station = stations[index];
    const stop = Math.round(steps * station.fraction);
    const wave = (u: number) => Math.sin(tau * (1.75 * u + .32 * index)) * Math.sin(Math.PI * u);
    // The preceding bend already includes the first point of the next row.
    for (let i = index === 0 ? 0 : 1; i <= steps; i++) {
      const u = i / steps;
      const x = x0 + u * (x1 - x0);
      // Level the patch under each prop, including the approach from either side.
      const flat = Math.min(1, Math.abs(i - stop) / Math.min(55, steps * .25));
      const level = (1 + Math.cos(Math.PI * flat)) / 2;
      const elevation = wave(u) * (1 - level) + wave(stop / steps) * level;
      add(sign > 0 ? x : width - x, base + amplitude * elevation);
      if (!index && i === Math.round(steps * .44)) start = length;
      if (i === stop) stops.push({ ...points.at(-1)!, kind: station.kind });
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
    for (let i = 0; i <= arc; i++) {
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

  function visibleRange(top: number, bottom: number) {
    // Keep a winding horizontal stretch together when a viewport edge cuts it.
    for (const row of rows) {
      if (Math.abs(top - row) < amplitude) top = row + amplitude;
      if (Math.abs(bottom - row) < amplitude) bottom = row - amplitude;
    }
    const from = points.find(p => p.y >= top)?.d ?? length;
    const to = points.findLast(p => p.y <= bottom)?.d ?? 0;
    return { from, to };
  }
  function destination(cursor: number, size: number, top: number, bottom: number, atEnd: boolean): Destination | undefined {
    const headroom = size * .78;
    const near = top + headroom;
    const far = bottom - 8;
    const focus = top <= 1 ? top : atEnd ? bottom : (top + bottom) / 2;
    let best: typeof stops[number] | undefined;
    for (const stop of stops) {
      if (stop.y < near || stop.y > far) continue;
      if (!best || Math.abs(stop.y - focus) < Math.abs(best.y - focus)) best = stop;
    }
    if (best) {
      const side = cursor <= best.d ? 1 : -1;
      return { d: best.d - side * size * .29, kind: best.kind, facing: side };
    }

    // In a gap, walk just far enough onto the visible trail to fit, then wait.
    const { from, to } = visibleRange(near, far);
    if (to <= from) return;
    const inset = Math.min(size * .18, (to - from) / 2);
    return { d: Math.max(from + inset, Math.min(to - inset, cursor)) };
  }

  function entry(cursor: number, target: number, size: number, top: number, bottom: number) {
    const { y } = point(cursor);
    // Skip only hidden distance. Start outside the edge and walk across it.
    if (y < top - 8 && cursor < target) {
      return points.findLast(p => p.d < target && p.y < top - 8)?.d ?? cursor;
    }
    if (y > bottom + size * .8 && cursor > target) {
      return points.find(p => p.d > target && p.y > bottom + size * .8)?.d ?? cursor;
    }
    return cursor;
  }

  return { points, stops, start, length, point, visibleRange, destination, entry };
}
