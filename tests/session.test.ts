import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Cookies } from '@sveltejs/kit';
const mocks = vi.hoisted(() => ({ rows: vi.fn(), execute: vi.fn(), verifyIdToken: vi.fn(), createSessionCookie: vi.fn(), verifySessionCookie: vi.fn() }));
vi.mock('../src/lib/server/db', () => ({ rows: mocks.rows, execute: mocks.execute }));
vi.mock('../src/lib/server/auth/firebase', () => ({ firebaseAuth: () => mocks }));
import { createSession, destroySession, tokenHash, validateSession } from '../src/lib/server/auth/session';
const cookies = () => ({ get: vi.fn(), set: vi.fn(), delete: vi.fn() });
const asCookies = (value: ReturnType<typeof cookies>) => value as unknown as Cookies;
beforeEach(() => {
  vi.resetAllMocks();
  mocks.verifyIdToken.mockResolvedValue({ uid: 'firebase-user', email: 'admin@example.com', auth_time: Date.now() / 1000 });
  mocks.createSessionCookie.mockResolvedValue('signed-session');
  mocks.rows.mockResolvedValue([{ id: 1, email: 'admin@example.com', is_admin: 1 }]);
});
describe('Firebase sessions with Hostinger authorization', () => {
  it('verifies revocation and stores only a hash of the session cookie', async () => {
    const jar = cookies();
    await createSession('id-token', asCookies(jar));
    expect(mocks.verifyIdToken).toHaveBeenCalledWith('id-token', true);
    expect(mocks.rows).toHaveBeenCalledWith(expect.stringContaining('firebase_uid=?'), ['firebase-user']);
    expect(mocks.execute).toHaveBeenCalledWith(expect.stringContaining('INSERT'), [1, tokenHash('signed-session'), expect.any(Date)]);
    expect(jar.set).toHaveBeenCalledWith(expect.any(String), 'signed-session', expect.objectContaining({ httpOnly: true, sameSite: 'lax' }));
  });
  it('creates ordinary user sessions without granting editor access', async () => {
    mocks.rows.mockResolvedValue([{ id: 2, email: 'member@example.com', is_admin: 0 }]);
    const user = await createSession('id-token', asCookies(cookies()));
    expect(user.isAdmin).toBe(false);
    const [sql, values] = mocks.execute.mock.calls[0];
    expect(sql).toContain('INSERT INTO users(firebase_uid,email)');
    expect(sql).not.toContain('is_admin');
    expect(values).toEqual(['firebase-user', 'admin@example.com']);
    expect(mocks.createSessionCookie).toHaveBeenCalled();
  });
  it('reads current permissions so demoted admins become ordinary users immediately', async () => {
    const jar = cookies(); jar.get.mockReturnValue('signed-session');
    mocks.verifySessionCookie.mockResolvedValue({ uid: 'firebase-user' });
    mocks.rows.mockResolvedValue([{ id: 1, email: 'admin@example.com', is_admin: 0 }]);
    expect(await validateSession(asCookies(jar))).toMatchObject({ isAdmin: false });
  });
  it('rejects invalid tokens before querying MySQL', async () => {
    mocks.verifyIdToken.mockRejectedValue(new Error('invalid'));
    await expect(createSession('forged', asCookies(cookies()))).rejects.toMatchObject({ stage: 'verify-token', code: 'unclassified' });
    expect(mocks.rows).not.toHaveBeenCalled();
  });
  it.each([600, -600, NaN])('rejects authentication age %s', async (age) => {
    mocks.verifyIdToken.mockResolvedValue({ uid: 'firebase-user', email: 'admin@example.com', auth_time: Date.now() / 1000 - age });
    await expect(createSession('id-token', asCookies(cookies()))).rejects.toThrow('Sign in again');
    expect(mocks.createSessionCookie).not.toHaveBeenCalled();
  });
  it('checks Firebase revocation and local UID/session authorization on requests', async () => {
    const jar = cookies(); jar.get.mockReturnValue('signed-session');
    mocks.verifySessionCookie.mockResolvedValue({ uid: 'firebase-user' });
    expect(await validateSession(asCookies(jar))).toEqual({ id: 1, email: 'admin@example.com', displayName: null, isAdmin: true });
    expect(mocks.verifySessionCookie).toHaveBeenCalledWith('signed-session', true);
    expect(mocks.rows).toHaveBeenCalledWith(expect.stringContaining('u.firebase_uid=?'), [tokenHash('signed-session'), 'firebase-user']);
  });
  it('rejects expired, revoked or disabled Firebase sessions', async () => {
    const jar = cookies(); jar.get.mockReturnValue('revoked');
    mocks.verifySessionCookie.mockRejectedValue(new Error('revoked'));
    expect(await validateSession(asCookies(jar))).toBeNull();
    expect(mocks.rows).not.toHaveBeenCalled();
    expect(jar.delete).toHaveBeenCalled();
  });
  it('rejects locally removed sessions and admin mappings', async () => {
    const jar = cookies(); jar.get.mockReturnValue('signed-session');
    mocks.verifySessionCookie.mockResolvedValue({ uid: 'firebase-user' });
    mocks.rows.mockResolvedValue([]);
    expect(await validateSession(asCookies(jar))).toBeNull();
    expect(jar.delete).toHaveBeenCalled();
  });
  it('does not contact Firebase for anonymous requests', async () => {
    expect(await validateSession(asCookies(cookies()))).toBeNull();
    expect(mocks.verifySessionCookie).not.toHaveBeenCalled();
  });
  it('invalidates the local session on logout', async () => {
    const jar = cookies(); jar.get.mockReturnValue('signed-session');
    await destroySession(asCookies(jar));
    expect(mocks.execute).toHaveBeenCalledWith(expect.stringContaining('DELETE'), [tokenHash('signed-session')]);
    expect(jar.delete).toHaveBeenCalled();
  });
});

it('identifies database failures without including database details in diagnostic fields', async () => {
  mocks.execute.mockRejectedValue(Object.assign(new Error('private SQL detail'), { code: 'ER_NO_SUCH_TABLE' }));
  await expect(createSession('id-token', asCookies(cookies()))).rejects.toMatchObject({ stage: 'upsert-user', code: 'ER_NO_SUCH_TABLE' });
});
it('identifies a missing user record', async () => {
  mocks.rows.mockResolvedValue([]);
  await expect(createSession('id-token', asCookies(cookies()))).rejects.toMatchObject({ stage: 'read-user', code: 'auth/user-record-missing' });
});
