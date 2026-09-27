import { test, expect } from '@playwright/test';

for (const width of [1280, 390]) {
  test(`Google is primary and email options expand at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/login');
    await expect(page.getByRole('button', { name: 'Sign in with Google', exact: true })).toBeVisible();
    await expect(page.getByLabel('Email', { exact: true })).toBeHidden();
    await page.getByText('See other options', { exact: true }).click();
    await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Create an account', exact: true }).click();
    await expect(page.getByLabel('Confirm password')).toBeVisible();
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByLabel('Confirm password')).toHaveCount(0);
  });
}

test('signup validates confirmation, creates a Firebase user, and exchanges only an ID token', async ({ page }) => {
  const now = Math.floor(Date.now() / 1000);
  const token = [ { alg: 'RS256', typ: 'JWT' }, { sub: 'test-member', user_id: 'test-member', email: 'member@example.com', iat: now, exp: now + 3600, auth_time: now, firebase: { sign_in_provider: 'password' } } ]
    .map(value => Buffer.from(JSON.stringify(value)).toString('base64url')).join('.') + '.test';
  let signupCalls = 0;
  let exchanged = '';
  // Mock Firebase: this test must never create a real account.
  await page.route('https://identitytoolkit.googleapis.com/**', async route => {
    const url = route.request().url();
    if (url.includes('accounts:signUp')) {
      signupCalls++;
      expect(route.request().postDataJSON()).toMatchObject({ email: 'member@example.com', password: 'StrongPassword123!' });
      await route.fulfill({ json: { localId: 'test-member', email: 'member@example.com', idToken: token, refreshToken: 'test-refresh', expiresIn: '3600' } });
    } else if (url.includes('accounts:lookup')) {
      await route.fulfill({ json: { users: [{ localId: 'test-member', email: 'member@example.com', emailVerified: false, providerUserInfo: [{ providerId: 'password', email: 'member@example.com', federatedId: 'member@example.com' }] }] } });
    } else {
      await route.fulfill({ json: {} });
    }
  });
  await page.route('**/login?/login', async route => {
    exchanged = route.request().postData() ?? '';
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ type: 'redirect', status: 303, location: '/' }) });
  });
  await page.goto('/login');
  await page.getByText('See other options', { exact: true }).click();
  await page.getByRole('button', { name: 'Create an account', exact: true }).click();
  await page.getByLabel('Email', { exact: true }).fill('member@example.com');
  await page.getByLabel('Password', { exact: true }).fill('StrongPassword123!');
  await page.getByLabel('Confirm password').fill('different');
  const submit = page.getByRole('button', { name: 'Create account', exact: true });
  await expect(submit).toBeEnabled();
  await submit.click();
  await expect(page.getByRole('alert')).toHaveText('Passwords do not match.');
  expect(signupCalls).toBe(0);
  await page.getByLabel('Confirm password').fill('StrongPassword123!');
  await submit.click();
  await expect(page).toHaveURL('/');
  expect(signupCalls).toBe(1);
  expect(exchanged).toContain(token);
  expect(exchanged).not.toContain('StrongPassword123!');
  expect(exchanged).not.toContain('member@example.com');
  expect(exchanged).not.toContain('confirmPassword');
});
