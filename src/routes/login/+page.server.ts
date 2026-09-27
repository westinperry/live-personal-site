import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { createSession, destroySession } from '$lib/server/auth/session';
import { clearFailures, loginAllowed, recordFailure } from '$lib/server/auth/throttle';

export const load: PageServerLoad = ({ locals }) => {
  if (locals.user) redirect(303, locals.admin ? '/admin' : '/');
};

export const actions: Actions = {
  login: async ({ request, cookies, getClientAddress, url }) => {
    if (request.headers.get('origin') !== url.origin) return fail(403, { loginError: 'Sign-in request rejected.' });
    const key = getClientAddress();
    if (!loginAllowed(key)) return fail(429, { loginError: 'Please wait and try again.' });
    const data = await request.formData();
    const token = data.get('idToken');
    if (typeof token !== 'string' || !token || token.length > 16384) return fail(400, { loginError: 'Unable to sign in.' });
    let user;
    try { user = await createSession(token, cookies); }
    catch { recordFailure(key); return fail(400, { loginError: 'Unable to sign in. Please try again.' }); }
    clearFailures(key);
    redirect(303, user.isAdmin ? '/admin' : '/');
  },
  logout: async ({ request, cookies, url }) => {
    if (request.headers.get('origin') !== url.origin) return fail(403, { loginError: 'Sign-out request rejected.' });
    await destroySession(cookies);
    redirect(303, '/');
  }
};
