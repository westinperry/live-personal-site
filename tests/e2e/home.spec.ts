import { expect, test } from '@playwright/test';

test('the mockup redirects to the working projects and photo viewer', async ({ page }) => {
  await page.goto('/mockup');
  await expect(page).toHaveURL('/');
  await page.getByRole('link', { name: 'Projects' }).click();
  await page.getByRole('button', { name: /Bit Beats/ }).click();
  await page.getByRole('button', { name: 'D', exact: true }).click();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /Daylight/ }).click();
  await expect(page.locator('dialog time')).toHaveCount(4);
  await page.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('link', { name: 'Photos' }).click();
  for (const title of [
    'Mona Pizza', 'The Ice Scream', 'The Great Quack',
    'The Starry Night', 'Girl with a Pearl Earring', 'The Water Lily Pond'
  ]) {
    await page.getByRole('button', { name: title }).click();
    const art = page.getByRole('dialog', { name: title }).getByRole('img');
    await expect(art).toBeVisible();
    await art.evaluate((img: HTMLImageElement) => img.decode());
    await page.keyboard.press('Escape');
  }
  await page.getByRole('link', { name: 'Back to top', exact: false }).click();
  await expect(page.getByRole('heading', { name: 'Westin Perry.' })).toBeInViewport();
});

test('gallery keeps six pixel paintings in a fixed order across reloads and screen sizes', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/#photos');
  const images = page.locator('.gallery img');
  await expect(images).toHaveCount(6);
  const order = () => images.evaluateAll(nodes => nodes.map(img => img.getAttribute('src')));
  const original = await order();
  await page.reload();
  expect(await order()).toEqual(original);
  for (const [width, columns] of [[1280, 3], [390, 2], [320, 2]]) {
    await page.setViewportSize({ width, height: 800 });
    const tiles = await images.evaluateAll(nodes => Promise.all(nodes.map(async img => {
      if (!(img instanceof HTMLImageElement)) throw new Error('Expected a gallery image');
      await img.decode();
      const { x, y } = img.getBoundingClientRect();
      return { x, y, width: img.naturalWidth, height: img.naturalHeight };
    })));
    expect(new Set(tiles.map(tile => tile.x)).size).toBe(columns);
    expect(new Set(tiles.map(tile => tile.y)).size).toBe(6 / columns);
    for (const tile of tiles) expect(tile).toMatchObject({ width: 96, height: 72 });
  }
});

test('phone layout keeps a clear path and honors reduced motion', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/mockup');
  await expect(page.getByRole('button', { name: /Play walk|Pause walk/ })).toHaveCount(0);
  await expect(page.locator('.walker img')).toBeVisible();
  const path = await page.locator('.route').boundingBox();
  const card = await page.locator('.project').first().boundingBox();
  expect(card!.x - path!.x).toBeGreaterThanOrEqual(23);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  await page.getByRole('link', { name: 'Log in' }).click();
  await expect(page).toHaveURL('/login');
  await expect(page.locator('canvas')).toHaveCount(0);
});

test('sunrise and sunset apply across navigation and reloads', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const sky = () => page.locator('html').getAttribute('data-sky');
  await page.getByRole('button', { name: /Switch to sunrise/ }).click();
  expect(await sky()).toBe('sunrise');
  await page.getByRole('link', { name: 'Log in' }).click();
  await expect(page).toHaveURL('/login');
  await page.reload();
  expect(await sky()).toBe('sunrise');
  await page.getByRole('button', { name: /Switch to sunset/ }).click();
  expect(await sky()).toBe('sunset');
  await page.reload();
  await expect(page.getByRole('button', { name: /Switch to sunrise/ })).toBeVisible();
});

test('sky animates the tower in both themes and keeps shooting stars at sunset', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  const sky = page.locator('.land svg');
  const animated = (selector: string) => sky.locator(selector).first().evaluate(el => el.getAnimations().length > 0);
  await expect(sky).toBeVisible();
  expect(await animated('.star')).toBe(true);
  expect(await animated('.beacon')).toBe(true);
  expect(await animated('.windows')).toBe(true);
  const pass = await sky.locator('.meteor').first().evaluate(el => {
    const animation = el.getAnimations()[0];
    animation.pause();
    const start = Number(animation.effect!.getTiming().delay);
    animation.currentTime = start + 400;
    const first = el.getBoundingClientRect();
    animation.currentTime = start + 1000;
    const second = el.getBoundingClientRect();
    const visible = Number(getComputedStyle(el).opacity) > 0;
    animation.currentTime = start + 3000;
    return second.left < first.left && second.top > first.top && visible && getComputedStyle(el).opacity === '0';
  });
  expect(pass).toBe(true);
  await page.getByRole('button', { name: /Switch to sunrise/ }).click();
  expect(await animated('.star')).toBe(false);
  expect(await animated('.meteor')).toBe(false);
  expect(await animated('.beacon')).toBe(true);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.getByRole('button', { name: /Switch to sunset/ }).click();
  await expect.poll(() => sky.evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0);
});
