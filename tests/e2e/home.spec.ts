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
  await page.getByRole('button', { name: 'By the water' }).click();
  await expect(page.locator('dialog img')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('link', { name: 'Back to top', exact: false }).click();
  await expect(page.getByRole('heading', { name: 'Westin Perry.' })).toBeInViewport();
});

test('phone layout keeps a clear path and honors reduced motion', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/mockup');
  await expect(page.getByRole('button', { name: 'Play walk' })).toBeVisible();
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
