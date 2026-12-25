import type { Matrix4 } from 'three';
import type { Character } from './core.js';
import type { CompanionConfig } from './config.js';

type Node = {
  mesh?: number;
  children?: number[];
  matrix?: number[];
  translation?: [number, number, number];
  rotation?: [number, number, number, number];
  scale?: [number, number, number];
};

type Document = {
  asset?: { version?: string };
  buffers?: { uri?: string; byteLength: number }[];
  images?: { uri?: string }[];
  animations?: { name?: string; channels?: unknown[] }[];
  accessors?: { min?: number[]; max?: number[]; type?: string }[];
  meshes?: { primitives: { attributes: { POSITION?: number } }[] }[];
  nodes?: Node[];
  scene?: number;
  scenes?: { nodes?: number[] }[];
};

const MAX_GLB = 128 * 1024 * 1024;

function validateSceneGraph(doc: Document) {
  const nodes = doc.nodes ?? [];
  const children = new Set<number>();
  for (const node of nodes) {
    for (const child of node.children ?? []) {
      if (!Number.isSafeInteger(child) || !nodes[child] || children.has(child)) {
        throw Error('Invalid GLB scene graph.');
      }
      children.add(child);
    }
  }

  function count(index: number, depth: number): number {
    if (depth > 512) throw Error('The GLB scene graph is too deeply nested.');
    let size = 1;
    for (const child of nodes[index].children ?? []) size += count(child, depth + 1);
    return size;
  }

  let total = 0;
  for (let index = 0; index < nodes.length; index++) {
    if (!children.has(index)) total += count(index, 0);
  }
  if (total !== nodes.length) throw Error('Cyclic GLB scene graph.');

  for (const scene of doc.scenes ?? []) {
    const roots = new Set<number>();
    for (const root of scene.nodes ?? []) {
      if (!Number.isSafeInteger(root) || !nodes[root] || children.has(root) || roots.has(root)) {
        throw Error('Invalid GLB scene root.');
      }
      roots.add(root);
    }
  }
}

function modelBounds(doc: Document, { Box3, Matrix4, Quaternion, Vector3 }: typeof import('three')) {
  const bounds = new Box3();
  const nodes = doc.nodes ?? [];
  const meshes = doc.meshes ?? [];
  const accessors = doc.accessors ?? [];
  function visit(index: number, parent: Matrix4) {
    const node = nodes[index];
    const transform = node.matrix
      ? new Matrix4().fromArray(node.matrix)
      : new Matrix4().compose(
        new Vector3(...(node.translation ?? [0, 0, 0])),
        new Quaternion(...(node.rotation ?? [0, 0, 0, 1])),
        new Vector3(...(node.scale ?? [1, 1, 1]))
      );
    transform.premultiply(parent);
    if (node.mesh !== undefined) {
      for (const primitive of meshes[node.mesh]?.primitives ?? []) {
        const position = primitive.attributes.POSITION;
        const accessor = position === undefined ? undefined : accessors[position];
        if (accessor?.type !== 'VEC3' || accessor.min?.length !== 3 || accessor.max?.length !== 3 ||
            ![...accessor.min, ...accessor.max].every(Number.isFinite)) continue;
        const primitiveBounds = new Box3(new Vector3().fromArray(accessor.min), new Vector3().fromArray(accessor.max));
        bounds.union(primitiveBounds.applyMatrix4(transform));
      }
    }
    for (const child of node.children ?? []) visit(child, transform);
  }

  for (const root of doc.scenes?.[doc.scene ?? 0]?.nodes ?? []) visit(root, new Matrix4());
  return bounds;
}

export async function inspectGlb(file: Blob): Promise<{ clips: string[]; scale: number; floor: number }> {
  if (file.size < 20 || file.size > MAX_GLB) throw Error('GLB file size is outside supported limits.');
  const bytes = await file.arrayBuffer();
  const view = new DataView(bytes);
  if (view.getUint32(0, true) !== 0x46546c67 || view.getUint32(4, true) !== 2 ||
      view.getUint32(8, true) !== bytes.byteLength) {
    throw Error('Expected a valid binary glTF 2 file.');
  }

  const length = view.getUint32(12, true);
  if (view.getUint32(16, true) !== 0x4e4f534a || length > bytes.byteLength - 20 || length % 4 !== 0) {
    throw Error('Invalid GLB JSON chunk.');
  }

  const doc: Document = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, length)).trim());
  if (doc?.asset?.version !== '2.0') throw Error('The model must use glTF 2.0.');
  if ((doc.buffers ?? []).some(buffer => buffer.uri !== undefined) ||
      (doc.images ?? []).some(image => image.uri !== undefined)) {
    throw Error('Use a self-contained GLB with embedded buffers and textures.');
  }

  const offset = 20 + length;
  if (doc.buffers?.length) {
    if (doc.buffers.length !== 1 || bytes.byteLength < offset + 8 ||
        view.getUint32(offset + 4, true) !== 0x004e4942) {
      throw Error('The GLB is missing its binary buffer.');
    }
    const binaryLength = view.getUint32(offset, true);
    const declaredLength = doc.buffers[0].byteLength;
    if (!Number.isInteger(declaredLength) || declaredLength < 0 || declaredLength > binaryLength ||
        binaryLength - declaredLength > 3 || binaryLength > bytes.byteLength - offset - 8) {
      throw Error('Invalid GLB binary buffer length.');
    }
  }

  if (!doc.animations?.length || doc.animations.some(animation =>
    !Array.isArray(animation.channels) || !animation.channels.length ||
    (animation.name !== undefined && typeof animation.name !== 'string')
  )) {
    throw Error('The GLB needs at least one valid animation.');
  }
  // GLTFLoader numbers unnamed clips starting at zero.
  const clips = doc.animations.map((animation, index) => animation.name || `animation_${index}`);
  validateSceneGraph(doc);
  const bounds = modelBounds(doc, await import('three'));
  const height = bounds.max.y - bounds.min.y;
  const scale = Number.isFinite(height) && height > 0 ? Math.min(2, Math.max(.01, 1.7 / height)) : 1;
  const floor = Number.isFinite(bounds.min.y) ? -bounds.min.y * scale : 0;
  return { clips, scale, floor };
}

export function createGlbCharacter(url: string, custom: NonNullable<CompanionConfig['custom']>, art: string): Character {
  const { scale, floor, yaw, clips } = custom;
  return { model: url, scale, floor, yaw, speed: 1.2, art, alt: 'Custom companion', clips, joints: {}, sockets: {} };
}
