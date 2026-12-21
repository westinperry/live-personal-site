import { expect, test } from '@playwright/test';

for (const width of [1280, 390, 320]) {
  test(`About is the single public page at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/about');
    await expect(page).toHaveURL('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('A little context.');
    const nav = page.getByRole('navigation', { name: 'Main navigation' });
    await expect(nav.getByRole('link')).toHaveText(['About', 'Log in']);
    await expect(nav.getByRole('link', { name: 'About' })).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('[data-landing]')).toHaveCount(1);
    await expect(page.locator('a[href^="/photos"],a[href="/log"],a[href^="/tools"]')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await nav.getByRole('link', { name: 'Log in' }).click();
    await expect(page).toHaveURL('/login');
    await nav.getByRole('link', { name: 'About' }).click();
    await expect(page).toHaveURL('/');
  });
}

test('removed pages and tool APIs are unavailable at their old URLs', async ({ request }) => {
  for (const url of ['/photos', '/photos/1', '/log', '/tools', '/tools/budget', '/tools/budget/api/catalog', '/%74ools/budget']) {
    const response = await request.get(url, { maxRedirects: 0 });
    expect(response.status(), url).toBe(404);
  }
});
