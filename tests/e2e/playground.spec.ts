import { expect, test } from '@playwright/test';

test('opens the playground from a narrow homepage and switches movement and animation controls', async ({ page }) => {
  test.setTimeout(75000);
  await page.setViewportSize({ width: 320, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  for (const item of await nav.locator('a, button').all()) {
    await expect(item).toBeInViewport({ ratio: 1 });
  }
  await nav.getByRole('link', { name: 'Playground' }).click();
  await expect(page).toHaveURL('/playground');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Companion playground.');
  await expect(page.getByRole('slider', { name: /destination/ })).toBeAttached();
  await expect(page.locator('[data-station]')).toHaveCount(2);

  const speed = page.getByLabel('Walk speed');
  await speed.fill('1.6');
  await expect(page.locator('output')).toHaveText('1.6×');
  await page.getByRole('button', { name: 'Free', exact: true }).click();
  await expect(page.locator('.route.free')).toBeAttached();
  await page.getByLabel('Character', { exact: true }).selectOption('Robot');
  const animation = page.getByLabel('Animation', { exact: true });
  await expect(animation).toHaveValue('greet');
  await expect(animation.locator('option:checked')).toHaveText('Wave');
  await page.getByRole('button', { name: 'Play animation' }).click();
  await expect(page.locator('.walker canvas')).toBeVisible({ timeout: 25000 });
  await expect(page.locator('.walker')).toHaveAttribute('data-interacting', 'preview');
  await expect(page.locator('.walker')).toHaveAttribute('data-phase', 'idle', { timeout: 15000 });
  await page.getByRole('button', { name: 'Reset' }).click();
  await expect(page.getByLabel('Character', { exact: true })).toHaveValue('Alchemist');
  await expect(speed).toHaveValue('1');
  await expect(animation).toHaveValue('inspect');
  await expect(page.getByRole('button', { name: 'Trail' })).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
