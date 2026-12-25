import type { Attachment } from 'svelte/attachments';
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
  /** Return a new stage on every call. The companion disposes it. */
  create?: () => Promise<Stage>;
  approach?: Point;
  yaw?: number;
  direct?: string;
}

export function createAnchors() {
  const entries = new Map<HTMLElement, { node: HTMLElement; stop: Stop }>();
  const { subscribe, set } = writable([...entries.values()]);
  return {
    subscribe,
    /** Mark an element as a landing with `{@attach anchors.register(stop)}`. */
    register: (stop: Stop): Attachment<HTMLElement> => (node) => {
      // Copy the stop so two landings can share one definition.
      entries.set(node, { node, stop: { ...stop } });
      set([...entries.values()]);
      return () => {
        entries.delete(node);
        set([...entries.values()]);
      };
    }
  };
}
export type Anchors = ReturnType<typeof createAnchors>;

/** Landings in document order, measured in CSS pixels. */
export interface PathLayout {
  stops: Stop[];
  centers: number[];
  /** Set when the page has one landing. */
  single?: { left: number; width: number; viewport: number };
  /** The landing that fits in the viewport, or null. */
  index: number | null;
  scroll: number;
  settled: boolean;
  height: number;
  viewport: number;
}
