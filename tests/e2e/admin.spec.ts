import { test, expect } from '@playwright/test';

test('anonymous admin requests go to login', async ({ page }) => {
  await page.goto('/admin?tab=photos');
  await expect(page).toHaveURL('/login');
  await expect(page.getByRole('button', { name: 'Sign in with Google' })).toBeVisible();
});

test('an administrator can see their name and log out', async ({ page }) => {
  const email = process.env.E2E_ADMIN_EMAIL;
  const password = process.env.E2E_ADMIN_PASSWORD;
  test.skip(!email || !password, 'Requires an existing Firebase test administrator.');
  await page.goto('/login');
  await page.getByText('See other options', { exact: true }).click();
  await page.getByLabel('Email', { exact: true }).fill(email!);
  await page.getByLabel('Password', { exact: true }).fill(password!);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL('/admin');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/\S/);
  await expect(page.locator('main form, main input, main textarea')).toHaveCount(0);
  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('link', { name: 'Log in' })).toBeVisible();
});
