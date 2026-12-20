import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ validateSession: vi.fn() }));
vi.mock('../src/lib/server/auth/session', () => ({ validateSession: mocks.validateSession }));
import { handle } from '../src/hooks.server';
import { toolsDestination } from '../src/lib/server/auth/tools';
const user = { id: 7, email: 'member@example.com', displayName: 'Member', isAdmin: false };
function event(path: string, method = 'GET', body?: unknown, identity: typeof user | null = user) {
  const url = new URL('https://example.com/tools/budget/api/' + path);
  return {
    url,
    params: { path: path.split('?')[0] },
    locals: { user: identity },
    cookies: {},
    request: new Request(url, {
      method,
      headers: { origin: url.origin, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    })
  } as never;
}
beforeEach(() => {
  vi.resetAllMocks();
});
describe('Tools boundary', () => {
  it.each(['/tools', '/tools/budget', '/tools/new-tool', '/%74ools/budget'])(
    'protects %s before resolution',
    async (path) => {
      mocks.validateSession.mockResolvedValue(null);
      const resolve = vi.fn();
      const e = {
        url: new URL('https://example.com' + path),
        locals: {},
        cookies: {},
        request: new Request('https://example.com' + path)
      };
      const response = await handle({ event: e, resolve } as never);
      expect(response.status).toBe(303);
      expect(response.headers.get('location')).toBe('/login?next=' + encodeURIComponent(path));
      expect(resolve).not.toHaveBeenCalled();
    }
  );
  it('returns 401 JSON for anonymous APIs', async () => {
    const response = await handle({ event: event('catalog'), resolve: vi.fn() } as never);
    expect(response.status).toBe(401);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
  });
  it('allows an ordinary member and prevents response caching', async () => {
    mocks.validateSession.mockResolvedValue(user);
    const response = await handle({
      event: event('catalog'),
      resolve: () => new Response('{}')
    } as never);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
  });
  it.each([
    'https://evil.example/tools',
    '//evil.example/tools',
    '/tools/../admin',
    '/tools/budget/api/sync',
    '/tools\\evil',
    '/tools/%5cevil',
    '/toolshed'
  ])('rejects unsafe return destination %s', (next) => expect(toolsDestination(next)).toBeNull());
  it('keeps nested Tools URLs', () =>
    expect(toolsDestination('/tools/budget?month=2025-04')).toBe('/tools/budget?month=2025-04'));
});
