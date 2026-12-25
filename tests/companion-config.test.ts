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
    { stations: Array.from({ length: 257 }, (_, index) => ({ ...config.stations[0], id: String(index) })) },
    { stations: [{ ...config.stations[0], steps: Array.from({ length: 65 }, () => ({ duration: 1 })) }] },
    { custom: { file: 'test.glb', scale: 1, floor: 0, yaw: 0, clips: { idle: 'Idle', walk: 'Walk', run: 42 } } }
  ])('rejects invalid configuration %#', override => {
    expect(() => parseCompanionConfig(JSON.stringify({ ...config, ...override }))).toThrow();
  });
});

function chunk(type: number, bytes: Uint8Array, pad: number) {
  const length = Math.ceil(bytes.length / 4) * 4;
  const out = new Uint8Array(8 + length).fill(pad);
  new DataView(out.buffer).setUint32(0, length, true);
  new DataView(out.buffer).setUint32(4, type, true);
  out.set(bytes, 8);
  return out;
}

const json = (value: object) => chunk(0x4e4f534a, new TextEncoder().encode(JSON.stringify(value)), 0x20);

function glb(...chunks: Uint8Array[]) {
  const header = new Uint8Array(12);
  const view = new DataView(header.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, 12 + chunks.reduce((total, part) => total + part.length, 0), true);
  return new Blob([header, ...chunks] as BlobPart[]);
}

const model = {
  asset: { version: '2.0' },
  animations: [{ name: 'Idle', channels: [{}] }],
  accessors: [{ count: 3, componentType: 5126, type: 'VEC3', min: [0, 0, 0], max: [1, 2, 1] }],
  meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
  nodes: [{ mesh: 0 }],
  scenes: [{ nodes: [0] }]
};

describe('GLB inspection', () => {
  it('suggests a scale from the model height', async () => {
    expect(await inspectGlb(glb(json(model)))).toEqual({ clips: ['Idle'], scale: .85, floor: expect.closeTo(0) });
  });

  it('measures a quantized model by its joints', async () => {
    // One unit in the file is 1/32767 of the model, and the inverse bind matrix scales it back up by 4.
    const inverseBind = new Uint8Array(new Float32Array([4, 0, 0, 0, 0, 4, 0, 0, 0, 0, 4, 0, 0, 1, 0, 1]).buffer);
    const quantized = {
      ...model,
      accessors: [
        { ...model.accessors[0], componentType: 5122, normalized: true, min: [0, 0, 0], max: [32767, 32767, 32767] },
        { count: 1, componentType: 5126, type: 'MAT4', bufferView: 0 }
      ],
      bufferViews: [{ buffer: 0, byteLength: 64 }],
      buffers: [{ byteLength: 64 }],
      skins: [{ joints: [1], inverseBindMatrices: 1 }],
      nodes: [{ mesh: 0, skin: 0, scale: [900, 900, 900] }, {}],
      scenes: [{ nodes: [0, 1] }]
    };
    const { scale, floor } = await inspectGlb(glb(json(quantized), chunk(0x004e4942, inverseBind, 0)));
    expect(scale).toBeCloseTo(1.7 / 4);
    expect(floor).toBeCloseTo(-1.7 / 4);
  });

  it('names the compression it cannot read', async () => {
    const compressed = { ...model, extensionsRequired: ['KHR_draco_mesh_compression'] };
    await expect(inspectGlb(glb(json(compressed)))).rejects.toThrow(/KHR_draco_mesh_compression.*without/);
  });

  it('rejects links to other files, including in a second JSON chunk', async () => {
    const linked = { ...model, images: [{ uri: 'https://example.com/beacon.png' }] };
    await expect(inspectGlb(glb(json(linked)))).rejects.toThrow(/self-contained/);
    await expect(inspectGlb(glb(json(model), json(linked)))).rejects.toThrow(/after its last chunk/);
  });

  it.each([
    ['vertices', { accessors: [{ ...model.accessors[0], count: 30_000_000 }] }],
    ['vertices hidden by a negative count', {
      accessors: [{ ...model.accessors[0], count: 30_000_000 }, { ...model.accessors[0], count: -30_000_000 }]
    }],
    ['repeated primitives', {
      nodes: Array.from({ length: 200 }, () => ({ mesh: 0 })),
      meshes: [{ primitives: Array.from({ length: 200 }, () => ({ attributes: { POSITION: 0 } })) }]
    }]
  ])('rejects a small file that declares too many %s', async (_, override) => {
    await expect(inspectGlb(glb(json({ ...model, ...override })))).rejects.toThrow(/complex|invalid accessor/);
  });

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
