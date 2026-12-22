import { expect, test } from '@playwright/test';

for (const width of [1280, 390, 320]) {
  test(`The homepage keeps About, projects and photos on one page at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/about');
    await expect(page).toHaveURL('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Westin Perry.');
    const nav = page.getByRole('navigation', { name: 'Main navigation' });
    await expect(nav.getByRole('link')).toHaveText(['Projects', 'Photos', 'Log in']);
    await nav.getByRole('button', { name: 'About' }).click();
    await expect(page.getByRole('dialog', { name: 'About me' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-station]')).toHaveCount(3);
    await expect(page.locator('a[href^="/photos"],a[href="/log"],a[href^="/tools"]')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await nav.getByRole('link', { name: 'Log in' }).click();
    await expect(page).toHaveURL('/login');
    await page.getByRole('link', { name: 'Westin Perry home' }).click();
    await expect(page).toHaveURL('/');
  });
}

test('removed pages and tool APIs are unavailable at their old URLs', async ({ request }) => {
  for (const url of ['/photos', '/photos/1', '/log', '/tools', '/tools/budget', '/tools/budget/api/catalog', '/%74ools/budget']) {
    const response = await request.get(url, { maxRedirects: 0 });
    expect(response.status(), url).toBe(404);
  }
});
