import type { Character } from '@westinperry/companion';
import { beach } from './beach';
import { rogue } from './rogue';

// Source-only checkouts can still run without the licensed character files.
type SceneDescription = Awaited<ReturnType<NonNullable<Character['gltf']>>>;
const descriptions = import.meta.glob<SceneDescription>('./generated/beach.json', {
  import: 'default'
});
const gltf = Object.values(descriptions).at(0);
export const siteActor: Character = gltf ? { ...beach, gltf } : { ...rogue, walkSpeedMultiplier: 1.2 };
