import { Group, Vector3, type OrthographicCamera, type Scene } from 'three';
import type { PathLayout, Stage, Stop } from './anchors.js';
import type { Character, Choice, Phase } from './core.js';
import { addShadow, arrive, dispose, waitingPoint, type loadActor } from './renderer.js';

/** Keep one walker independent of the stations, including while both are offscreen. */
export function createTrail(
  scene: Scene,
  view: OrthographicCamera,
  rig: Awaited<ReturnType<typeof loadActor>>,
  actor: Character,
  stops: Stop[],
  stages: Stage[],
  status: (value: Phase) => void
) {
  const { body, mixer, blend } = rig;
  const walker = new Group();
  const shade = addShadow(body);
  walker.add(body);
  scene.add(walker);
  const stations = stages.map(({ root }) => {
    const group = new Group();
    addShadow(root, -root.position.y);
    group.add(root);
    scene.add(group);
    return group;
  });
  const waiting = stages.map((stage, i) => waitingPoint(actor, stops[i], stage));
  const up = new Vector3(0, 1, 0).applyQuaternion(view.quaternion);
  function place(group: Group, x: number, y: number) {
    group.position.copy(up).multiplyScalar((view.top - y) / view.zoom);
    group.position.x = (x - view.right) / view.zoom;
  }

  let local: ReturnType<typeof arrive> | undefined;
  let destination: number | undefined;
  let leaving = false;
  let travelling = false;
  let resting = false;
  let x = 0;
  let y = 0;

  function update(dt: number, path: PathLayout) {
    const { index, height, centers, viewport } = path;
    const width = view.right * 2;
    const origin = width - height * 0.84;
    const lane = width - height * 0.34;
    const end = origin + waiting[index].x * view.zoom;
    const inset = Math.min(height / 2, viewport / 2);
    // At the outside ends of the path the actor can leave with his prop.
    const top = index === centers.length - 1 ? -Infinity : inset;
    const bottom = index === 0 ? Infinity : viewport - inset;
    const goal = Math.max(top, Math.min(bottom, centers[index]));
    const clipped = Math.abs(centers[index] - goal);
    const visible = centers[index] > -height / 2 && centers[index] < viewport + height / 2;
    stations.forEach((group, i) => place(group, origin, centers[i]));

    // Selection changes only after the previous stop is out of view. Keep
    // the last rendered coordinates, even on a jump or mid-walk reversal.
    if (destination === undefined) {
      destination = index;
      body.position.copy(waiting[index]);
      body.rotation.y = stops[index].yaw ?? -0.4;
    } else if (destination !== index) {
      destination = index;
      leaving = Math.abs(x - lane) > 1;
      travelling = true;
    }
    if (local && (travelling || clipped > 1)) {
      local.leave();
      local = undefined;
    }

    if (travelling && visible) {
      resting = false;
      status('walking');
      // Step clear of the prop first. This also makes a walk visible if a
      // jump scroll puts both stations at exactly the same screen height.
      const dy = leaving ? 0 : goal - y;
      const target = !leaving && clipped <= 1 && Math.abs(dy) < height * 0.22 ? end : lane;
      const dx = target - x;
      const distance = Math.hypot(dx, dy);
      if (distance > 0.5) {
        const speed = Math.min(420, actor.speed * view.zoom + distance * 1.8);
        const step = Math.min(1, speed * dt / distance);
        x += dx * step;
        y += dy * step;
        const turn = Math.atan2(dx, dy) - body.rotation.y;
        body.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * Math.min(1, dt * 12);
        blend('walk');
        mixer.update(dt);
        place(walker, x - body.position.x * view.zoom, y);
        return true;
      }
      if (leaving) {
        leaving = false;
        return true;
      }
      if (clipped <= 1) travelling = false;
    }

    if (clipped > 1) {
      // Hold the cowboy in view while the station scrolls off the page.
      // In a long gap he waits here, with no idle render loop or input.
      const fraction = travelling ? 1 : Math.min(1, clipped / (height * 0.45));
      x = end + (lane - end) * fraction;
      if (visible || !travelling) y = goal;
      place(walker, x - body.position.x * view.zoom, y);
      if (!resting) {
        blend('idle');
        mixer.update(0.18);
        status('arriving');
        resting = true;
      }
      return false;
    }
    resting = false;
    y = goal;
    place(walker, origin, y);
    local ??= arrive(rig, actor, stops[index], stages[index], status, 'connected');
    const moving = local.update(dt);
    x = origin + body.position.x * view.zoom;
    return moving;
  }

  return {
    update,
    action: (choice: Choice) => local?.action(choice) ?? false,
    destroy() {
      local?.leave();
      dispose(shade);
      body.removeFromParent();
      walker.removeFromParent();
      stations.forEach(dispose);
    }
  };
}
