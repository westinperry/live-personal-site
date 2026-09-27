import { toolsDestination } from '$lib/server/auth/tools';
import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { createSession, destroySession } from '$lib/server/auth/session';
import { clearFailures, loginAllowed, recordFailure } from '$lib/server/auth/throttle';
import { firebaseAdminCredentialHint } from '$lib/server/auth/firebase';

export const load: PageServerLoad = ({ locals, url }) => {
  if (locals.user) redirect(303, toolsDestination(url.searchParams.get('next')) ?? (locals.admin ? '/admin' : '/'));
  return { next: toolsDestination(url.searchParams.get('next')) };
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
    catch (error) {
      const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : '';
      const stage = typeof error === 'object' && error !== null && 'stage' in error ? error.stage : '';
      // Log an error code only: errors may otherwise contain tokens, keys, or SQL values.
      console.error('Login session exchange failed', {
        code: typeof code === 'string' && /^[a-zA-Z0-9_/-]{1,80}$/.test(code) ? code : 'unclassified',
        stage: typeof stage === 'string' && /^[a-z-]{1,40}$/.test(stage) ? stage : 'unknown',
        hint: firebaseAdminCredentialHint(code)
      });
      recordFailure(key);
      return fail(400, { loginError: 'Unable to sign in. Please try again.' });
    }
    clearFailures(key);
    redirect(303, toolsDestination(data.get('next')) ?? (user.isAdmin ? '/admin' : '/'));
  },
  logout: async ({ request, cookies, url }) => {
    if (request.headers.get('origin') !== url.origin) return fail(403, { loginError: 'Sign-out request rejected.' });
    await destroySession(cookies);
    redirect(303, '/');
  }
};
