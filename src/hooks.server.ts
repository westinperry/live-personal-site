import { proxyFirebaseAuth } from '$lib/server/auth/proxy';
import { json } from '@sveltejs/kit';
import { isToolsPath } from '$lib/server/auth/tools';
import type { Handle } from '@sveltejs/kit';
import { validateSession } from '$lib/server/auth/session';

export const handle: Handle = async ({ event, resolve }) => {
  if (event.url.pathname.startsWith('/__/auth/') || event.url.pathname === '/__/firebase/init.json') return proxyFirebaseAuth(event.request, event.url);
  try { event.locals.user = await validateSession(event.cookies); }
  catch { event.locals.user = null; }
  event.locals.admin = event.locals.user?.isAdmin ? event.locals.user : null;
  const tools = isToolsPath(event.route?.id ?? '') || isToolsPath(event.url.pathname);
  const api = tools && ((event.route?.id ?? '').includes('/api/') || /\/(?:api|%61pi|a%70i|ap%69)\//i.test(event.url.pathname));
  if (tools && !event.locals.user) {
    const headers = { 'Cache-Control': 'private, no-store' };
    if (api) return json({ error: 'Sign in to continue' }, { status: 401, headers });
    return new Response(null, { status: 303, headers: { ...headers,
      Location: '/login?next=' + encodeURIComponent(event.url.pathname + event.url.search) } });
  }
  if (tools && !['GET', 'HEAD', 'OPTIONS'].includes(event.request.method) &&
      event.request.headers.get('origin') !== event.url.origin) {
    return json({ error: 'Request origin rejected' }, { status: 403, headers: { 'Cache-Control': 'private, no-store' } });
  }
  const response = await resolve(event);
  // Navigation reflects the current session, including on public pages.
  if (tools || response.headers.get('content-type')?.includes('text/html') || event.isDataRequest) {
    response.headers.set('Cache-Control', 'private, no-store');
  }
  return response;
};
