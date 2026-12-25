import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

const modelPath = fileURLToPath(new URL('../../static/companion/models/Alchemist.glb', import.meta.url));

test('previews a local model and restores its clip mapping after JSON import', async ({ page }) => {
  test.setTimeout(90_000);
  const pageErrors: string[] = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/playground');
  await expect(page.locator('[data-station=fire]')).toBeVisible({ timeout: 25_000 });

  const sections = page.getByRole('navigation', { name: 'Editor sections' });
  const modelTab = sections.getByRole('button', { name: 'Model', exact: true });
  const sceneTab = sections.getByRole('button', { name: 'Scene', exact: true });
  const modelInput = page.getByLabel('Local model (.glb)');
  const idle = page.getByLabel('Idle', { exact: true });
  const walk = page.getByLabel('Walk', { exact: true });
  const interaction = page.getByLabel('Interaction', { exact: true });
  const apply = page.getByRole('button', { name: 'Apply model' });
  const character = page.getByLabel('Character', { exact: true });
  const animation = page.getByLabel('Animation', { exact: true });

  await modelTab.click();
  await expect(modelInput).toBeVisible({ timeout: 10_000 });
  await modelInput.setInputFiles(modelPath);
  await expect(idle).toBeVisible({ timeout: 15_000 });
  await idle.selectOption('idle_loop');
  await walk.selectOption('walk_loop');
  await interaction.selectOption('inspect_potion_loop');
  await apply.click();
  await expect(page.getByText('Alchemist.glb applied.')).toBeVisible();

  await sceneTab.click();
  await expect(character).toHaveValue('Custom');
  await animation.selectOption('greet');
  await page.getByRole('button', { name: 'Play animation' }).click();
  await expect(page.locator('.walker canvas')).toBeVisible({ timeout: 25_000 });
  await expect(page.locator('.walker')).toHaveAttribute('data-interacting', 'preview');

  const downloadEvent = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export JSON' }).click();
  const download = await downloadEvent;
  const exported = await readFile(await download.path());
  expect(JSON.parse(exported.toString())).toMatchObject({
    character: 'Custom',
    custom: {
      file: 'Alchemist.glb',
      clips: { idle: 'idle_loop', walk: 'walk_loop', greet: 'inspect_potion_loop' }
    }
  });

  await page.getByRole('button', { name: 'Reset' }).click();
  await expect(character).toHaveValue('Alchemist');
  const fileChooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Import JSON' }).click();
  await (await fileChooser).setFiles({ name: 'companion.json', mimeType: 'application/json', buffer: exported });
  await expect(page.getByText('Configuration imported. Reattach Alchemist.glb in the model controls.')).toBeVisible();
  await modelTab.click();
  await expect(modelInput).toBeVisible({ timeout: 10_000 });
  await modelInput.setInputFiles(modelPath);
  await expect(idle).toBeVisible({ timeout: 15_000 });
  await expect(idle).toHaveValue('idle_loop');
  await expect(walk).toHaveValue('walk_loop');
  await expect(interaction).toHaveValue('inspect_potion_loop');
  await apply.click();

  await sceneTab.click();
  await expect(character).toHaveValue('Custom');
  await animation.selectOption('greet');
  await page.getByRole('button', { name: 'Play animation' }).click();
  await expect(page.locator('.walker canvas')).toBeVisible({ timeout: 25_000 });
  expect(pageErrors).toEqual([]);
});
