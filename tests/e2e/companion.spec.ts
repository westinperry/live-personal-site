import { existsSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const hasBeach = existsSync('src/lib/companion/characters/generated/beach.json');
const model = hasBeach ? 'Beach.bin' : 'Rogue.glb';
const scene = (page: Page) => page.locator('.companion');
async function idle(page: Page, stop: string) {
  await expect(scene(page)).toHaveAttribute('data-stop', stop);
  // At a steady walk, a full phone viewport can take over 16 seconds.
  await expect(scene(page)).toHaveAttribute('data-phase', 'idle', { timeout: 25000 });
  await expect(page.locator('canvas')).toHaveCount(1);
}
async function choose(page: Page, name: string) {
  await page.getByRole('button', { name: 'Companion choices' }).click();
  await page.locator('.panel').getByRole('button', { name }).click();
}

test('a lone station keeps one walker through loading, scrolling and a corner wait', async ({ page }) => {
  test.setTimeout(60000);
  await page.setViewportSize({ width: 480, height: 640 });
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/' + model, async (route) => {
    await gate;
    await route.continue();
  });
  const loading = page.waitForRequest('**/' + model);
  await page.goto('/');
  await loading;
  await page.addStyleTag({ content: 'body { min-height: 250vh } .shell { min-height: 100vh }' });
  const host = scene(page);
  const canvas = host.locator('canvas');
  const scroll = async (top: number) => {
    await page.evaluate((top) => scrollTo({ top, behavior: 'instant' }), top);
    if (top) await expect(host).not.toHaveAttribute('data-stop');
    else await expect(host).toHaveAttribute('data-stop', 'friend');
  };
  await canvas.evaluate((el) => (el.dataset.original = 'yes'));
  try {
    await scroll(800);
    await scroll(0);
    await scroll(800);
  } finally {
    release();
  }
  await expect(canvas).toBeVisible();
  await expect(host).toHaveAttribute('data-entry', 'bottom-right');
  await scroll(0);
  await expect(host).toHaveAttribute('data-phase', 'walking');
  await scroll(800);
  await expect(host).toHaveAttribute('data-phase', 'waiting', { timeout: 15000 });
  await expect(host).not.toHaveAttribute('data-entry');
  await scroll(0);
  await expect(host).toHaveAttribute('data-phase', 'walking');
  await expect(host).not.toHaveAttribute('data-entry');
  await idle(page, 'friend');
  await expect(canvas).toHaveAttribute('data-original', 'yes');
});

test('the About companion can greet the dog and leaves on login', async ({ page }) => {
  test.setTimeout(45000);
  await page.goto('/');
  await idle(page, 'friend');
  await choose(page, 'Meet my Samoyed');
  await expect(scene(page)).toContainText('This is my Samoyed.');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Companion choices' })).toBeFocused();
  await choose(page, 'Pet the dog');
  await expect(scene(page)).toHaveAttribute('data-phase', 'acting');
  await page.getByRole('link', { name: 'Log in' }).click();
  await expect(page).toHaveURL('/login');
  await expect(scene(page)).toHaveCount(0);
  await expect(page.locator('canvas')).toHaveCount(0);
});

test('private entry and reduced motion avoid the renderer, preference survives reload', async ({
  page
}) => {
  const graphics: string[] = [];
  page.on('request', (r) => {
    if (/\.glb|Scene\.svelte|threlte|three\.js/.test(r.url())) graphics.push(r.url());
  });
  for (const route of ['/tools/budget', '/admin', '/login', '/photos/999999']) {
    await page.goto(route);
    await expect(scene(page)).toHaveCount(0);
  }
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/about');
  await expect(scene(page)).toHaveAttribute('data-phase', 'still');
  await expect(scene(page)).not.toHaveAttribute('data-entry');
  await choose(page, 'Pet the dog');
  await expect(scene(page)).toContainText('scratch');
  await page.getByRole('button', { name: 'Hide companion' }).click();
  await page.reload();
  await page.setViewportSize({ width: 740, height: 360 });
  await page.locator('[data-landing=friend]').scrollIntoViewIfNeeded();
  await expect(page.getByRole('button', { name: 'Show companion' })).toBeVisible();
  await page.setViewportSize({ width: 500, height: 800 });
  await page.getByRole('button', { name: 'Show companion' }).click();
  await expect(scene(page).getByRole('img')).toBeVisible();
  expect(graphics).toEqual([]);
});

for (const failure of ['WebGL', 'model', 'texture'])
  test('accessible fallback on failed ' + failure, async ({ page }) => {
    if (failure === 'WebGL')
      await page.addInitScript(() => {
        HTMLCanvasElement.prototype.getContext = () => null;
      });
    if (failure === 'model') await page.route('**/' + model, (r) => r.abort());
    if (failure === 'texture')
      await page.addInitScript(() => {
        window.createImageBitmap = async () => {
          throw Error('decode failed');
        };
      });
    await page.goto('/');
    await expect(scene(page)).toHaveAttribute('data-phase', 'still', { timeout: 10000 });
    await expect(scene(page)).not.toHaveAttribute('data-entry');
    await expect(scene(page).getByRole('img')).toBeVisible();
    if (hasBeach) await expect(scene(page).getByRole('img')).toHaveAttribute('src', '/companion/beach.png');
    await choose(page, 'Pet the dog');
    await expect(scene(page)).toContainText('scratch');
  });

test('leaving About during its delayed module load never revives that scene', async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/friend.ts*', async (route) => {
    await gate;
    await route.continue();
  });
  const pending = page.waitForRequest('**/friend.ts*');
  await page.goto('/about');
  await pending;
  await page.getByRole('link', { name: 'Log in' }).click();
  release();
  await page.waitForLoadState('networkidle');
  await expect(page).toHaveURL('/login');
  await expect(scene(page)).toHaveCount(0);
  await expect(page.locator('canvas')).toHaveCount(0);
});
