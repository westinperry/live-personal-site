import { expect, test } from '@playwright/test';

const model = 'Alchemist.glb';

test('clicking the path moves to that point and clicking a station plays its gesture once', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/');
  const walker = page.locator('.walker');
  const position = () => walker.evaluate(node => node.style.transform);
  await expect(walker.locator('canvas')).toBeVisible({ timeout: 15000 });
  await expect(walker).toHaveAttribute('data-phase', 'idle');
  await expect(page.getByRole('button', { name: /Play walk|Pause walk/ })).toHaveCount(0);
  const start = await position();
  await page.mouse.click(100, 608);
  await expect(walker).toHaveAttribute('data-phase', 'walking');
  await expect.poll(position).not.toBe(start);
  await expect(walker).toHaveAttribute('data-phase', 'idle');
  const feet = await walker.evaluate(el => el.getBoundingClientRect().left);
  expect(Math.abs(feet - 100)).toBeLessThan(4);

  await page.getByRole('button', { name: /campfire/ }).click();
  await expect(walker).toHaveAttribute('data-target', 'fire');
  await expect(walker).toHaveAttribute('data-phase', 'walking');
  await expect(walker).toHaveAttribute('data-interacting', 'fire', { timeout: 8000 });
  const stopped = await position();
  await expect(walker).toHaveAttribute('data-phase', 'idle', { timeout: 10000 });
  await page.waitForTimeout(500);
  expect(await position()).toBe(stopped);
  await expect(walker).not.toHaveAttribute('data-interacting');
  await page.locator('[data-station=fire]').click();
  await expect(walker).toHaveAttribute('data-interacting', 'fire');
  await page.mouse.click(100, 608);
  await expect(walker).toHaveAttribute('data-phase', 'walking');
  await expect(walker).not.toHaveAttribute('data-interacting');
});

test('the alchemist walks the full trail offscreen and stops inside either edge', async ({ page }) => {
  test.setTimeout(45000);
  await page.setViewportSize({ width: 390, height: 700 });
  await page.goto('/');
  const walker = page.locator('.walker');
  const feet = () => walker.evaluate(el => el.getBoundingClientRect().top);
  await expect(walker.locator('canvas')).toBeVisible();
  const initial = await feet();
  await page.evaluate(() => scrollTo(0, 760));
  await expect(page.locator('[data-station=synth]')).toBeInViewport();
  await expect(walker).toHaveAttribute('data-phase', 'walking');
  // The first bend is several seconds away. His page position should
  // still be on the original stretch, well above the viewport.
  expect(Math.abs(await feet() + 760 - initial)).toBeLessThan(15);
  await expect(walker).toHaveAttribute('data-phase', 'idle', { timeout: 25000 });
  await expect(walker).not.toHaveAttribute('data-target');
  expect(await feet()).toBeGreaterThan(96);
  expect(await feet()).toBeLessThan(115);
  await page.evaluate(() => scrollTo(0, 0));
  await expect(walker).toHaveAttribute('data-phase', 'walking');
  expect(await feet()).toBeGreaterThan(830);
  await expect(walker).toHaveAttribute('data-phase', 'idle', { timeout: 12000 });
  expect(await feet()).toBeGreaterThan(650);
  expect(await feet()).toBeLessThan(670);
  await expect(walker).not.toHaveAttribute('data-target');
});

test('scrolling and selecting a distant station during loading preserve the original position', async ({ page }) => {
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
  const walker = page.locator('.walker');
  const position = () => walker.evaluate(el => el.style.transform);
  await canvas.evaluate(el => el.dataset.original = 'yes');
  await expect.poll(position).toContain('translate3d');
  const start = await position();
  try {
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
    await expect(walker).toHaveAttribute('data-phase', 'walking');
    await page.locator('[data-station=mailbox]').click();
    await expect(walker).toHaveAttribute('data-target', 'mailbox');
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
    expect(await position()).toBe(start);
  } finally {
    release();
  }
  await expect(canvas).toBeVisible({ timeout: 15000 });
  await expect.poll(position).not.toBe(start);
  expect(await walker.evaluate(el => el.getBoundingClientRect().top)).toBeLessThan(-200);
  await page.evaluate(() => scrollTo(0, 0));
  await expect(walker).toHaveAttribute('data-phase', 'idle');
  await expect(canvas).toHaveAttribute('data-original', 'yes');
  await expect(page.locator('.walker')).toHaveCount(1);
});

test('private entry and reduced motion avoid downloading the renderer and model', async ({ page }) => {
  const graphics: string[] = [];
  page.on('request', r => {
    if (/Alchemist\.glb|Beach\.bin|Rogue\.glb|winding-walker\.[jt]s|gestures\.ts|three\.js/.test(r.url())) graphics.push(r.url());
  });
  for (const route of ['/admin', '/login', '/photos/999999']) {
    await page.goto(route);
    await expect(page.locator('.walker')).toHaveCount(0);
  }
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/about');
  await expect(page.locator('.walker img')).toBeVisible();
  await expect(page.locator('[data-station]')).toHaveCount(4);
  expect(graphics).toEqual([]);
  await page.getByRole('button', { name: /campfire/ }).click();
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
    await expect(walker.locator('img')).toHaveAttribute('src', '/companion/alchemist.webp');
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

test('double-click spawns on the trail and at a distant station using the same canvas', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/');
  const walker = page.locator('.walker');
  const canvas = walker.locator('canvas');
  await expect(canvas).toBeVisible({ timeout: 15000 });
  await canvas.evaluate(node => node.dataset.original = 'yes');
  await page.mouse.dblclick(100, 608);
  await expect(walker).toHaveAttribute('data-phase', 'spawning');
  await expect(walker.locator('svg')).toBeVisible();
  const x = await walker.evaluate(el => el.getBoundingClientRect().left);
  expect(Math.abs(x - 100)).toBeLessThan(4);
  await expect(walker).toHaveAttribute('data-phase', 'idle');
  await expect(walker.locator('svg')).toHaveCount(0);

  await page.getByRole('link', { name: 'Contact' }).click();
  const mailbox = page.locator('[data-station=mailbox]');
  await mailbox.dblclick();
  await expect(walker).toHaveAttribute('data-phase', 'spawning');
  await expect(walker).toBeInViewport();
  await expect(walker).toHaveAttribute('data-interacting', 'mailbox');
  await expect(walker).toHaveAttribute('data-phase', 'idle', { timeout: 8000 });

  // Spawn during the long walk back. A new single click interrupts the effect.
  await page.evaluate(() => scrollTo(0, 0));
  await page.mouse.dblclick(100, 608);
  await expect(walker).toHaveAttribute('data-phase', 'spawning');
  await page.locator('[data-station=fire]').click();
  await expect(walker).toHaveAttribute('data-phase', 'walking');
  await expect(walker.locator('svg')).toHaveCount(0);
  await expect(canvas).toHaveAttribute('data-original', 'yes');
});

test('reduced motion places the companion at a double-click without a burst or walk', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const walker = page.locator('.walker');
  await expect(page.getByRole('slider')).toBeVisible();
  await page.mouse.dblclick(100, 608);
  await expect(walker.locator('canvas')).toBeVisible({ timeout: 15000 });
  await expect(walker).toHaveAttribute('data-phase', 'idle');
  await expect(walker.locator('svg')).toHaveCount(0);
  const x = await walker.evaluate(el => el.getBoundingClientRect().left);
  expect(Math.abs(x - 100)).toBeLessThan(4);
});
