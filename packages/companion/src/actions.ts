export type ActionFrame = { name: string; progress: number };

/**
 * One controller per companion. The host owns coordinates and the animation
 * clock, so actions work with DOM paths as well as 3D world positions.
 */
export function createCompanionActions<T>(host: { walk: (to: T) => void; place: (to: T) => void }) {
  const actions = new Map<string, { run: (to: T) => void; duration: number }>();
  const bindings = new Map<string, string>();
  let current: ActionFrame | undefined;
  let duration = 0;

  /** Register a command with an optional visual phase measured in seconds. */
  function register(name: string, run: (to: T) => void, seconds = 0) {
    if (actions.has(name)) throw new Error('Duplicate companion action ' + name);
    if (!Number.isFinite(seconds) || seconds < 0) throw new RangeError('Invalid action duration');
    const action = { run, duration: seconds };
    actions.set(name, action);
    return () => {
      if (actions.get(name) !== action) return;
      actions.delete(name);
      if (current?.name === name) cancel();
      for (const [event, bound] of bindings) if (bound === name) bindings.delete(event);
    };
  }

  function bind(event: string, name: string) {
    if (!actions.has(name)) throw new Error('Unknown companion action ' + name);
    bindings.set(event, name);
  }

  function cancel() {
    current = undefined;
  }

  function perform(name: string, to: T, reducedMotion = false) {
    const action = actions.get(name);
    if (!action) return false;
    duration = reducedMotion ? 0 : action.duration;
    current = duration ? { name, progress: 0 } : undefined;
    action.run(to);
    return true;
  }

  function emit(event: string, to: T, reducedMotion = false) {
    const name = bindings.get(event);
    return name !== undefined && perform(name, to, reducedMotion);
  }

  function advance(seconds: number) {
    if (!current) return;
    const progress = current.progress + seconds / duration;
    current = progress >= 1 ? undefined : { name: current.name, progress };
    return current;
  }

  register('walk', host.walk);
  register('spawn', host.place, .52);
  bind('click', 'walk');
  bind('dblclick', 'spawn');

  return {
    register, bind, unbind: (event: string) => bindings.delete(event),
    emit, perform, cancel, advance,
    get current() { return current; }
  };
}
