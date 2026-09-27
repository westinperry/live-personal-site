import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ createSession: vi.fn(), destroySession: vi.fn(), rows: vi.fn(), execute: vi.fn() }));
vi.mock('../src/lib/server/auth/session', () => mocks);
vi.mock('../src/lib/server/db', () => mocks);
vi.mock('../src/lib/server/storage', () => ({ localStorage: {}, UploadError: class extends Error {} }));
import { actions } from '../src/routes/login/+page.server';
function event(origin: string, token?: string) {
  const body = new FormData();
  if (token !== undefined) body.set('idToken', token);
  return {
    request: new Request('https://example.com/login?/login', { method: 'POST', headers: { origin }, body }),
    url: new URL('https://example.com/login?/login'), cookies: {}, getClientAddress: () => '127.0.0.1'
  } as unknown as Parameters<NonNullable<typeof actions.login>>[0];
}
beforeEach(() => { vi.resetAllMocks(); mocks.createSession.mockResolvedValue({ isAdmin: true }); });
describe('login exchange', () => {
  it('rejects cross-origin login without creating a session', async () => {
    const result = await actions.login!(event('https://attacker.example', 'token'));
    expect(result).toMatchObject({ status: 403 });
    expect(mocks.createSession).not.toHaveBeenCalled();
  });
  it('requires an ID token instead of accepting local passwords', async () => {
    const result = await actions.login!(event('https://example.com'));
    expect(result).toMatchObject({ status: 400 });
    expect(mocks.createSession).not.toHaveBeenCalled();
  });
  it('returns a generic failure for invalid or unauthorized tokens', async () => {
    mocks.createSession.mockRejectedValue(new Error('private detail'));
    const result = await actions.login!(event('https://example.com', 'invalid'));
    expect(result).toMatchObject({ status: 400, data: { loginError: 'Unable to sign in. Please try again.' } });
  });
  it('redirects ordinary users to the homepage', async () => {
    mocks.createSession.mockResolvedValue({ isAdmin: false });
    await expect(actions.login!(event('https://example.com', 'valid'))).rejects.toMatchObject({ status: 303, location: '/' });
  });
  it('allows ordinary users to log out', async () => {
    await expect(actions.logout!(event('https://example.com'))).rejects.toMatchObject({ status: 303, location: '/' });
    expect(mocks.destroySession).toHaveBeenCalled();
  });
  it('rejects cross-origin logout', async () => {
    expect(await actions.logout!(event('https://attacker.example'))).toMatchObject({ status: 403 });
    expect(mocks.destroySession).not.toHaveBeenCalled();
  });
  it('redirects after successful session creation', async () => {
    await expect(actions.login!(event('https://example.com', 'valid'))).rejects.toMatchObject({ status: 303, location: '/admin' });
    expect(mocks.createSession).toHaveBeenCalledWith('valid', {});
  });
});

it('returns a signed-in user to the requested football page', async () => {
  const e = event('https://example.com', 'valid');
  const data = await e.request.formData();
  data.set('next', '/tools/football/replay?season=2025');
  e.request = new Request(e.url, { method: 'POST', headers: { origin: e.url.origin }, body: data });
  await expect(actions.login!(e)).rejects.toMatchObject({ status: 303, location: '/tools/football/replay?season=2025' });
});
