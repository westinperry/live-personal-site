import { readFileSync } from 'node:fs';
import { rogue } from '../src/lib/companion/characters/rogue';
import { robot } from '../src/lib/companion/characters/robot';
import type { Character } from '@westinperry/companion';

interface FileData {
  nodes: { name: string }[];
  animations: { name: string }[];
  buffers: { uri?: string }[];
  images?: { uri?: string }[];
  accessors: { count: number }[];
  meshes: { primitives: { indices: number }[] }[];
  extensionsRequired?: string[];
}

function validate(actor: Character) {
  const errors: string[] = [];
  const file = readFileSync('static' + actor.model);
  if (
    file.toString('ascii', 0, 4) !== 'glTF' ||
    file.readUInt32LE(4) !== 2 ||
    file.readUInt32LE(8) !== file.length
  )
    throw Error('Invalid glTF 2 binary');
  const data: FileData = JSON.parse(file.toString('utf8', 20, 20 + file.readUInt32LE(12)));
  const names = new Set(data.nodes.map((node) => node.name));
  const clips = new Set(data.animations.map((a) => a.name));
  const triangles = data.meshes
    .flatMap((m) => m.primitives)
    .reduce((total, p) => total + data.accessors[p.indices].count / 3, 0);
  for (const [key, value] of Object.entries(actor.clips))
    if (!clips.has(value)) errors.push('Missing clip ' + key + ' → ' + value);
  for (const key of ['idle', 'walk']) if (!actor.clips[key]) errors.push('Unmapped ' + key);
  for (const [key, value] of Object.entries(actor.joints))
    if (!names.has(value)) errors.push('Missing joint ' + key + ' → ' + value);
  for (const key of ['right', 'left']) if (!actor.sockets[key]) errors.push('Unmapped socket ' + key);
  for (const [key, value] of Object.entries(actor.sockets))
    if (!names.has(value.node) || !value.offset.every(Number.isFinite))
      errors.push('Invalid socket ' + key + ' → ' + value.node);
  for (const name of actor.hidden ?? []) if (!names.has(name)) errors.push('Missing equipment ' + name);
  if (!(actor.scale > 0 && actor.scale <= 100 && [actor.floor, actor.yaw].every(Number.isFinite)))
    errors.push('Invalid scale or orientation');
  if (!actor.model.startsWith('/companion/models/') || !actor.model.endsWith('.glb'))
    errors.push('Expected a local GLB');
  for (const ref of [...data.buffers, ...(data.images ?? [])])
    if (ref.uri) errors.push('Unsupported external reference ' + ref.uri);
  for (const ext of data.extensionsRequired ?? []) errors.push('Review required extension ' + ext);
  for (const [key, time] of Object.entries(actor.markers ?? {}))
    if (!Number.isFinite(time) || time < 0) errors.push('Invalid marker ' + key);
  readFileSync('static' + actor.art);
  const missing = Object.keys(rogue.clips).filter((id) => !actor.clips[id]);
  console.log(
    actor.model,
    file.length,
    'bytes,',
    triangles,
    'triangles including equipment,',
    clips.size,
    'clips, scale',
    actor.scale,
    '\n  Optional fallbacks:',
    missing.join(', ') || 'none'
  );
  if (errors.length) throw Error(errors.join('\n'));
}
for (const actor of [rogue, robot]) {
  try {
    validate(actor);
  } catch (error) {
    console.error(actor.model, error);
    process.exitCode = 1;
  }
}
