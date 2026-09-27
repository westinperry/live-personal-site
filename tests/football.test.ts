import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ validateSession: vi.fn(), callService: vi.fn(), profile: vi.fn(), saveProfile: vi.fn(), readDraft: vi.fn(), writeDraft: vi.fn() }));
vi.mock('../src/lib/server/auth/session', () => ({ validateSession: mocks.validateSession }));
vi.mock('../src/lib/server/football/repository', () => mocks);
vi.mock('../src/lib/server/football/service', async (original) => ({ ...await original<object>(), callService: mocks.callService }));
import { handle } from '../src/hooks.server';
import { GET, POST, PUT } from '../src/routes/tools/football/api/[...path]/+server';
import { toolsDestination } from '../src/lib/server/auth/tools';
const user = { id: 7, email: 'member@example.com', displayName: 'Member', isAdmin: false };
function event(path: string, method = 'GET', body?: unknown, identity: typeof user | null = user) {
  const url = new URL('https://example.com/tools/football/api/' + path);
  return { url, params: { path: path.split('?')[0] }, locals: { user: identity }, cookies: {},
    request: new Request(url, { method, headers: { origin: url.origin, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body) }) } as never;
}
beforeEach(() => { vi.resetAllMocks(); mocks.callService.mockResolvedValue({ status: 200, data: {} }); mocks.profile.mockResolvedValue(null); });
describe('Tools boundary', () => {
  it.each(['/tools', '/tools/budget', '/tools/football', '/tools/football/replay', '/tools/new-tool', '/%74ools/football'])('protects %s before resolution', async path => {
    mocks.validateSession.mockResolvedValue(null);
    const resolve = vi.fn();
    const e = { url: new URL('https://example.com' + path), locals: {}, cookies: {}, request: new Request('https://example.com' + path) };
    const response = await handle({ event: e, resolve } as never);
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/login?next=' + encodeURIComponent(path));
    expect(resolve).not.toHaveBeenCalled();
  });
  it('returns 401 JSON for anonymous APIs', async () => {
    const response = await handle({ event: event('catalog'), resolve: vi.fn() } as never);
    expect(response.status).toBe(401);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
  });
  it('allows an ordinary member and prevents response caching', async () => {
    mocks.validateSession.mockResolvedValue(user);
    const response = await handle({ event: event('catalog'), resolve: () => new Response('{}') } as never);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
  });
  it.each(['https://evil.example/tools', '//evil.example/tools', '/tools/../admin', '/tools/football/api/sync', '/tools\\evil', '/tools/%5cevil', '/toolshed'])('rejects unsafe return destination %s', next => expect(toolsDestination(next)).toBeNull());
  it('keeps nested Tools URLs', () => expect(toolsDestination('/tools/football/replay?season=2025')).toBe('/tools/football/replay?season=2025'));
});
describe('football API', () => {
  it('checks session independently of the hook', async () => expect((await GET(event('catalog', 'GET', undefined, null))).status).toBe(401));
  it('rejects member sync before contacting the service', async () => {
    expect((await POST(event('sync', 'POST'))).status).toBe(403);
    expect(mocks.callService).not.toHaveBeenCalled();
  });
  it('rejects custom predictors', async () => {
    expect((await POST(event('fantasy/predictions', 'POST', { algorithm_id: 'weekly_edge' }))).status).toBe(400);
    expect(mocks.callService).not.toHaveBeenCalled();
  });
  it('reads only the session owner draft', async () => {
    mocks.readDraft.mockResolvedValue({ draft: null, revision: 0 });
    const result = await GET(event('bets/draft?season=2026&week=3&user_id=999'));
    expect(result.status).toBe(200);
    expect(mocks.readDraft).toHaveBeenCalledWith(7, 2026, 3);
  });
  it('validates selections and ignores forged owners/probabilities', async () => {
    mocks.writeDraft.mockResolvedValue(2);
    const legs = [{ market_id: 'game:spread', side: 'home', line: -3.5 }];
    const result = await PUT(event('bets/draft?season=2026&week=3', 'PUT', { user_id: 999, revision: 1, legs, stake: 10, probability: 1 }));
    expect(result.status).toBe(200);
    expect(mocks.writeDraft).toHaveBeenCalledWith(7, 2026, 3, { legs, stake: 10 }, 1);
    expect(mocks.callService).toHaveBeenCalledWith('bets/evaluate', 'POST', '', { season: 2026, week: 3, legs, stake: 10, pricing: 'model' }, user, null);
  });
  it('reports draft conflicts instead of overwriting', async () => {
    mocks.writeDraft.mockResolvedValue(null);
    expect((await PUT(event('bets/draft?season=2026&week=3', 'PUT', { revision: 1, legs: [], stake: 10 }))).status).toBe(409);
  });
  it('rejects cross-origin JSON mutations', async () => {
    const e = event('sync', 'POST', {}, { ...user, isAdmin: true }) as unknown as { request: Request };
    e.request.headers.set('origin', 'https://evil.example');
    expect((await POST(e as never)).status).toBe(403);
  });
  it('rejects unrecognized proxy paths', async () => expect((await GET(event('../admin'))).status).toBe(404));
});
