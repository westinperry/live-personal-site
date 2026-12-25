import {
  AnimationMixer,
  CircleGeometry,
  Group,
  HemisphereLight,
  DirectionalLight,
  LoadingManager,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  Quaternion,
  Texture,
  Vector3,
  type AnimationAction,
  type Material
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Timeline, type Character, type Choice, type Phase } from './core.js';
import type { Stage, Stop } from './anchors.js';

export function dispose(root: Object3D) {
  root.removeFromParent();
  const materials = new Set<Material>();
  root.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    node.geometry.dispose();
    if ('skeleton' in node) (node as import('three').SkinnedMesh).skeleton.dispose();
    for (const m of [node.material].flat()) materials.add(m);
  });
  for (const material of materials) {
    for (const value of Object.values(material)) {
      if (value instanceof Texture) {
        value.dispose();
        value.image?.close?.();
      }
    }
    material.dispose();
  }
}

export async function loadActor(actor: Character, signal: AbortSignal) {
  const manager = new LoadingManager();
  let unavailable: string | undefined;
  manager.onError = (url) => {
    unavailable ??= url;
  };
  if (actor.model.startsWith('blob:')) {
    // A file the visitor opened must not make requests of its own.
    manager.setURLModifier((url) => {
      if (/^(blob|data):/.test(url)) return url;
      unavailable ??= url;
      throw Error('Blocked ' + url);
    });
  }
  const loader = new GLTFLoader(manager);
  async function parse() {
    const response = await fetch(actor.model, { signal });
    if (!response.ok) throw Error(`Could not load ${actor.model} (HTTP ${response.status}).`);
    if (response.headers.get('content-type')?.startsWith('text/html'))
      throw Error(`${actor.model} returned a web page instead of a model. Check the path.`);
    const path = response.url.startsWith('blob:') ? '' : new URL('.', response.url).href;
    if (!actor.gltf) return loader.parseAsync(await response.arrayBuffer(), path);
    const [description, buffer] = await Promise.all([actor.gltf(), response.blob()]);
    signal.throwIfAborted();
    if (description.buffers.length !== 1 || description.buffers[0].byteLength !== buffer.size)
      throw Error(`${actor.model} does not match the buffer length in its glTF description.`);
    const uri = URL.createObjectURL(buffer);
    try {
      const buffers = [{ byteLength: buffer.size, uri }];
      return await loader.parseAsync(JSON.stringify({ ...description, buffers }), path);
    } finally {
      URL.revokeObjectURL(uri);
    }
  }
  const gltf = await parse();
  const model = gltf.scene;
  try {
    signal.throwIfAborted();
    if (unavailable) throw Error(`Could not load ${unavailable.slice(0, 200)}, which ${actor.model} uses.`);
    const clips = new Map(gltf.animations.map((clip) => [clip.name, clip]));
    const nodes = new Map<string, Object3D>();
    model.traverse((node) => {
      const name = node.userData.name ?? node.name;
      if (!nodes.has(name) || 'isBone' in node) nodes.set(name, node);
      if (actor.hidden?.includes(name)) node.visible = false;
    });
    function find(name: string) {
      const obj = nodes.get(name);
      if (!obj) throw Error(`${actor.model} has no node named "${name}".`);
      return obj;
    }
    const joints: Record<string, Object3D> = {};
    for (const [key, name] of Object.entries(actor.joints)) joints[key] = find(name);
    await actor.customize?.(model, joints);
    signal.throwIfAborted();
    const sockets: Record<string, Object3D> = {};
    for (const [key, value] of Object.entries(actor.sockets)) {
      const socket = (sockets[key] = new Group());
      socket.position.set(...value.offset);
      find(value.node).add(socket);
    }
    for (const [key, name] of Object.entries(actor.clips)) {
      if (clips.has(name)) continue;
      const found = [...clips.keys()].join(', ') || 'none';
      throw Error(`${actor.model} has no clip named "${name}", used for "${key}". Clips in the file: ${found}.`);
    }
    model.scale.setScalar(actor.scale);
    model.position.y = actor.floor;
    model.rotation.y = actor.yaw;
    const body = new Group();
    body.add(model);
    const mixer = new AnimationMixer(model);
    let playing: AnimationAction | undefined;
    function blend(name: string) {
      const next = mixer.clipAction(clips.get(actor.clips[name])!);
      if (next === playing) return;
      next.reset().play();
      if (name === 'walk') next.setEffectiveTimeScale(actor.walkRate ?? 1);
      if (playing) next.crossFadeFrom(playing, 0.13, false);
      playing = next;
    }
    return { body, mixer, blend, joints, sockets };
  } catch (error) {
    dispose(model);
    throw error;
  }
}

export function lighting() {
  const lights = new Group();
  const sun = new DirectionalLight(0xffebd2, 2);
  sun.position.set(3, 6, 4);
  lights.add(new HemisphereLight(0xfff9ed, 0xc5b39e, 1.85), sun);
  return lights;
}

export function addShadow(parent: Object3D, y = 0) {
  const root = new Group();
  for (let i = 0; i < 8; i++) {
    const disc = new Mesh(
      new CircleGeometry(0.41 + i * 0.049, 32),
      new MeshBasicMaterial({
        color: 0x493529,
        transparent: true,
        opacity: 0.031,
        depthWrite: false
      })
    );
    disc.rotation.x = -Math.PI / 2;
    disc.scale.y = 0.7;
    root.add(disc);
  }
  root.position.y = y;
  parent.add(root);
  return root;
}

/** Stops without a prop have an empty root and need no shadow. */
export function addPropShadow(root: Object3D) {
  if (root.children.length || root instanceof Mesh) addShadow(root, -root.position.y);
}

export function waitingPoint(actor: Character, stop: Stop, stage: Stage) {
  const point = new Vector3(...(actor.approaches?.[stop.id] ?? stop.approach ?? [0.92, 0, 0]));
  point.add(stage.root.position);
  point.x += 0.23;
  return point;
}

export function arrive(
  rig: Awaited<ReturnType<typeof loadActor>>,
  actor: Character,
  stop: Stop,
  stage: Stage,
  status: (phase: Phase) => void,
  mode: 'idle' | 'walk' | 'connected' = 'idle'
) {
  const { body, blend, mixer, sockets, joints } = rig;
  const { root, prop } = stage;
  const timeline = new Timeline();
  const shade = mode === 'connected' ? undefined : addShadow(body);
  if (mode !== 'connected') addPropShadow(root);
  const waiting = waitingPoint(actor, stop, stage);
  const target = waiting.clone();
  target.x -= 0.23;
  const yaw = stop.yaw ?? -0.4;
  const home = prop?.parent;
  const rest = prop?.clone(false);
  const restore = () => {
    if (!prop || !home || !rest) return;
    home.add(prop);
    prop.position.copy(rest.position);
    prop.quaternion.copy(rest.quaternion);
    prop.scale.copy(rest.scale);
  };
  let frame: ReturnType<NonNullable<Stage['routine']>>;
  let moving = true;
  const start = waiting.clone();
  let walking = mode === 'walk';
  let settling = 0;
  let attached = false;
  const contact = new Vector3();
  body.position.copy(waiting);
  if (walking) {
    body.position.x += 2.65;
    body.rotation.y = -Math.PI / 2;
    blend('walk');
    status('walking');
  } else {
    body.rotation.y = yaw;
    blend('idle');
    settling = 0.18;
    status('idle');
  }
  mixer.update(0);

  function finish() {
    attached = false;
    restore();
    frame = undefined;
    blend('idle');
    settling = 0.18;
    status('idle');
  }
  function action(choice: Choice) {
    if (walking || timeline.busy) return false;
    const session = timeline.start(actor, choice, false);
    if (!session) return false;
    start.copy(body.position);
    status('acting');
    moving = true;
    settling = 0;
    session.cleanup(finish);
    frame = stage.routine?.(choice.id, {
      actor: body,
      markers: actor.markers ?? {},
      joints,
      sockets,
      ...session
    });
    return true;
  }
  function update(dt: number) {
    if (walking) {
      dt *= actor.walkSpeedMultiplier ?? 1;
      const before = body.position.x;
      body.position.x = Math.max(waiting.x, before - dt * actor.speed);
      body.rotation.y = yaw + (-Math.PI / 2 - yaw) * Math.min(1, (body.position.x - waiting.x) / 0.24);
      mixer.update((before - body.position.x) / actor.speed);
      if (body.position.x === waiting.x) {
        walking = false;
        finish();
      }
    } else if (timeline.busy) {
      timeline.tick(dt, actor.markers, (step, time, elapsed, first, event) => {
        if (first) blend(step.clip);
        mixer.update(elapsed);
        if (step.clip === 'walk') body.position.lerpVectors(start, target, time / step.duration);
        frame?.(step, time);
        if (event?.attach && prop) {
          const socket = sockets[event.attach];
          prop.worldToLocal(socket.getWorldPosition(contact));
          socket.attach(prop);
          attached = true;
        }
        if (attached && prop?.parent && home) {
          const parent = prop.parent.getWorldQuaternion(new Quaternion());
          prop.quaternion.copy(parent.invert().multiply(home.getWorldQuaternion(new Quaternion())));
          // Hold the prop at its grip point as the wrist turns.
          prop.position.copy(contact).multiply(prop.scale).applyQuaternion(prop.quaternion).negate();
        }
        if (event?.restore) {
          restore();
          attached = false;
        }
      });
    } else {
      mixer.update(dt);
      settling -= dt;
      moving = settling > 0;
    }
    return moving;
  }
  function leave() {
    timeline.cancel();
    restore();
    if (shade) dispose(shade);
  }
  return {
    action,
    update,
    leave,
    destroy() {
      leave();
      dispose(root);
      body.removeFromParent();
    }
  };
}
