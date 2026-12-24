import type { WindingPath } from '@westinperry/companion';

export function paint(canvas: HTMLCanvasElement, route: WindingPath, width: number, height: number) {
  const scale = width < 620 ? 2 : 3;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  canvas.width = Math.round((width + 64) / scale);
  canvas.height = Math.round(height / scale);
  const pixels = route.points.map(p => ({
    x: Math.round((p.x + 32) / scale), y: Math.round(p.y / scale)
  }));
  function stamp(x: number, y: number, color: string, w = 1, h = 1) {
    ctx!.fillStyle = color;
    ctx!.fillRect(x, y, w, h);
  }
  // Stamp each layer along the entire route so bends have continuous edges.
  for (const [radius, color, drop] of [
    [4, '#292238', 1], [4, '#445346', 0], [3, '#829555', 0],
    [2, '#8e5b47', 0], [2, '#d29962', -1]
  ] as const) {
    for (const {x,y} of pixels) stamp(x-radius, y-radius+drop, color, 2*radius+1, 2*radius+1);
  }
  let seed = 17;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let i = 0; i < pixels.length; i += 5) {
    const {x,y} = pixels[i];
    const p = pixels[Math.max(i - 2, 0)];
    const along = Math.abs(p.x - x) >= Math.abs(p.y - y);
    const offset = Math.floor(random() * 4) - 2;
    stamp(x + (along ? 0 : offset), y + (along ? offset : 0), random() > .5 ? '#efbf80' : '#b47a55', random() > .5 ? 1 : 2);
    const side = random() > .5 ? -1 : 1;
    const gx = along ? x : x + 4 * side;
    const gy = along ? y + 4 * side : y;
    stamp(gx, gy, random() > .4 ? '#799250' : '#abbb5c', 2);
    if (random() < .14) {
      const ax = along ? gx : gx + side;
      const ay = along ? gy + side : gy;
      stamp(ax - 2, ay - 1, '#587348', 5, 2);
      stamp(ax - 2, ay - 2, '#8eaf51', 1, 2);
      stamp(ax, ay - 3, '#a8c363', 1, 3);
      stamp(ax + 2, ay - 2, '#7b9a54', 1, 2);
      if (random() < .5) {
        stamp(ax - 1, ay - 4, random() > .5 ? '#f58089' : '#ca94ee', 3, 2);
        stamp(ax, ay - 4, '#ffec97');
      }
    }
  }
}
