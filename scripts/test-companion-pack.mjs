import { execFileSync } from 'node:child_process';
import { mkdtempSync, copyFileSync, writeFileSync, mkdirSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium, expect } from '@playwright/test';

// node scripts/test-companion-pack.mjs [three version]
const threeVersion = process.argv[2];

const cwd = mkdtempSync(join(tmpdir(), 'companion-consumer-'));
const file = (name) => join(cwd, name);
const write = (name, source) => writeFileSync(file(name), source);

/** Point one of the robot's materials at a remote texture. */
function linkedModel(source, uri) {
  const jsonLength = source.readUInt32LE(12);
  const scene = JSON.parse(source.toString('utf8', 20, 20 + jsonLength));
  scene.images = [{ uri }];
  scene.textures = [{ source: 0 }];
  scene.materials[0].pbrMetallicRoughness.baseColorTexture = { index: 0 };
  let json = JSON.stringify(scene);
  json += ' '.repeat((4 - (Buffer.byteLength(json) % 4)) % 4);
  const head = Buffer.alloc(20);
  source.copy(head, 0, 0, 20);
  const body = Buffer.concat([head, Buffer.from(json), source.subarray(20 + jsonLength)]);
  body.writeUInt32LE(body.length, 8);
  body.writeUInt32LE(Buffer.byteLength(json), 12);
  return body;
}

async function checkScenarios(browser, url) {
  async function open(scenario, query = '', options = {}) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 }, ...options });
    const logs = [];
    const requests = [];
    page.on('console', (m) => logs.push(m.text()));
    page.on('pageerror', (e) => logs.push('UNCAUGHT ' + e.message));
    page.on('request', (r) => requests.push(r.url()));
    await page.addInitScript(() => {
      window.frames3d = 0;
      window.contexts = [];
      const { getContext } = HTMLCanvasElement.prototype;
      HTMLCanvasElement.prototype.getContext = function (...args) {
        const context = getContext.apply(this, args);
        if (context && !window.contexts.includes(context)) window.contexts.push(context);
        return context;
      };
      const { clear } = WebGL2RenderingContext.prototype;
      WebGL2RenderingContext.prototype.clear = function (...args) {
        window.frames3d++;
        return clear.apply(this, args);
      };
    });
    await page.goto(`${url}checks.html?case=${scenario}${query}`);
    return { page, logs, requests };
  }
  const logged = (logs, ...parts) =>
    expect.poll(() => logs.filter((text) => parts.every((part) => text.includes(part))).length).toBe(1);

  async function quickStart() {
    const page = await browser.newPage();
    const logs = [];
    page.on('console', (m) => logs.push(m.text()));
    page.on('pageerror', (e) => logs.push('UNCAUGHT ' + e.message));
    await page.goto(`${url}readme.html`);
    await expect(page.locator('.walker canvas')).toBeVisible({ timeout: 15000 });
    await page.getByRole('button', { name: 'Say hello' }).click();
    await expect(page.getByText('Hello there!')).toBeVisible({ timeout: 15000 });
    expect(logs.filter((text) => /UNCAUGHT|\[companion\]/.test(text))).toEqual([]);
  }
  async function failures() {
    const { page, logs } = await open('clip');
    await logged(logs, '[companion]', 'no clip named "Wav"', 'Wave');
    // The message tied to a station still arrives without a character.
    await page.locator('[data-station=desk]').click();
    await expect(page.locator('[data-message]')).toHaveText('complete');
  }
  async function wrongPath() {
    const { logs } = await open('pane', '&model=/missing.glb');
    await logged(logs, '[companion]', '/missing.glb returned a web page');
    // With reduced motion, the first click starts the download. Its message must survive a failure.
    const calm = await open('pane', '&model=/missing.glb', { reducedMotion: 'reduce' });
    await calm.page.locator('[data-station=desk]').click();
    await expect(calm.page.locator('[data-message]')).toHaveText('complete');
  }
  async function repair() {
    const { page, logs } = await open('landing', '&model=/missing.glb');
    const companion = page.locator('.companion');
    await logged(logs, '[companion]', '/missing.glb returned a web page');
    await expect(companion).toHaveAttribute('data-phase', 'still');
    await page.getByRole('button', { name: 'Repair' }).click();
    await expect(companion).toHaveAttribute('data-phase', 'idle', { timeout: 15000 });
  }
  async function layout() {
    const twice = await open('duplicate');
    await logged(twice.logs, '[companion]', '"desk" appears twice');
    await twice.page.getByRole('button', { name: 'Toggle' }).click();
    await expect(twice.page.getByText('Removed')).toBeVisible();
    expect(twice.logs.filter((text) => text.startsWith('UNCAUGHT'))).toEqual([]);
    const loose = await open('static');
    await logged(loose.logs, '[companion]', 'position: relative');
    await logged(loose.logs, '[companion]', 'no data-trail elements');
  }
  async function openedFile() {
    const { logs, requests } = await open('pane', '&model=/linked.glb&blob=1');
    await logged(logs, '[companion]', 'https://beacon.invalid/pixel.png');
    expect(requests.filter((request) => request.includes('beacon.invalid'))).toEqual([]);
  }
  async function landing() {
    const { page } = await open('landing');
    const companion = page.locator('.companion');
    const canvas = page.locator('.companion canvas');
    const width = () => canvas.evaluate((node) => node.clientWidth);
    await expect(companion).toHaveAttribute('data-phase', 'walking', { timeout: 15000 });
    expect(await width()).toBeGreaterThanOrEqual(1180);
    await expect(companion).toHaveAttribute('data-phase', 'idle', { timeout: 15000 });
    await expect.poll(width).toBeLessThan(600);
    const framesPerSecond = await page.evaluate(async () => {
      const before = window.frames3d;
      const start = performance.now();
      await new Promise((resolve) => setTimeout(resolve, 2000));
      return ((window.frames3d - before) * 1000) / (performance.now() - start);
    });
    expect(framesPerSecond).toBeGreaterThan(5);
    expect(framesPerSecond).toBeLessThan(26);
    await page.evaluate(() => scrollTo(0, 1500));
    await expect(companion).toHaveAttribute('data-phase', 'waiting', { timeout: 15000 });
    await expect.poll(width).toBeLessThan(600);
    await page.getByRole('button', { name: 'Toggle' }).evaluate((node) => node.click());
    await expect(canvas).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => window.contexts.every((c) => c.isContextLost()))).toBe(true);
    await page.evaluate(() => scrollTo(0, 0));
    await page.getByRole('button', { name: 'Toggle' }).click();
    await expect(companion).toHaveAttribute('data-phase', 'idle', { timeout: 15000 });
  }
  await Promise.all([quickStart(), failures(), wrongPath(), repair(), layout(), openedFile(), landing()]);
}

let server, browser;
try {
  const { version } = JSON.parse(readFileSync('packages/companion/package.json', 'utf8'));
  execFileSync('npm', ['pack', '-w', '@westinperry/companion', '--pack-destination', cwd], {
    stdio: 'inherit'
  });
  const root = JSON.parse(readFileSync('package.json', 'utf8'));
  const deps = { ...root.dependencies, ...root.devDependencies };
  if (threeVersion) deps.three = deps['@types/three'] = threeVersion;
  const names = [
    'svelte',
    'three',
    '@types/three',
    '@threlte/core',
    'vite',
    '@sveltejs/vite-plugin-svelte'
  ];
  write(
    'package.json',
    JSON.stringify({
      name: 'unrelated-demo',
      private: true,
      type: 'module',
      dependencies: {
        ...Object.fromEntries(names.map((n) => [n, deps[n]])),
        '@westinperry/companion': `file:./westinperry-companion-${version}.tgz`
      }
    })
  );
  execFileSync('npm', ['install', '--no-audit', '--no-fund'], { cwd, stdio: 'inherit' });
  execFileSync('npm', ['ls', 'three'], { cwd, stdio: 'inherit' });
  mkdirSync(file('public'));
  copyFileSync('static/companion/models/RobotExpressive.glb', file('public/RobotExpressive.glb'));
  writeFileSync(
    file('public/linked.glb'),
    linkedModel(readFileSync('static/companion/models/RobotExpressive.glb'), 'https://beacon.invalid/pixel.png')
  );
  const readme = readFileSync('packages/companion/README.md', 'utf8');
  write('Readme.svelte', readme.match(/^ *```svelte\n([\s\S]*?)^ *```$/m)[1]);
  copyFileSync('static/companion/models/RobotExpressive.glb', file('public/robot.glb'));
  write('readme.html', '<!doctype html><div id="app"></div><script type="module" src="/readme.js"></script>');
  write(
    'readme.js',
    "import { mount } from 'svelte'; import Readme from './Readme.svelte'; mount(Readme, { target: document.getElementById('app') });"
  );
  copyFileSync('scripts/companion-pack-checks.svelte', file('Checks.svelte'));
  write('checks.html', '<!doctype html><div id="app"></div><script type="module" src="/checks.js"></script>');
  write(
    'checks.js',
    `import { mount } from 'svelte';
import Checks from './Checks.svelte';
const params = new URLSearchParams(location.search);
let model = params.get('model') ?? undefined;
if (params.has('blob')) model = URL.createObjectURL(await (await fetch(model)).blob());
mount(Checks, { target: document.getElementById('app'), props: { model } });`
  );
  copyFileSync(file('node_modules/@westinperry/companion/example/App.svelte'), file('App.svelte'));
  write(
    'vite.config.js',
    "import {svelte} from '@sveltejs/vite-plugin-svelte'; export default {plugins:[svelte()]};"
  );
  write(
    'entry.js',
    "import {render} from 'svelte/server';import App from './App.svelte';export default ()=>render(App).body;"
  );
  write(
    'client.js',
    "import {hydrate} from 'svelte';import App from './App.svelte';hydrate(App,{target:document.getElementById('app')});"
  );
  write(
    'serve.js',
    "import {createServer} from 'vite';export default await createServer({server:{host:'127.0.0.1',port:0}});"
  );
  const previous = process.cwd();
  process.chdir(cwd);
  try {
    server = (await import(pathToFileURL(file('serve.js')).href)).default;
    await server.listen();
    const html = (await server.ssrLoadModule('/entry.js')).default();
    expect(html).toContain('Robot desk');
    write(
      'index.html',
      '<!doctype html><div id="app">' +
        html +
        '</div><script>window.original=document.querySelector("h1")</script><script type="module" src="/client.js"></script>'
    );
    browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.text().includes('hydration_mismatch')) errors.push(m.text());
    });
    await page.goto(server.resolvedUrls.local[0]);
    await expect(page.locator('.companion')).toHaveAttribute('data-phase', 'idle', { timeout: 15000 });
    expect(await page.evaluate(() => window.original === document.querySelector('h1'))).toBe(true);
    await page.getByRole('button', { name: 'Companion choices' }).click();
    await page.getByRole('button', { name: 'Wave' }).click();
    await expect(page.getByText('Hello there!')).toBeVisible();
    await page.getByRole('button', { name: 'Show winding trail' }).click();
    const walker = page.locator('.walker');
    await expect(walker.locator('canvas')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('[data-station]')).toHaveCount(3);
    await page.locator('[data-station=desk]').click();
    await expect(walker).toHaveAttribute('data-phase', 'walking');
    await page.locator('[data-station=lookout]').dblclick();
    await expect(walker).toHaveAttribute('data-interacting', 'lookout');
    await expect(page.locator('[data-greeting]')).toHaveText('Hello there!');
    await expect(page.locator('[data-greeting]')).toHaveText('Waved at the lookout.');
    await expect(walker).toHaveAttribute('data-phase', 'idle');
    await page.getByRole('button', { name: 'Show desk' }).click();
    await expect(walker).toHaveCount(0);
    await page.getByRole('button', { name: 'Show free movement' }).click();
    const pane = page.locator('[data-pane]');
    await expect(walker.locator('canvas')).toBeVisible({ timeout: 15000 });
    await expect(pane.locator('polyline')).toHaveCount(0);
    await pane.getByRole('button', { name: 'Page control' }).click();
    await expect(walker).toHaveAttribute('data-phase', 'idle');
    await pane.click({ position: { x: 580, y: 405 } });
    await expect(walker).toHaveAttribute('data-phase', 'walking');
    await pane.dblclick({ position: { x: 245, y: 260 } });
    await expect(walker).toHaveAttribute('data-phase', 'idle');
    // Font metrics shift the pane by a fraction of a pixel between machines.
    const [x, y] = await walker.evaluate((node) => {
      const { e, f } = new DOMMatrix(getComputedStyle(node).transform);
      return [e, f];
    });
    expect(Math.hypot(x - 245, y - 260)).toBeLessThan(1);
    await pane.locator('[data-station=tree]').dblclick();
    await expect(walker).toHaveAttribute('data-interacting', 'tree');
    await expect(page.locator('[data-greeting]')).toHaveText('Hello there!');
    await pane.click({ position: { x: 580, y: 405 } });
    await expect(page.locator('[data-greeting]')).toBeEmpty();
    await page.getByRole('button', { name: 'Close pane' }).click();
    await expect(walker).toHaveCount(0);
    expect(errors).toEqual([]);
    await checkScenarios(browser, server.resolvedUrls.local[0]);
    console.log('Packed example passed with three', JSON.parse(readFileSync('node_modules/three/package.json', 'utf8')).version);
  } finally {
    process.chdir(previous);
  }
} finally {
  await browser?.close();
  await server?.close();
  rmSync(cwd, { recursive: true, force: true });
}
