import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ rows: vi.fn(), execute: vi.fn(), read: vi.fn(), validateSession: vi.fn() }));
vi.mock('../src/lib/server/db', () => mocks);
vi.mock('../src/lib/server/storage', () => ({ localStorage: { read: mocks.read }, UploadError: class extends Error {} }));
vi.mock('../src/lib/server/auth/session', () => ({ validateSession: mocks.validateSession }));
import { load } from '../src/routes/admin/+page.server';
import { GET } from '../src/routes/media/[key]/+server';
import { handle } from '../src/hooks.server';
const user = { id: 2, email: 'member@example.com', isAdmin: false };
beforeEach(() => vi.resetAllMocks());
describe('admin authorization', () => {
  it('redirects anonymous visitors to login', async () => {
    await expect(load({ locals: { user: null, admin: null }, setHeaders: vi.fn() } as never)).rejects.toMatchObject({ status: 303, location: '/login' });
  });
  it('rejects ordinary users before reading any data', async () => {
    await expect(load({ locals: { user, admin: null }, setHeaders: vi.fn() } as never)).rejects.toMatchObject({ status: 403 });
    expect(mocks.rows).not.toHaveBeenCalled();
  });
  it.each([['Westin Perry', 'Westin Perry'], [null, user.email]])(
    'returns only the display name for an administrator with name %s',
    async (displayName, expected) => {
      const admin = { ...user, isAdmin: true, displayName };
      const setHeaders = vi.fn();
      const result = await load({ locals: { user: admin, admin }, setHeaders } as never);
      expect(result).toEqual({ displayName: expected });
      expect(setHeaders).toHaveBeenCalledWith({ 'Cache-Control': 'private, no-store' });
      expect(mocks.rows).not.toHaveBeenCalled();
      expect(mocks.execute).not.toHaveBeenCalled();
    }
  );
  it('does not expose private media to ordinary users', async () => {
    mocks.rows.mockResolvedValue([{ visibility: 'private', mime_type: 'image/png' }]);
    await expect(GET({ params: { key: 'private.png' }, locals: { user, admin: null } } as never)).rejects.toMatchObject({ status: 404 });
    expect(mocks.read).not.toHaveBeenCalled();
  });
  it.each([false, true])('assigns admin context only for a current admin flag of %s', async (isAdmin) => {
    const identity = { ...user, isAdmin };
    mocks.validateSession.mockResolvedValue(identity);
    const event = { locals: {}, cookies: {}, url: new URL('https://example.com/'), request: new Request('https://example.com/') };
    const resolve = vi.fn().mockResolvedValue(new Response('ok'));
    await handle({ event, resolve } as never);
    expect(event.locals).toEqual({ user: identity, admin: isAdmin ? identity : null });
  });
});
