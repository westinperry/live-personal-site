import { writable } from 'svelte/store';
import type { Group, Object3D } from 'three';
import type { Choice, Point, Step, Timeline } from './core.js';

export type Stage = {
  root: Object3D;
  prop?: Object3D;
  routine?: (
    id: string,
    context: {
      actor: Group;
      markers: Record<string, number>;
      joints: Record<string, Object3D>;
      sockets: Record<string, Object3D>;
    } & NonNullable<ReturnType<Timeline['start']>>
  ) => ((step: Step, time: number) => void) | undefined;
};
export interface Stop {
  id: string;
  actions: Choice[];
  link?: { href: string; label: string };
  /** Fresh instance for each arrival. The renderer owns the returned resources. */
  create?: () => Promise<Stage>;
  approach?: Point;
  yaw?: number;
  direct?: string;
}

export function createAnchors() {
  const entries = new Map<symbol, { key: symbol; node: HTMLElement; stop: Stop }>();
  const { subscribe, set } = writable([...entries.values()]);
  return {
    subscribe,
    register(node: HTMLElement, stop: Stop) {
      const key = Symbol();
      const update = (stop: Stop) => {
        // Separate identity even when two elements use the same stop definition.
        entries.set(key, { key, node, stop: { ...stop } });
        set([...entries.values()]);
      };
      update(stop);
      return {
        update,
        destroy() {
          entries.delete(key);
          set([...entries.values()]);
        }
      };
    }
  };
}
export type Anchors = ReturnType<typeof createAnchors>;

/** Equal-sized stations in document order, aligned in one CSS column. */
export interface PathLayout {
  stops: Stop[];
  centers: number[];
  /** A lone landing keeps its original horizontal placement on a viewport-sized path. */
  single?: { left: number; width: number };
  /** No destination until a full landing is available. */
  index: number | null;
  scroll: number;
  settled: boolean;
  height: number;
  viewport: number;
}
