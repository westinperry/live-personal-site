import type { Box3, Matrix4, Quaternion, Vector3 } from 'three';
import type { Character } from './core.js';
import type { CompanionConfig } from './config.js';

type Node = {
  mesh?: number;
  skin?: number;
  children?: number[];
  matrix?: number[];
  translation?: [number, number, number];
  rotation?: [number, number, number, number];
  scale?: [number, number, number];
};

type Gltf = {
  asset?: { version?: string };
  extensionsRequired?: string[];
  buffers?: { uri?: string; byteLength: number }[];
  bufferViews?: { byteOffset?: number }[];
  images?: { uri?: string }[];
  animations?: { name?: string; channels?: unknown[] }[];
  accessors?: {
    count: number;
    componentType: number;
    type: string;
    normalized?: boolean;
    bufferView?: number;
    byteOffset?: number;
    min?: number[];
    max?: number[];
  }[];
  meshes?: { primitives: { attributes: { POSITION?: number } }[] }[];
  skins?: { joints: number[]; inverseBindMatrices?: number }[];
  nodes?: Node[];
  scene?: number;
  scenes?: { nodes?: number[] }[];
};

type Three = {
  Box3: typeof Box3;
  Matrix4: typeof Matrix4;
  Quaternion: typeof Quaternion;
  Vector3: typeof Vector3;
};

const MAX_FILE_BYTES = 128 * 1024 * 1024;
const MAX_ACCESSOR_BYTES = 256 * 1024 * 1024;
const MAX_PARTS = 10_000;
const MAX_CHANNELS = 100_000;

/** Extensions that need a decoder, which this package does not load. */
const COMPRESSION = /draco|meshopt|basisu/;

const COMPONENT_BYTES: Record<number, number> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
/** The largest value of each normalized integer type. */
const NORMALIZED_MAX: Record<number, number> = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };
const COMPONENTS: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };

/** Three.js allocates whatever the file declares, and a 2 KB file can declare gigabytes. */
function checkSize({ accessors = [], animations = [], meshes = [], nodes = [] }: Gltf) {
  let bytes = 0;
  for (const { count, componentType, type } of accessors) {
    const size = count * COMPONENT_BYTES[componentType] * COMPONENTS[type];
    if (!(size >= 0)) throw Error('The GLB has an invalid accessor.');
    bytes += size;
  }
  let parts = nodes.length;
  for (const { mesh } of nodes) {
    if (mesh !== undefined) parts += meshes[mesh]?.primitives.length ?? 0;
  }
  const channels = animations.reduce((total, animation) => total + (animation.channels?.length ?? 0), 0);
  if (bytes > MAX_ACCESSOR_BYTES || parts > MAX_PARTS || channels > MAX_CHANNELS) {
    throw Error('The GLB is too complex for a page companion.');
  }
}

function validateSceneGraph(doc: Gltf) {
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

function modelBounds(doc: Gltf, binary: DataView | undefined, { Box3, Matrix4, Quaternion, Vector3 }: Three) {
  const bounds = new Box3();
  const nodes = doc.nodes ?? [];
  const meshes = doc.meshes ?? [];
  const accessors = doc.accessors ?? [];
  const placed = new Map<number, Matrix4>();
  function place(index: number, parent: Matrix4) {
    const node = nodes[index];
    const transform = node.matrix
      ? new Matrix4().fromArray(node.matrix)
      : new Matrix4().compose(
        new Vector3(...(node.translation ?? [0, 0, 0])),
        new Quaternion(...(node.rotation ?? [0, 0, 0, 1])),
        new Vector3(...(node.scale ?? [1, 1, 1]))
      );
    placed.set(index, transform.premultiply(parent));
    for (const child of node.children ?? []) place(child, transform);
  }

  // glTF places a skinned mesh by its joints and ignores the mesh's own node.
  function skinTransform(skin: number) {
    const { joints, inverseBindMatrices } = doc.skins?.[skin] ?? { joints: [] };
    const joint = placed.get(joints[0]);
    const accessor = accessors[inverseBindMatrices ?? -1];
    const view = doc.bufferViews?.[accessor?.bufferView ?? -1];
    if (!joint || !view || !binary) return joint;
    const start = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
    if (!(start >= 0 && start + 64 <= binary.byteLength)) return joint;
    const inverse = Array.from({ length: 16 }, (_, i) => binary.getFloat32(start + i * 4, true));
    return new Matrix4().fromArray(inverse).premultiply(joint);
  }

  for (const root of doc.scenes?.[doc.scene ?? 0]?.nodes ?? []) place(root, new Matrix4());
  for (const [index, own] of placed) {
    const node = nodes[index];
    if (node.mesh !== undefined) {
      const transform = (node.skin === undefined ? undefined : skinTransform(node.skin)) ?? own;
      for (const primitive of meshes[node.mesh]?.primitives ?? []) {
        const position = primitive.attributes.POSITION;
        const accessor = position === undefined ? undefined : accessors[position];
        if (accessor?.type !== 'VEC3' || accessor.min?.length !== 3 || accessor.max?.length !== 3 ||
            ![...accessor.min, ...accessor.max].every(Number.isFinite)) continue;
        const primitiveBounds = new Box3(new Vector3().fromArray(accessor.min), new Vector3().fromArray(accessor.max));
        const unit = accessor.normalized ? 1 / NORMALIZED_MAX[accessor.componentType] : 1;
        primitiveBounds.min.multiplyScalar(unit);
        primitiveBounds.max.multiplyScalar(unit);
        bounds.union(primitiveBounds.applyMatrix4(transform));
      }
    }
  }
  return bounds;
}

/**
 * Read clip names and a suggested scale and floor from a GLB.
 * Rejects files that are compressed, link to other URLs or declare too much data.
 */
export async function inspectGlb(file: Blob): Promise<{ clips: string[]; scale: number; floor: number }> {
  if (file.size < 20 || file.size > MAX_FILE_BYTES) throw Error('GLB file size is outside supported limits.');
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

  const doc: Gltf = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, length)).trim());
  if (doc?.asset?.version !== '2.0') throw Error('The model must use glTF 2.0.');
  const compression = doc.extensionsRequired?.find(name => COMPRESSION.test(name));
  if (compression) throw Error(`The GLB uses ${compression}. Export it without Draco, Meshopt or KTX2 compression.`);
  if ((doc.buffers ?? []).some(buffer => buffer.uri !== undefined) ||
      (doc.images ?? []).some(image => image.uri !== undefined)) {
    throw Error('Use a self-contained GLB with embedded buffers and textures.');
  }

  let end = 20 + length;
  let binary: DataView | undefined;
  if (doc.buffers?.length) {
    if (doc.buffers.length !== 1 || bytes.byteLength < end + 8 ||
        view.getUint32(end + 4, true) !== 0x004e4942) {
      throw Error('The GLB is missing its binary buffer.');
    }
    const binaryLength = view.getUint32(end, true);
    const declaredLength = doc.buffers[0].byteLength;
    if (!Number.isInteger(declaredLength) || declaredLength < 0 || declaredLength > binaryLength ||
        binaryLength - declaredLength > 3 || binaryLength > bytes.byteLength - end - 8) {
      throw Error('Invalid GLB binary buffer length.');
    }
    binary = new DataView(bytes, end + 8, binaryLength);
    end += 8 + binaryLength;
  }
  // GLTFLoader uses the last JSON chunk in the file, so a second one would skip the checks above.
  if (end !== bytes.byteLength) throw Error('The GLB has unexpected data after its last chunk.');

  if (!doc.animations?.length || doc.animations.some(animation =>
    !Array.isArray(animation.channels) || !animation.channels.length ||
    (animation.name !== undefined && typeof animation.name !== 'string')
  )) {
    throw Error('The GLB needs at least one valid animation.');
  }
  // GLTFLoader numbers unnamed clips starting at zero.
  const clips = doc.animations.map((animation, index) => animation.name || `animation_${index}`);
  checkSize(doc);
  validateSceneGraph(doc);
  // Naming the imports lets bundlers drop the rest of Three.js.
  const { Box3, Matrix4, Quaternion, Vector3 } = await import('three');
  const bounds = modelBounds(doc, binary, { Box3, Matrix4, Quaternion, Vector3 });
  const height = bounds.max.y - bounds.min.y;
  const scale = Number.isFinite(height) && height > 0 ? 1.7 / height : 1;
  const floor = Number.isFinite(bounds.min.y) ? -bounds.min.y * scale : 0;
  return { clips, scale, floor };
}

export function createGlbCharacter(url: string, custom: NonNullable<CompanionConfig['custom']>, art: string): Character {
  const { scale, floor, yaw, clips } = custom;
  return { model: url, scale, floor, yaw, speed: 1.2, art, alt: 'Custom companion', clips, joints: {}, sockets: {} };
}
