import { execFileSync } from 'node:child_process';
import { mkdtempSync, copyFileSync, writeFileSync, mkdirSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium, expect } from '@playwright/test';

const cwd = mkdtempSync(join(tmpdir(), 'companion-consumer-'));
const file = (name) => join(cwd, name);
const write = (name, source) => writeFileSync(file(name), source);
let server, browser;
try {
  execFileSync('npm', ['pack', '-w', '@westinperry/companion', '--pack-destination', cwd], {
    stdio: 'inherit'
  });
  const root = JSON.parse(readFileSync('package.json', 'utf8'));
  const deps = { ...root.dependencies, ...root.devDependencies };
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
        '@westinperry/companion': 'file:./westinperry-companion-0.1.0.tgz'
      }
    })
  );
  execFileSync('npm', ['install', '--no-audit', '--no-fund'], { cwd, stdio: 'inherit' });
  execFileSync('npm', ['ls', 'three'], { cwd, stdio: 'inherit' });
  mkdirSync(file('public'));
  copyFileSync('static/companion/models/RobotExpressive.glb', file('public/RobotExpressive.glb'));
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
    await expect(walker).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 245, 260)');
    await pane.locator('[data-station=tree]').dblclick();
    await expect(walker).toHaveAttribute('data-interacting', 'tree');
    await expect(page.locator('[data-greeting]')).toHaveText('Hello there!');
    await pane.click({ position: { x: 580, y: 405 } });
    await expect(page.locator('[data-greeting]')).toBeEmpty();
    await page.getByRole('button', { name: 'Close pane' }).click();
    await expect(walker).toHaveCount(0);
    expect(errors).toEqual([]);
    console.log('Packed example passed SSR, hydration, WebGL, Wave, trail and free movement checks.');
  } finally {
    process.chdir(previous);
  }
} finally {
  await browser?.close();
  await server?.close();
  rmSync(cwd, { recursive: true, force: true });
}
