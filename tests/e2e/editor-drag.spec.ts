import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import type { CompanionConfig } from '@westinperry/companion';

async function dragByFraction(page: Page, handle: Locator, x: number, y: number) {
  await handle.scrollIntoViewIfNeeded();
  await handle.hover();
  const target = await handle.boundingBox();
  const overlay = await handle.locator('..').boundingBox();
  if (!target || !overlay) throw new Error('The drag handle and overlay must be visible');
  const startX = target.x + target.width / 2;
  const startY = target.y + target.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + x * overlay.width, startY + y * overlay.height, { steps: 5 });
  await page.mouse.up();
}

test('serializes station and waypoint drags and behavior changes', async ({ page }) => {
  test.setTimeout(75_000);
  await page.setViewportSize({ width: 1300, height: 950 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/playground');
  await page.locator('[data-station=fire]').waitFor();

  const fixture: CompanionConfig = {
    version: 1,
    mode: 'trail',
    character: 'Alchemist',
    speed: 1,
    path: [{ x: .15, y: .56 }, { x: .85, y: .56 }],
    smoothing: 0,
    stations: [{ id: 'fire', label: 'Campfire', kind: 'fire', at: .4, x: .75, y: .52 }],
    behavior: { idle: 'look', scroll: 'follow', spawn: 'double-click', autoInteract: false }
  };
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Import JSON' }).click();
  await (await chooser).setFiles({
    name: 'drag-fixture.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fixture))
  });
  await expect(page.getByText('Configuration imported.', { exact: true })).toBeVisible();

  const open = (name: string) => page.getByRole('button', { name, exact: true }).click();
  const campfire = page.getByRole('button', { name: 'Campfire', exact: true });
  await open('Stations');
  // A 21% overlay move spans 30% of the straight trail.
  await dragByFraction(page, campfire, .21, 0);
  await expect(page.getByLabel('Trail position (%)')).toHaveValue('70');

  await open('Path');
  await dragByFraction(page, page.getByRole('button', { name: 'Stage waypoint 1', exact: true }), .08, -.1);
  await expect(page.getByLabel('Horizontal (%)')).toHaveValue('23');
  await expect(page.getByLabel('Vertical (%)')).toHaveValue('46');

  await open('Scene');
  await open('Free');
  await open('Stations');
  await dragByFraction(page, campfire, -.2, .12);
  await expect(page.getByLabel('Horizontal (%)')).toHaveValue('55');
  await expect(page.getByLabel('Vertical (%)')).toHaveValue('64');

  await open('Behavior');
  await page.getByLabel('While idle').selectOption('still');
  await page.getByLabel('On page scroll').selectOption('stay');
  await page.getByLabel('Spawn shortcut').selectOption('disabled');
  await page.getByRole('checkbox', { name: 'Interact when a station comes into view' }).check();

  const download = page.waitForEvent('download');
  await open('Export JSON');
  const config: CompanionConfig = JSON.parse(await readFile(await (await download).path(), 'utf8'));
  expect(config.mode).toBe('pane');
  expect(config.stations).toHaveLength(1);
  expect(config.stations[0]).toMatchObject({
    id: 'fire', at: expect.closeTo(.7), x: expect.closeTo(.55), y: expect.closeTo(.64)
  });
  expect(config.path).toEqual([
    { x: expect.closeTo(.23), y: expect.closeTo(.46) },
    fixture.path[1]
  ]);
  expect(config.behavior).toEqual({ idle: 'still', scroll: 'stay', spawn: 'disabled', autoInteract: true });
});
