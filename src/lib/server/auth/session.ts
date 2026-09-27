import { createHash } from 'node:crypto';
import type { Cookies } from '@sveltejs/kit';
import type { RowDataPacket } from 'mysql2';
import { execute, rows } from '$lib/server/db';
import { firebaseAuth } from './firebase';

export type SessionUser = { id: number; email: string | null; displayName: string | null; isAdmin: boolean };
type UserRow = RowDataPacket & { id: number; email: string | null; is_admin: number };
const asUser = (row: UserRow, name: unknown): SessionUser => ({
  id: row.id, email: row.email,
  displayName: typeof name === 'string' ? name.trim() || null : null,
  isAdmin: row.is_admin === 1
});

const EXPIRES_IN = 14 * 86400000;
export const cookieName = () => process.env.SESSION_COOKIE_NAME ?? 'westin_session';
export const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');

export async function createSession(idToken: string, cookies: Cookies) {
  const auth = firebaseAuth();
  const identity = await auth.verifyIdToken(idToken, true);
  const age = Date.now() / 1000 - identity.auth_time;
  if (!Number.isFinite(age) || age < 0 || age > 300) throw new Error('Sign in again.');
  // Only Firebase's verified UID identifies a user. Login never changes permissions.
  await execute(`INSERT INTO users(firebase_uid,email) VALUES(?,?)
    ON DUPLICATE KEY UPDATE email=VALUES(email)`, [identity.uid, identity.email ?? null]);
  const users = await rows<UserRow>('SELECT id,email,is_admin FROM users WHERE firebase_uid=?', [identity.uid]);
  if (!users[0]) throw new Error('Unable to create user account.');
  const token = await auth.createSessionCookie(idToken, { expiresIn: EXPIRES_IN });
  const expires = new Date(Date.now() + EXPIRES_IN);
  // Keep a local session record so logout invalidates this session immediately.
  await destroySession(cookies);
  await execute('INSERT INTO user_sessions (user_id,token_hash,expires_at) VALUES(?,?,?)',
    [users[0].id, tokenHash(token), expires]);
  cookies.set(cookieName(), token, { path: '/', httpOnly: true, sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production', expires });
  return asUser(users[0], identity.name);
}

export async function validateSession(cookies: Cookies) {
  const token = cookies.get(cookieName());
  if (!token) return null;
  try {
    const identity = await firebaseAuth().verifySessionCookie(token, true);
    const found = await rows<UserRow>(
      `SELECT u.id,u.email,u.is_admin FROM user_sessions s JOIN users u ON u.id=s.user_id
       WHERE s.token_hash=? AND s.expires_at>UTC_TIMESTAMP() AND u.firebase_uid=?`,
      [tokenHash(token), identity.uid]);
    if (found[0]) return asUser(found[0], identity.name);
  } catch {
    // Invalid, expired, revoked, disabled, and unavailable identities fail closed.
  }
  cookies.delete(cookieName(), { path: '/' });
  return null;
}

export async function destroySession(cookies: Cookies) {
  const token = cookies.get(cookieName());
  if (token) await execute('DELETE FROM user_sessions WHERE token_hash=?', [tokenHash(token)]);
  cookies.delete(cookieName(), { path: '/' });
}
