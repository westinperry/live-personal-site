import { proxyFirebaseAuth } from '$lib/server/auth/proxy';
import type { Handle } from '@sveltejs/kit';
import { validateSession } from '$lib/server/auth/session';

export const handle: Handle = async ({ event, resolve }) => {
  if (event.url.pathname.startsWith('/__/auth/') || event.url.pathname === '/__/firebase/init.json') return proxyFirebaseAuth(event.request, event.url);
  try { event.locals.user = await validateSession(event.cookies); }
  catch { event.locals.user = null; }
  event.locals.admin = event.locals.user?.isAdmin ? event.locals.user : null;
  const response = await resolve(event);
  // Navigation reflects the current session, including on public pages.
  if (response.headers.get('content-type')?.includes('text/html') || event.isDataRequest) {
    response.headers.set('Cache-Control', 'private, no-store');
  }
  return response;
};
