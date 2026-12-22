import { existsSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const hasBeach = existsSync('src/lib/companion/characters/generated/beach.json');
const model = hasBeach ? 'Beach.bin' : 'Rogue.glb';

test('the walker warms his hands once and idles at the fire until scrolling changes his target', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/');
  const walker = page.locator('.walker');
  const position = () => walker.evaluate(node => node.style.transform);
  await expect(walker.locator('canvas')).toBeVisible({ timeout: 15000 });
  await expect(walker).toHaveAttribute('data-interacting', 'fire', { timeout: 10000 });
  const stopped = await position();
  await page.getByRole('button', { name: 'Pause walk' }).click();
  await page.waitForTimeout(250);
  expect(await position()).toBe(stopped);
  await page.getByRole('button', { name: 'Play walk' }).click();
  await expect(walker).toHaveAttribute('data-phase', 'idle', { timeout: 10000 });
  await page.evaluate(() => scrollBy(0, 50));
  await page.waitForTimeout(500);
  expect(await position()).toBe(stopped);
  await expect(walker).toHaveAttribute('data-phase', 'idle');
  await page.getByRole('link', { name: 'Projects' }).click();
  await expect(walker).toHaveAttribute('data-target', 'synth');
  await expect(walker).toHaveAttribute('data-phase', 'walking');
  const edge = await position();
  await expect.poll(position).not.toBe(edge);
});

test('a gap between stations brings the walker onscreen to wait before he approaches the next station', async ({ page }) => {
  test.setTimeout(45000);
  await page.setViewportSize({ width: 390, height: 360 });
  await page.goto('/');
  const walker = page.locator('.walker');
  const position = () => walker.evaluate(node => node.style.transform);
  await expect(page.locator('[data-station]')).toHaveCount(3);
  await page.evaluate(() => scrollTo(0, 760));
  await expect(walker.locator('canvas')).toBeVisible({ timeout: 15000 });
  await expect(walker).toHaveAttribute('data-phase', 'idle', { timeout: 8000 });
  await expect(walker).not.toHaveAttribute('data-target');
  const stopped = await position();
  const feet = await walker.evaluate(el => el.getBoundingClientRect().top);
  expect(feet).toBeGreaterThan(70);
  expect(feet).toBeLessThan(150);
  await page.waitForTimeout(300);
  expect(await position()).toBe(stopped);
  await page.locator('[data-station="synth"]').evaluate(el =>
    scrollBy(0, el.getBoundingClientRect().bottom - 140));
  await expect(walker).toHaveAttribute('data-target', 'synth');
  await expect(walker).toHaveAttribute('data-phase', 'walking');
  await expect(walker).toHaveAttribute('data-interacting', 'synth', { timeout: 18000 });
  await page.evaluate(() => scrollTo(0, 450));
  await expect(walker).toHaveAttribute('data-target', 'fire');
  await expect(walker).toHaveAttribute('data-phase', 'walking');
  const entering = await walker.evaluate(el => el.getBoundingClientRect().top);
  expect(entering).toBeGreaterThan(360);
  await expect.poll(() => walker.evaluate(el => el.getBoundingClientRect().top)).toBeLessThan(360);
});

test('scrolling during load keeps one walker and brings him in along the visible edge', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 700 });
  let release!: () => void;
  const gate = new Promise<void>(resolve => release = resolve);
  await page.route('**/' + model, async route => {
    await gate;
    await route.continue();
  });
  const loading = page.waitForRequest('**/' + model);
  await page.goto('/');
  await loading;
  const canvas = page.locator('.walker canvas');
  await canvas.evaluate(el => el.dataset.original = 'yes');
  try {
    await page.evaluate(() => scrollTo(0, 680));
    await expect.poll(() => page.locator(".walker").evaluate(el => el.getBoundingClientRect().x)).toBeGreaterThan(800);
  } finally {
    release();
  }
  await expect(canvas).toBeVisible({ timeout: 15000 });
  await expect.poll(() => canvas.evaluate(el => el.getBoundingClientRect().bottom)).toBeGreaterThan(25);
  await page.evaluate(() => scrollTo(0, 0));
  await expect(canvas).toHaveAttribute('data-original', 'yes');
  await expect(page.locator('.walker')).toHaveCount(1);
});

test('private entry and reduced motion avoid downloading the renderer and model', async ({ page }) => {
  const graphics: string[] = [];
  page.on('request', r => {
    if (/Beach\.bin|Rogue\.glb|walker\.ts|three\.js/.test(r.url())) graphics.push(r.url());
  });
  for (const route of ['/admin', '/login', '/photos/999999']) {
    await page.goto(route);
    await expect(page.locator('.walker')).toHaveCount(0);
  }
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/about');
  await expect(page.locator('.walker img')).toBeVisible();
  await expect(page.locator('[data-station]')).toHaveCount(3);
  expect(graphics).toEqual([]);
  await page.getByRole('button', { name: 'Play walk' }).click();
  await expect(page.locator('.walker canvas')).toBeVisible({ timeout: 15000 });
});

for (const failure of ['WebGL', 'model', 'texture'])
  test('still character on failed ' + failure, async ({ page }) => {
    if (failure === 'WebGL')
      await page.addInitScript(() => {
        HTMLCanvasElement.prototype.getContext = () => null;
      });
    if (failure === 'model') await page.route('**/' + model, r => r.abort());
    if (failure === 'texture')
      await page.addInitScript(() => {
        window.createImageBitmap = async () => { throw Error('decode failed'); };
      });
    await page.goto('/');
    const walker = page.locator('.walker');
    await expect(walker).toHaveAttribute('data-failed', 'true', { timeout: 10000 });
    await expect(walker.locator('img')).toBeVisible();
    if (hasBeach) await expect(walker.locator('img')).toHaveAttribute('src', '/companion/beach.png');
  });

test('leaving during model loading cannot revive the walker on login', async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => release = resolve);
  await page.route('**/' + model, async route => {
    await gate;
    await route.continue();
  });
  const pending = page.waitForRequest('**/' + model);
  await page.goto('/');
  await pending;
  await page.getByRole('link', { name: 'Log in' }).click();
  release();
  await page.waitForLoadState('networkidle');
  await expect(page).toHaveURL('/login');
  await expect(page.locator('canvas')).toHaveCount(0);
});

test('the existing hide preference persists across visits', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.getByRole('button', { name: 'Hide companion' }).click();
  await expect(page.locator('.walker')).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Show companion' })).toBeVisible();
  await expect(page.locator('.walker')).toHaveCount(0);
  await page.getByRole('button', { name: 'Show companion' }).click();
  await expect(page.locator('.walker img')).toBeVisible();
});
