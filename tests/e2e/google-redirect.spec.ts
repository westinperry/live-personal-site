import { test, expect } from '@playwright/test';

for (const mobile of [true, false]) {
  test(`Google redirect completes after ${mobile ? 'mobile tap' : 'blocked desktop popup'}`, async ({ page }) => {
    await page.addInitScript((mobile) => {
      Object.defineProperty(navigator, 'userAgent', { value: mobile ? 'iPhone' : 'Desktop' });
    }, mobile);
    await page.route('**/firebase_auth.js*', route => route.fulfill({
      contentType: 'application/javascript',
      body: `
        export const inMemoryPersistence = {}, browserPopupRedirectResolver = {};
        export const initializeAuth = () => ({}), getAuth = initializeAuth;
        export class GoogleAuthProvider { setCustomParameters() {} }
        export async function signInWithPopup() {
          sessionStorage.setItem('popup-attempted', 'yes');
          throw {code: 'auth/popup-blocked'};
        }
        export async function signInWithRedirect() {
          sessionStorage.setItem('redirect-attempted', 'yes');
          location.assign('/login?mockReturn=1');
          return new Promise(() => {});
        }
        export async function getRedirectResult() {
          return location.search.includes('mockReturn') ? {user: {getIdToken: async () => 'mock-google-token'}} : null;
        }
        export async function signOut() { sessionStorage.setItem('signed-out', 'yes'); }
      `
    }));
    let exchanged = '';
    await page.route('**/login?/login', async route => {
      exchanged = route.request().postData() ?? '';
      await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ type: 'redirect', status: 303, location: '/' }) });
    });
    await page.goto('/login');
    await page.getByRole('button', { name: 'Sign in with Google', exact: true }).click();
    await expect(page).toHaveURL('/');
    expect(exchanged).toContain('mock-google-token');
    expect(await page.evaluate(() => sessionStorage.getItem('popup-attempted'))).toBe(mobile ? null : 'yes');
    expect(await page.evaluate(() => sessionStorage.getItem('redirect-attempted'))).toBe('yes');
    expect(await page.evaluate(() => sessionStorage.getItem('google-sign-in-pending'))).toBeNull();
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem('signed-out'))).toBe('yes');
    await expect(page.getByText('Use email instead')).toHaveCount(0);
  });
}
