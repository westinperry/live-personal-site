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

test('scrolling mid-entrance redirects the same walk to the camera', async ({ page }) => {
  await page.goto('/');
  const canvas = page.locator('.companion[data-entry] canvas:visible');
  await canvas.waitFor();
  const states = await canvas.evaluate(async (node) => {
    const host = node.closest<HTMLElement>('.companion')!;
    const frame = () => new Promise(requestAnimationFrame);
    const state = () => [host.dataset.entry, host.dataset.phase, host.dataset.stop];
    await frame();
    await frame();
    const start = state();
    window.scrollTo({ top: 210, behavior: 'instant' });
    await frame();
    await frame();
    const moved = state();
    document.querySelector('[data-landing=camera]')!.scrollIntoView({ block: 'start', behavior: 'instant' });
    await frame();
    await frame();
    return [start, moved, state()];
  });
  expect(states).toEqual([
    ['bottom-right', 'walking', 'fence'],
    ['bottom-right', 'walking', 'fence'],
    ['bottom-right', 'walking', 'camera']
  ]);
  await idle(page, 'camera');
  await expect(scene(page)).not.toHaveAttribute('data-entry');
});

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
  await page.goto('/log');
  await loading;
  await page.addStyleTag({ content: 'body { min-height: 250vh }' });
  const host = scene(page);
  const canvas = host.locator('canvas');
  const scroll = async (top: number) => {
    await page.evaluate((top) => scrollTo({ top, behavior: 'instant' }), top);
    if (top) await expect(host).not.toHaveAttribute('data-stop');
    else await expect(host).toHaveAttribute('data-stop', 'laptop');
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
  await idle(page, 'laptop');
  await expect(canvas).toHaveAttribute('data-original', 'yes');
});

test('one actor across navigation, interrupted actions and viewer suspension', async ({ page }) => {
  test.setTimeout(120000);
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  await page.goto('/');
  await idle(page, 'fence');
  await page.locator('canvas').evaluate((n) => (n.dataset.first = 'yes'));
  await choose(page, 'Say hi');
  await expect(scene(page)).toContainText('Westin');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Companion choices' })).toBeFocused();
  await idle(page, 'fence');
  await choose(page, 'Juggle');
  await expect(scene(page)).toHaveAttribute('data-phase', 'acting');
  await page.locator('#home-content').evaluate((n) => n.scrollIntoView());
  await idle(page, 'camera');
  await page.locator('.prop').click();
  await expect(scene(page)).toContainText('Click.');
  await page.waitForTimeout(950);
  await page.locator('[data-landing=laptop]').evaluate((n) => n.scrollIntoView({ block: 'center' }));
  await idle(page, 'laptop');
  await choose(page, 'Latest update');
  await expect(scene(page)).toContainText('Added three photos');
  await page.keyboard.press('Escape');
  await choose(page, 'Use the laptop');
  await expect(scene(page)).toHaveAttribute('data-phase', 'acting');
  await page.locator('header a[href="/photos"]').click();
  await expect(scene(page)).toHaveAttribute('data-entry', 'bottom-right');
  await expect(scene(page)).toHaveAttribute('data-phase', 'walking');
  await idle(page, 'camera');
  await expect(scene(page)).not.toHaveAttribute('data-entry');
  await choose(page, 'About these photos');
  await expect(scene(page)).toContainText('road');
  await page.locator('.photo-link').first().click();
  await expect(scene(page)).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(page.locator('.photo-link').first()).toBeFocused();
  await idle(page, 'camera');
  await expect(scene(page)).not.toHaveAttribute('data-entry');
  expect(requests.some((u) => /friend\.ts|githubusercontent|RobotExpressive/.test(u))).toBe(false);
  await page.locator('header a[href="/about"]').click();
  await idle(page, 'friend');
  await choose(page, 'Meet my Samoyed');
  await expect(scene(page)).toContainText('This is my Samoyed.');
  await page.keyboard.press('Escape');
  await choose(page, 'Pet the dog');
  await page.locator('header a[href="/log"]').click();
  await idle(page, 'laptop');
  await expect(page.locator('canvas')).toHaveAttribute('data-first', 'yes');
  await expect(scene(page)).not.toContainText(/dog|Samoyed/);
  expect(requests.filter((u) => u.endsWith(model))).toHaveLength(1);
  await page.goBack();
  await expect(scene(page)).toHaveAttribute('data-entry', 'bottom-right');
  await idle(page, 'friend');
  await page.goForward();
  await idle(page, 'laptop');
  await page.locator('header a[href="/login"]').click();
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
  await page.getByRole('button', { name: 'Menu' }).click();
  await expect(scene(page)).toBeHidden();
  await page.getByRole('button', { name: 'Menu' }).click();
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
    await page.goto('/photos');
    await expect(scene(page)).toHaveAttribute('data-phase', 'still', { timeout: 10000 });
    await expect(scene(page)).not.toHaveAttribute('data-entry');
    await expect(scene(page).getByRole('img')).toBeVisible();
    if (hasBeach) await expect(scene(page).getByRole('img')).toHaveAttribute('src', '/companion/beach.png');
    await choose(page, 'Take a picture');
    await expect(scene(page)).toContainText('Click.');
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
  await page.locator('header a[href="/log"]').click();
  await idle(page, 'laptop');
  release();
  await page.waitForLoadState('networkidle');
  await idle(page, 'laptop');
  await page.locator('.trigger').click();
  await expect(scene(page)).not.toContainText('Samoyed');
});

test('walks away from a partially clipped station in either scroll direction', async ({ page }) => {
  test.setTimeout(90000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await idle(page, 'fence');
  const scroll = async (top: number) => {
    await page.evaluate((top) => scrollTo({ top, behavior: 'instant' }), top);
    await page.waitForTimeout(260);
  };
  const fence = await page.locator('[data-landing=fence]').boundingBox();
  const camera = await page.locator('[data-landing=camera]').boundingBox();
  const exit = Math.ceil(fence!.y);
  await scroll(exit);
  await expect(scene(page)).toHaveAttribute('data-stop', 'fence');
  await scroll(exit + Math.round(fence!.height / 2));
  await expect(page.locator('[data-landing=fence]')).toBeInViewport();
  await expect(scene(page)).toHaveAttribute('data-phase', 'walking');
  await idle(page, 'camera');
  await scroll(exit + 12);
  await expect(scene(page)).toHaveAttribute('data-phase', 'idle');

  const reverseExit = Math.ceil(camera!.y + camera!.height - 800);
  await scroll(reverseExit);
  await expect(scene(page)).toHaveAttribute('data-stop', 'camera');
  await scroll(reverseExit - Math.round(camera!.height / 2));
  await expect(page.locator('[data-landing=camera]')).toBeInViewport();
  await expect(scene(page)).toHaveAttribute('data-phase', 'walking');
  await idle(page, 'fence');
  await scroll(0);
  await expect(scene(page)).toHaveAttribute('data-phase', 'idle');
});

test('a fast phone scroll leads to a corner until the next station fits', async ({ page }) => {
  test.setTimeout(90000);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/');
  await idle(page, 'fence');
  const camera = page.locator('[data-landing=camera]');
  const laptop = page.locator('[data-landing=laptop]');
  await camera.evaluate((n) => n.scrollIntoView({ block: 'start', behavior: 'instant' }));
  await idle(page, 'camera');
  const canvas = page.locator('canvas');
  await canvas.evaluate((n) => (n.dataset.original = 'true'));
  // If we stop with just the bottom of the camera visible there is no
  // usable station. He should walk clear of it instead of staying cut off.
  await page.evaluate(() => scrollBy({ top: 90, behavior: 'instant' }));
  await expect(camera).toBeInViewport();
  await expect(scene(page)).toHaveAttribute('data-phase', 'waiting');
  await expect(scene(page)).not.toHaveAttribute('data-stop');

  for (const [name, station] of [['laptop', laptop], ['camera', camera]] as const) {
    const from = await camera.boundingBox();
    const to = await laptop.boundingBox();
    const gap = (from!.y + from!.height + to!.y - 740) / 2;
    await page.evaluate((top) => scrollBy({ top, behavior: 'instant' }), gap);
    await expect(camera).not.toBeInViewport();
    await expect(laptop).not.toBeInViewport();
    await expect(scene(page)).toHaveAttribute('data-phase', 'walking');
    await expect(scene(page)).toHaveAttribute('data-phase', 'waiting');
    await expect(scene(page)).not.toHaveAttribute('data-stop');
    await expect(canvas).toBeInViewport({ ratio: 0.99 });
    await expect(page.locator('.trigger')).toBeHidden();
    // A partly visible prop must not pull him out of the corner.
    await station.evaluate((n, down) => {
      const { top, height } = n.getBoundingClientRect();
      scrollBy({ top: top - (down ? innerHeight - height / 2 : -height / 2), behavior: 'instant' });
    }, name === 'laptop');
    await expect(station).toBeInViewport();
    await expect(station).not.toBeInViewport({ ratio: 1 });
    await expect(scene(page)).toHaveAttribute('data-phase', 'waiting');
    await expect(scene(page)).not.toHaveAttribute('data-stop');
    await station.evaluate((n) => n.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await expect(scene(page)).toHaveAttribute('data-phase', 'walking');
    await expect(canvas).toHaveAttribute('data-original', 'true');
    await idle(page, name);
  }
});
