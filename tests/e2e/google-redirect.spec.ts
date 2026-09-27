import { test, expect } from '@playwright/test';

for (const mobile of [true, false]) {
  test(`Google redirect completes after ${mobile ? 'mobile tap' : 'blocked desktop popup'}`, async ({ page }) => {
    // Emulate HTTPS auth policy; Google and helper navigation are mocked below.
    await page.route('**/src/lib/auth/browser-config.ts*', route => route.fulfill({
      contentType: 'application/javascript',
      body: `export function browserAuthConfig() { return {authDomain: 'westinperry.com', redirectSupported: true}; }`
    }));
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

test('Firebase helper configuration is available through the server hook', async ({ request }) => {
  const response = await request.get('/__/firebase/init.json');
  expect(response.status()).toBe(200);
  const config = await response.json();
  expect(Object.keys(config).sort()).toEqual(['apiKey', 'authDomain', 'projectId']);
  expect(config.authDomain).toBe('127.0.0.1:5173');
  expect(config.apiKey).toBeTruthy();
  expect(response.headers()['cache-control']).toBe('no-store');
});

test('redirect initialization failure does not leave Google sign-in disabled', async ({ page }) => {
  await page.route('**/firebase_auth.js*', route => route.fulfill({
    contentType: 'application/javascript',
    body: `
      export const inMemoryPersistence = {}, browserPopupRedirectResolver = {};
      export const initializeAuth = () => ({}), getAuth = initializeAuth;
      export async function getRedirectResult() { throw {code: 'auth/network-request-failed'}; }
    `
  }));
  await page.goto('/login');
  await expect(page.getByRole('alert')).toContainText('Sign-in is temporarily unavailable');
  await expect(page.getByRole('button', { name: 'Sign in with Google' })).toBeEnabled();
});


test('HTTP local sign-in uses a hosted popup without redirecting to HTTPS localhost', async ({ page }) => {
  await page.route('**/firebase_auth.js*', route => route.fulfill({
    contentType: 'application/javascript',
    body: `
      export const inMemoryPersistence = {}, browserPopupRedirectResolver = {};
      export const initializeAuth = (app) => { sessionStorage.setItem('helper-domain', app.options.authDomain); return {}; }, getAuth = initializeAuth;
      export class GoogleAuthProvider { setCustomParameters() {} }
      export async function getRedirectResult() { return null; }
      export async function signInWithPopup() { throw {code: 'auth/popup-blocked'}; }
      export async function signOut() {}
      export async function signInWithRedirect() { throw new Error('Unexpected redirect on HTTP'); }
    `
  }));
  await page.goto('/login');
  await page.getByRole('button', { name: 'Sign in with Google' }).click();
  await expect(page.getByRole('alert')).toContainText('HTTPS development server');
  await expect(page.getByRole('button', { name: 'Sign in with Google' })).toBeEnabled();
  expect(await page.evaluate(() => sessionStorage.getItem('helper-domain'))).not.toBe('127.0.0.1:5173');
  await expect(page).toHaveURL('http://127.0.0.1:5173/login');
});
