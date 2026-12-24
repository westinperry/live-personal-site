import type { TrailGesture, TrailStation } from './winding-path.js';

export interface StationStep {
  duration: number;
  clip?: string;
  yaw?: number;
  gesture?: TrailGesture;
  event?: string;
}

export interface StationEvent {
  type: 'start' | 'step' | 'complete' | 'cancel';
  station: TrailStation;
  stepIndex: number;
  cue?: string;
}

export function validateStationSteps(station: TrailStation) {
  if (station.duration != null && !(Number.isFinite(station.duration) && station.duration > 0)) throw new RangeError('Station duration must be positive and finite');
  if (!station.steps) return;
  if (!station.steps.length) throw new RangeError('Station steps cannot be empty');
  for (const step of station.steps)
    if (!(Number.isFinite(step.duration) && step.duration > 0)) throw new RangeError('Station step duration must be positive and finite');
}

/** First advance starts playback. Pass zero on arrival to dispatch the first cue immediately. */
export function createStationInteraction(station: TrailStation) {
  const steps = station.steps;
  validateStationSteps(station);
  const durations = steps?.map(step => step.duration) ?? [station.duration ?? 3.6];
  let stepIndex = 0;
  let elapsed = 0;
  let ended = false;
  let started = false;
  let effective: TrailStation = steps ? { ...station, ...steps[0] } : station;
  function emit(type: StationEvent['type'], index = stepIndex, cue?: string) {
    station.onEvent?.({ type, station, stepIndex: index, ...(cue ? { cue } : {}) });
  }
  function begin() {
    if (started) return;
    started = true;
    emit('start');
    if (steps?.[0] && !ended) emit('step', 0, steps[0].event);
  }
  return {
    get station() { return station; },
    get stepIndex() { return stepIndex; },
    get progress() { return ended ? 1 : Math.min(1, elapsed / durations[stepIndex]); },
    get current() { return effective; },
    get complete() { return ended && stepIndex >= durations.length; },
    advance(dt: number) {
      if (ended) return false;
      begin();
      elapsed += Math.max(0, dt);
      while (!ended && elapsed >= durations[stepIndex]) {
        elapsed -= durations[stepIndex];
        stepIndex++;
        if (stepIndex >= durations.length) {
          ended = true;
          emit('complete', durations.length - 1);
          return false;
        }
        effective = { ...station, ...steps?.[stepIndex] };
        emit('step', stepIndex, steps?.[stepIndex]?.event);
      }
      return !ended;
    },
    cancel() {
      if (ended) return;
      ended = true;
      if (started) emit('cancel');
    }
  };
}
