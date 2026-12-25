import type { StationStep } from './station-interaction.js';

export type CompanionBehavior = {
  idle: 'look' | 'still';
  scroll: 'follow' | 'stay';
  spawn: 'double-click' | 'disabled';
  autoInteract: boolean;
};

export type StationConfig = {
  id: string;
  label: string;
  kind: string;
  at: number;
  x: number;
  y: number;
  clip?: string;
  duration?: number;
  yaw?: number;
  steps?: Omit<StationStep, 'gesture'>[];
};

export type CompanionConfig = {
  version: 1;
  mode: 'trail' | 'pane';
  character: string;
  speed: number;
  path: { x: number; y: number }[];
  smoothing: number;
  stations: StationConfig[];
  behavior: CompanionBehavior;
  custom?: {
    file: string;
    clips: Record<string, string> & { idle: string; walk: string };
    scale: number;
    floor: number;
    yaw: number;
  };
};

const MAX_STATIONS = 256;
const MAX_STEPS = 64;

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function fields(value: unknown, names: string[]): value is Record<string, unknown> {
  return object(value) && Object.keys(value).every(key => names.includes(key));
}

function nonempty(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function positive(value: unknown): boolean {
  return finite(value) && value > 0;
}

function normalized(value: unknown): boolean {
  return finite(value) && value >= 0 && value <= 1;
}

function optional(value: unknown, valid: (value: unknown) => boolean): boolean {
  return value === undefined || valid(value);
}

function validate(config: unknown): asserts config is CompanionConfig {
  if (!fields(config, ['version', 'mode', 'character', 'speed', 'path', 'smoothing', 'stations', 'behavior', 'custom']) ||
      config.version !== 1 || (config.mode !== 'trail' && config.mode !== 'pane') ||
      !nonempty(config.character) || !positive(config.speed) || !normalized(config.smoothing)) {
    throw Error('Invalid companion configuration.');
  }

  if (!Array.isArray(config.path) || config.path.length < 2 || config.path.length > 512) {
    throw Error('A path needs between 2 and 512 waypoints.');
  }
  let previous: Record<string, unknown> | undefined;
  for (const point of config.path) {
    if (!fields(point, ['x', 'y']) || !normalized(point.x) || !normalized(point.y)) {
      throw Error('Path positions must be between 0 and 1.');
    }
    if (previous?.x === point.x && previous?.y === point.y) {
      throw Error('Consecutive waypoints must have different positions.');
    }
    previous = point;
  }

  const behavior = config.behavior;
  if (!fields(behavior, ['idle', 'scroll', 'spawn', 'autoInteract']) ||
      (behavior.idle !== 'look' && behavior.idle !== 'still') ||
      (behavior.scroll !== 'follow' && behavior.scroll !== 'stay') ||
      (behavior.spawn !== 'double-click' && behavior.spawn !== 'disabled') ||
      typeof behavior.autoInteract !== 'boolean') {
    throw Error('Invalid companion behavior.');
  }

  if (!Array.isArray(config.stations) || config.stations.length > MAX_STATIONS) {
    throw Error(`Expected a list of up to ${MAX_STATIONS} stations.`);
  }
  const ids = new Set<string>();
  for (const station of config.stations) {
    if (!fields(station, ['id', 'label', 'kind', 'at', 'x', 'y', 'clip', 'duration', 'yaw', 'steps']) ||
        !nonempty(station.id) || ids.has(station.id) || typeof station.label !== 'string' ||
        !nonempty(station.kind) || ![station.at, station.x, station.y].every(normalized) ||
        !optional(station.clip, nonempty) || !optional(station.duration, positive) || !optional(station.yaw, finite)) {
      throw Error('Invalid or duplicate station.');
    }
    ids.add(station.id);
    if (station.steps === undefined) continue;
    if (!Array.isArray(station.steps) || !station.steps.length || station.steps.length > MAX_STEPS) {
      throw Error(`A station sequence needs between 1 and ${MAX_STEPS} steps.`);
    }
    for (const step of station.steps) {
      if (!fields(step, ['duration', 'clip', 'yaw', 'event']) || !positive(step.duration) ||
          !optional(step.clip, nonempty) || !optional(step.yaw, finite) || !optional(step.event, nonempty)) {
        throw Error('Invalid station step.');
      }
    }
  }

  const custom = config.custom;
  if (custom === undefined && config.character !== 'Custom') return;
  if (!fields(custom, ['file', 'clips', 'scale', 'floor', 'yaw']) || !nonempty(custom.file) ||
      !object(custom.clips) || !nonempty(custom.clips.idle) || !nonempty(custom.clips.walk) ||
      Object.entries(custom.clips).some(([role, clip]) => !nonempty(role) || role in Object.prototype || !nonempty(clip)) ||
      !positive(custom.scale) || !finite(custom.floor) || !finite(custom.yaw)) {
    throw Error('Invalid custom model settings.');
  }
}

export function parseCompanionConfig(json: string): CompanionConfig {
  const config: unknown = JSON.parse(json);
  validate(config);
  return config;
}

export function stringifyCompanionConfig(config: CompanionConfig): string {
  validate(config);
  return JSON.stringify(config, null, 2);
}

export function companionLayout(config: CompanionConfig) {
  validate(config);
  const { mode, path, smoothing, speed, behavior, stations } = config;
  if (mode === 'trail') {
    return {
      mode: 'trail' as const, path, smoothing, speed, behavior,
      stations: stations.map(({ id, label, at, kind, clip, duration, yaw, steps }) =>
        ({ id, label, at, kind, clip, duration, yaw, steps }))
    };
  }
  return {
    mode: 'pane' as const, speed, behavior,
    stations: stations.map(({ id, label, x, y, kind, clip, duration, yaw, steps }) =>
      ({ id, label, x, y, kind, clip, duration, yaw, steps }))
  };
}
