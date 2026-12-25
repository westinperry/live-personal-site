import { Group, Vector3, type OrthographicCamera, type Scene } from 'three';
import type { PathLayout, Stage, Stop } from './anchors.js';
import type { Character, Choice, Phase } from './core.js';
import type { Resting } from './crop.js';
import { addPropShadow, addShadow, arrive, dispose, waitingPoint, type loadActor } from './renderer.js';

/** Move one character between landings, or to a corner when none fits on screen. */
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
    addPropShadow(root);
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
  let dock: number | undefined;
  // Document position with several landings, viewport position with one.
  let pageY: number | undefined;
  let x = 0;
  let resting: Resting | undefined;

  function layout({ height, centers, single }: PathLayout, currentX = x) {
    const width = view.right * 2;
    const origin = single ? single.left + single.width * 0.275 : width - height * 0.84;
    const margin = height * 0.34;
    const lane = single && currentX < width / 2 ? margin : width - margin;
    stations.forEach((group, i) => place(group, origin, centers[i]));
    return { origin, lane, inset: height / 2 };
  }

  const cornerPose = { position: new Vector3(), yaw: -0.4 };
  function entryTarget(path: PathLayout, fromTop: boolean, currentX?: number) {
    const { index, centers, viewport, scroll } = path;
    const { origin, lane, inset } = layout(path, currentX);
    dock = index ?? undefined;
    if (index === null) {
      const corner = Math.min(inset + 12, viewport / 2);
      const y = fromTop ? corner : viewport - corner;
      x = lane;
      pageY = y + scroll;
      place(walker, x, y);
      return cornerPose;
    }
    pageY = centers[index] + scroll;
    x = origin + waiting[index].x * view.zoom;
    place(walker, origin, centers[index]);
    return { position: waiting[index], yaw: stops[index].yaw ?? -0.4 };
  }

  function update(dt: number, path: PathLayout) {
    const { index, height, centers, viewport, scroll, settled } = path;
    const { origin, lane, inset } = layout(path);

    if (pageY === undefined) {
      // Start at the visible landing, or walk in from the closer edge of the screen.
      if (index !== null) {
        dock = index;
        pageY = centers[index] + scroll;
      } else {
        const above = centers.filter((y) => y < viewport / 2).at(-1);
        const below = centers.find((y) => y >= viewport / 2);
        const fromTop = above !== undefined && (below === undefined || -above <= below - viewport);
        pageY = scroll + (fromTop ? -inset : viewport + inset);
        x = lane;
      }
    }
    if (dock !== undefined && dock !== index) {
      local?.leave();
      local = undefined;
      dock = resting = undefined;
    }

    if (dock === undefined) {
      let y = pageY - scroll;
      const outside = y <= -inset || y >= viewport + inset;
      const show = () => place(walker, x - body.position.x * view.zoom, y);
      if (!path.single && !settled && (outside || index === null)) {
        // Wait until scrolling stops before choosing where to walk.
        show();
        status('arriving');
        return false;
      }
      if (outside) {
        // Skip the offscreen distance and walk in from the edge.
        y = y < 0 ? -inset : viewport + inset;
        x = lane;
      }
      const corner = Math.min(inset + 12, viewport / 2);
      const nearest = y < viewport / 2 ? corner : viewport - corner;
      const goal = index === null ? nearest : centers[index];
      const dy = goal - y;
      const target =
        index !== null && (path.single || Math.abs(dy) < height * 0.22)
          ? origin + waiting[index].x * view.zoom
          : lane;
      const dx = target - x;
      const distance = Math.hypot(dx, dy / (actor.verticalSpeedMultiplier ?? 1));
      if (distance > 0.5) {
        resting = undefined;
        status('walking');
        dt *= actor.walkSpeedMultiplier ?? 1;
        const speed = actor.speed * view.zoom;
        const step = Math.min(1, speed * dt / distance);
        x += dx * step;
        y += dy * step;
        pageY = y + scroll;
        const turn = Math.atan2(dx, dy) - body.rotation.y;
        body.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * Math.min(1, dt * 12);
        blend('walk');
        mixer.update((distance * step) / (view.zoom * actor.speed));
        show();
        return true;
      }
      if (index === null) {
        if (!resting) {
          resting = { x, y };
          blend('idle');
          body.rotation.y = -0.4;
        }
        status('waiting');
        mixer.update(dt);
        show();
        return false;
      }
      dock = index;
    }

    resting = 'landing';
    pageY = centers[dock] + scroll;
    place(walker, origin, centers[dock]);
    local ??= arrive(rig, actor, stops[dock], stages[dock], status, 'connected');
    const moving = local.update(dt);
    x = origin + body.position.x * view.zoom;
    return moving;
  }

  return {
    entryTarget,
    update,
    get resting() { return resting; },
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
