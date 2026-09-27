import { afterEach, expect, it, vi } from 'vitest';
import { proxyFirebaseAuth } from '../src/lib/server/auth/proxy';
afterEach(() => vi.unstubAllEnvs());
it('forwards callback body and query to a fixed Firebase host without app cookies', async () => {
  vi.stubEnv('PUBLIC_FIREBASE_PROJECT_ID', 'personal-website-751b9');
  const url = new URL('https://westinperry.com/__/auth/handler?state=abc');
  const fetcher = vi.fn().mockResolvedValue(new Response('helper', { headers: { 'content-type': 'text/html', 'set-cookie': 'secret=value', 'content-encoding': 'gzip' } }));
  const response = await proxyFirebaseAuth(new Request(url, { method: 'POST', body: 'code=123', headers: { cookie: 'westin_session=private', 'content-type': 'application/x-www-form-urlencoded' } }), url, fetcher);
  const [target, options] = fetcher.mock.calls[0];
  expect(String(target)).toBe('https://personal-website-751b9.firebaseapp.com/__/auth/handler?state=abc');
  expect(options.headers.has('cookie')).toBe(false);
  expect(new TextDecoder().decode(options.body)).toBe('code=123');
  expect(response.headers.has('set-cookie')).toBe(false);
  expect(response.headers.has('content-encoding')).toBe(false);
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(await response.text()).toBe('helper');
});
it('fails closed when Firebase is unavailable', async () => {
  vi.stubEnv('PUBLIC_FIREBASE_PROJECT_ID', 'personal-website-751b9');
  const url = new URL('https://westinperry.com/__/auth/iframe');
  expect((await proxyFirebaseAuth(new Request(url), url, vi.fn().mockRejectedValue(new Error('network')))).status).toBe(502);
});
it('serves same-origin public config even when Firebase Hosting has no init.json', async () => {
  vi.stubEnv('PUBLIC_FIREBASE_PROJECT_ID', 'personal-website-751b9');
  vi.stubEnv('PUBLIC_FIREBASE_API_KEY', 'public-test-key');
  vi.stubEnv('FIREBASE_PRIVATE_KEY', 'must-not-be-exposed');
  const url = new URL('https://westinperry.com/__/firebase/init.json');
  const fetcher = vi.fn();
  const response = await proxyFirebaseAuth(new Request(url), url, fetcher);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ apiKey: 'public-test-key', projectId: 'personal-website-751b9', authDomain: 'westinperry.com' });
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(fetcher).not.toHaveBeenCalled();
});
