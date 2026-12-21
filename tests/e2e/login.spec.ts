import { test, expect } from '@playwright/test';

for (const width of [1280, 390]) {
  test(`Google is primary and email options expand at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/login');
    await expect(page.getByRole('button', { name: 'Sign in with Google', exact: true })).toBeVisible();
    await expect(page.getByLabel('Email', { exact: true })).toBeHidden();
    await page.getByText('See other options', { exact: true }).click();
    await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Create an account' })).toHaveCount(0);
  });
}

test('email login exchanges the ID token without forwarding credentials', async ({ page }) => {
  let exchanged = '';
  await page.route('**/firebase_auth.js*', route => route.fulfill({
    contentType: 'application/javascript',
    body: `
      export const inMemoryPersistence = {}, browserPopupRedirectResolver = {};
      export const initializeAuth = () => ({}), getAuth = initializeAuth;
      export class GoogleAuthProvider { setCustomParameters() {} }
      export async function getRedirectResult() { return null; }
      export async function signInWithEmailAndPassword(auth, email, password) {
        if (email !== 'member@example.com' || password !== 'test-password') throw new Error();
        return {user: {getIdToken: async () => 'mock-email-token'}};
      }
      export async function signOut() {}
    `
  }));
  await page.route('**/login?/login', async route => {
    exchanged = route.request().postData() ?? '';
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ type: 'redirect', status: 303, location: '/' }) });
  });
  await page.goto('/login?next=/tools/budget');
  await page.getByText('See other options', { exact: true }).click();
  await page.getByLabel('Email', { exact: true }).fill('member@example.com');
  await page.getByLabel('Password', { exact: true }).fill('test-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL('/');
  expect(exchanged).toContain('mock-email-token');
  expect(exchanged).not.toMatch(/test-password|member@example.com|tools/);
});
