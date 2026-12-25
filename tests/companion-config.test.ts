import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { companionLayout, parseCompanionConfig, stringifyCompanionConfig, type CompanionConfig } from '../packages/companion/src/config.js';
import { inspectGlb } from '../packages/companion/src/glb.js';

const config: CompanionConfig = {
  version: 1,
  mode: 'pane',
  character: 'Alchemist',
  speed: 1,
  path: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
  smoothing: .2,
  stations: [{ id: 'desk', label: 'Desk', kind: 'work', at: .2, x: .3, y: .4 }],
  behavior: { idle: 'look', scroll: 'follow', spawn: 'double-click', autoInteract: false }
};

describe('companion config', () => {
  it('round trips portable configuration', () => {
    expect(parseCompanionConfig(stringifyCompanionConfig(config))).toEqual(config);
  });

  it('uses the station placement for the selected movement mode', () => {
    expect(companionLayout(config).stations[0]).toHaveProperty('x', .3);
    expect(companionLayout({ ...config, mode: 'trail' }).stations[0]).toHaveProperty('at', .2);
  });

  it.each([
    { stations: [...config.stations, ...config.stations] },
    { stations: [{ ...config.stations[0], steps: [{ duration: 1, gesture: 'wave' }] }] },
    { stations: [{ ...config.stations[0], duration: -1 }] },
    { path: [config.path[0], config.path[0]] },
    { path: Array.from({ length: 513 }, (_, index) => ({ x: index / 512, y: 0 })) },
    { smoothing: 1.1 },
    { custom: { file: 'test.glb', scale: 1, floor: 0, yaw: 0, clips: { idle: 'Idle', walk: 'Walk', run: 42 } } }
  ])('rejects invalid configuration %#', override => {
    expect(() => parseCompanionConfig(JSON.stringify({ ...config, ...override }))).toThrow();
  });
});

describe('GLB inspection', () => {
  it('reads clips and placement from the bundled robot', async () => {
    const bytes = await readFile(new URL('../static/companion/models/RobotExpressive.glb', import.meta.url));
    const model = await inspectGlb(new Blob([new Uint8Array(bytes)]));
    expect(model.clips).toEqual(expect.arrayContaining(['Idle', 'Walking', 'Running']));
    expect(model.scale).toBeGreaterThan(0);
    expect(Number.isFinite(model.floor)).toBe(true);
  });

  it('rejects a file without a GLB header', async () => {
    await expect(inspectGlb(new Blob(['A file pretending to be a model']))).rejects.toThrow(/binary glTF/);
  });
});
