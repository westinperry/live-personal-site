import { afterEach, expect, it, vi } from 'vitest';
import { callService } from '../src/lib/server/football/service';
const user = { id: 2, email: null, displayName: null, isAdmin: false };
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
it('forwards server-derived identity without browser credentials', async () => {
  vi.stubEnv('FOOTBALL_SERVICE_URL', 'http://127.0.0.1:8000');
  vi.stubEnv('FOOTBALL_SERVICE_KEY', 'x'.repeat(48));
  const fetcher = vi.fn().mockResolvedValue(Response.json({ coverage: [] }));
  vi.stubGlobal('fetch', fetcher);
  await callService('catalog', 'GET', '', null, user, null);
  const [url, options] = fetcher.mock.calls[0];
  expect(url.toString()).toBe('http://127.0.0.1:8000/api/catalog');
  expect(options.headers.Cookie).toBeUndefined();
  expect(JSON.parse(Buffer.from(options.headers['X-Football-Identity'], 'base64url').toString())).toEqual({ id: 2, is_admin: false });
  expect(options.redirect).toBe('error');
});
it('requires HTTPS for a remote service and rejects unknown proxy targets', async () => {
  vi.stubEnv('FOOTBALL_SERVICE_URL', 'http://remote.example');
  vi.stubEnv('FOOTBALL_SERVICE_KEY', 'x'.repeat(48));
  await expect(callService('catalog', 'GET', '', null, user, null)).rejects.toMatchObject({ status: 503 });
  await expect(callService('../private', 'GET', '', null, user, null)).rejects.toMatchObject({ status: 404 });
});
