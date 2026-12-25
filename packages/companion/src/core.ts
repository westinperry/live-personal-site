import type { Group, Object3D } from 'three';

export type Point = [number, number, number];
export interface Character {
  model: string;
  /** Load the glTF JSON separately when `model` is a raw binary buffer. */
  gltf?: () => Promise<{ buffers: { byteLength: number }[] }>;
  scale: number;
  floor: number;
  yaw: number;
  speed: number;
  walkSpeedMultiplier?: number;
  verticalSpeedMultiplier?: number;
  walkRate?: number;
  art: string;
  alt: string;
  clips: Record<string, string> & { idle: string; walk: string };
  joints: Record<string, string>;
  sockets: Record<string, { node: string; offset: Point }>;
  hidden?: string[];
  customize?: (model: Group, joints: Record<string, Object3D>) => Promise<void>;
  markers?: Record<string, number>;
  approaches?: Record<string, Point>;
}

export interface Step {
  clip: string;
  duration: number;
  /** List events in time order. Each fires once. */
  events?: { marker: string; attach?: string; restore?: boolean }[];
}
export interface Choice {
  id: string;
  label: string;
  text: string;
  steps?: Step[];
  fallback?: string;
}
export type PageEntry = 'appear' | 'walk-in';
export type EntryCorner = 'nearest' | 'bottom-left' | 'bottom-right' | 'top-left' | 'top-right';
export type Phase = 'arriving' | 'walking' | 'waiting' | 'idle' | 'acting' | 'talking' | 'suspended';

export function resolveCorner(
  corner: EntryCorner,
  station: Pick<DOMRectReadOnly, 'left' | 'top' | 'width' | 'height'>,
  width: number,
  height: number
): Exclude<EntryCorner, 'nearest'> {
  if (corner !== 'nearest') return corner;
  const left = station.left + station.width / 2 < width / 2;
  const top = station.top + station.height / 2 < height / 2;
  return top ? (left ? 'top-left' : 'top-right') : (left ? 'bottom-left' : 'bottom-right');
}

export function supported(actor: Character, choice: Choice) {
  return (
    choice.steps?.every(
      (step) =>
        Object.hasOwn(actor.clips, step.clip) &&
        step.duration > 0 &&
        step.events?.every((event) => {
          const time = actor.markers?.[event.marker];
          return (
            time != null &&
            time >= 0 &&
            time <= step.duration &&
            (!event.attach || Object.hasOwn(actor.sockets, event.attach))
          );
        }) !== false
    ) ?? true
  );
}

export function destination<T extends { top: number; bottom: number }>(
  spots: T[],
  height: number,
  end: boolean,
  current?: T
) {
  const visible = spots.filter((s) => s.bottom > 0 && s.top < height);
  // Keep the current landing until it leaves the viewport.
  if (current && visible.includes(current)) return current;
  if (end) return visible.at(-1);
  const distance = (s: T) =>
    Math.max(s.top - Math.round(height * 0.55), Math.round(height * 0.55) - s.bottom, 0);
  return visible.sort((a, b) => distance(a) - distance(b))[0];
}

/** Runs the steps of one action and fires its markers in order, even on slow frames. */
export class Timeline {
  private queue: Step[] = [];
  private time = 0;
  private index = 0;
  private abort?: AbortController;
  private cleanups: (() => void)[] = [];
  get busy() {
    return !!this.abort;
  }
  start(actor: Character, choice: Choice, reduced: boolean) {
    if (this.busy || reduced || !choice.steps?.length || !supported(actor, choice)) return;
    this.queue = choice.steps;
    const controller = (this.abort = new AbortController());
    return {
      signal: controller.signal,
      cleanup: (fn: () => void) => {
        if (controller.signal.aborted) fn();
        else this.cleanups.push(fn);
      }
    };
  }
  tick(
    delta: number,
    markers: Character['markers'],
    visit: (
      step: Step,
      time: number,
      dt: number,
      first: boolean,
      event?: NonNullable<Step['events']>[number]
    ) => void
  ) {
    while (this.busy && delta > 0) {
      const step = this.queue[this.index];
      const end = Math.min(step.duration, this.time + delta);
      let first = this.time === 0;
      for (const event of step.events ?? []) {
        const at = markers![event.marker];
        if ((at > this.time || (first && at === 0)) && at <= end) {
          visit(step, at, at - this.time, first, event);
          delta -= at - this.time;
          this.time = at;
          first = false;
        }
      }
      if (end > this.time) visit(step, end, end - this.time, first);
      delta -= end - this.time;
      this.time = end;
      if (end < step.duration) break;
      this.time = 0;
      if (++this.index === this.queue.length) this.cancel();
    }
  }
  cancel() {
    this.abort?.abort();
    this.abort = undefined;
    this.time = this.index = 0;
    this.queue = [];
    for (const fn of this.cleanups.splice(0).reverse()) fn();
  }
}

/** Await a resource, or dispose it if the signal aborted in the meantime. */
export async function acquire<T>(pending: Promise<T>, signal: AbortSignal, dispose: (item: T) => void) {
  const result = await pending;
  if (!signal.aborted) return result;
  dispose(result);
}
