// Build the site's skinned mesh and motion data from the creator's original archives.
// Keep the source archives and the generated data out of the repository and npm package.
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { MeshoptSimplifier } from 'meshoptimizer';
import { Quaternion, Vector3 } from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { unzipSync } from 'three/addons/libs/fflate.module.js';

const inputs = ['char/lowpoly.zip', 'char/animations.zip'];
const folder = 'src/lib/companion/characters/generated';
const scene = folder + '/beach.json';
const payload = 'static/companion/models/Beach.bin';
if (process.argv.includes('--if-present')) {
  if (!inputs.every(existsSync)) process.exit(0);
  const modified = (file) => statSync(file).mtimeMs;
  const latest = Math.max(...[...inputs, import.meta.filename].map(modified));
  if ([scene, payload].every((file) => existsSync(file) && modified(file) >= latest))
    process.exit(0);
}

const meshFile = 'lowpoly/glb.glb';
const source = Buffer.from(
  unzipSync(readFileSync(inputs[0]), {
    filter: ({ name }) => name === meshFile
  })[meshFile]
);
const end = 20 + source.readUInt32LE(12);
const model = JSON.parse(source.toString('utf8', 20, end));
const bin = source.subarray(end + 8);
const views = model.bufferViews;
const slice = (i) => bin.subarray(views[i].byteOffset, views[i].byteOffset + views[i].byteLength);
const primitive = model.meshes[0].primitives[0];
const attributes = primitive.attributes;
const parts = [];
let bytes = 0;
model.bufferViews = [];
function append(data) {
  const chunk = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  const view = { buffer: 0, byteOffset: bytes, byteLength: chunk.byteLength };
  const padding = (4 - (chunk.length % 4)) % 4;
  parts.push(chunk, Buffer.alloc(padding));
  bytes += chunk.length + padding;
  return model.bufferViews.push(view) - 1;
}

// This export has one indexed mesh with tightly packed attributes. Keep the UV
// seams and skin weights of surviving vertices, including the face and hands.
function attribute(i) {
  const a = model.accessors[i];
  const Type = { 5121: Uint8Array, 5123: Uint16Array, 5126: Float32Array }[a.componentType];
  const chunk = slice(a.bufferView);
  if (!Type || a.byteOffset || views[a.bufferView].byteStride)
    throw Error('Unexpected beach mesh layout');
  return new Type(chunk.buffer, chunk.byteOffset, chunk.length / Type.BYTES_PER_ELEMENT);
}
await MeshoptSimplifier.ready;
const positions = attribute(attributes.POSITION);
const uv = attribute(attributes.TEXCOORD_0);
const [indices] = MeshoptSimplifier.simplifyWithAttributes(
  Uint32Array.from(attribute(primitive.indices)),
  positions,
  3,
  uv,
  2,
  [0.25, 0.25],
  null,
  36000 * 3,
  0.01
);
const [remap, count] = MeshoptSimplifier.compactMesh(indices);
for (const i of Object.values(attributes)) {
  const a = model.accessors[i];
  const original = attribute(i);
  const width = original.length / a.count;
  const result = new original.constructor(count * width);
  remap.forEach((to, from) => {
    if (to < count) result.set(original.subarray(from * width, (from + 1) * width), to * width);
  });
  a.count = count;
  a.bufferView = append(result);
}
if (count > 65535) throw Error('Expected a compact mesh');
const triangles = model.accessors[primitive.indices];
triangles.count = indices.length;
triangles.bufferView = append(Uint16Array.from(indices));
const bind = model.accessors[model.skins[0].inverseBindMatrices];
bind.bufferView = append(slice(bind.bufferView));
model.images[0].bufferView = append(slice(model.images[0].bufferView));
model.accessors.length = model.skins[0].inverseBindMatrices + 1;
model.animations = [];
model.materials[0].pbrMetallicRoughness.roughnessFactor = 0.8;

const clips = { 'Breathing Idle': 'Idle', 'Walking (1)': 'Walk', Talking: 'Talk', Running: 'Run' };
const animations = unzipSync(readFileSync(inputs[1]), {
  filter: ({ name }) => Object.keys(clips).some((file) => name === 'animations/' + file + '.fbx')
});
// FBXLoader only needs animation tracks. The embedded FBX textures are unused.
globalThis.window = globalThis;
globalThis.document = {
  createElementNS: () => ({ addEventListener() {}, removeEventListener() {} })
};
const nodes = new Map(model.nodes.map((node, i) => [node.name.replace(':', ''), i]));
const axis = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2);
const quaternion = new Quaternion();
function floats(values, type, size, bounds = {}) {
  return (
    model.accessors.push({
      bufferView: append(values),
      count: values.length / size,
      componentType: 5126,
      type,
      ...bounds
    }) - 1
  );
}
for (const [file, name] of Object.entries(clips)) {
  const data = animations['animations/' + file + '.fbx'];
  const [clip] = new FBXLoader().parse(
    data.buffer.slice(data.byteOffset, data.byteOffset + data.length),
    ''
  ).animations;
  const animation = { name, samplers: [], channels: [] };
  const clocks = new Map();
  for (const track of clip.tracks) {
    const [joint, property] = track.name.split('.');
    const node = nodes.get(joint);
    if (node == null) throw Error('Unmapped animation track ' + track.name);
    const { times, values } = track;
    const rotation = property === 'quaternion';
    if (!rotation && property !== 'position') throw Error('Unexpected FBX channel ' + property);
    // The GLB's armature carries a 90 degree X rotation absent from the FBX.
    // Remove forward travel only, retaining each step's bounce and lateral sway.
    if (joint === 'mixamorigHips') {
      if (rotation) {
        for (let i = 0; i < values.length; i += 4)
          quaternion.fromArray(values, i).premultiply(axis).normalize().toArray(values, i);
      } else {
        const stride = values.at(-1) - values[2];
        for (let i = 0; i < times.length; i++) {
          const y = values[i * 3 + 1];
          values[i * 3 + 1] = values[i * 3 + 2] - stride * (times[i] / clip.duration);
          values[i * 3 + 2] = -y;
        }
      }
    }
    const clock = times.join(',');
    if (!clocks.has(clock))
      clocks.set(clock, floats(times, 'SCALAR', 1, { min: [times[0]], max: [times.at(-1)] }));
    const output = floats(values, rotation ? 'VEC4' : 'VEC3', rotation ? 4 : 3);
    const sampler = animation.samplers.push({ input: clocks.get(clock), output }) - 1;
    animation.channels.push({
      sampler,
      target: { node, path: rotation ? 'rotation' : 'translation' }
    });
  }
  model.animations.push(animation);
}
model.buffers = [{ byteLength: bytes }];
mkdirSync(folder, { recursive: true });
writeFileSync(payload, Buffer.concat(parts));
writeFileSync(scene, JSON.stringify(model));
console.log('Prepared beach companion:', indices.length / 3, 'triangles,', bytes, 'bytes');
