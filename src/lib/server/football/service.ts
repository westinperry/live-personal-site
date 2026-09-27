import { diagnosticCode } from './diagnostics';
import { error } from '@sveltejs/kit';
import type { SessionUser } from '$lib/server/auth/session';
import type { Profile } from './repository';

// Explicit transport contract; never relay arbitrary paths, headers or cookies.
const getPaths = new Set(['catalog', 'periods', 'search', 'record', 'sync', 'query/schema', 'weather/game',
  'replay/catalog', 'replay/games', 'replay/game', 'bets/catalog', 'bets/board',
  'fantasy/bootstrap', 'fantasy/player', 'fantasy/player-search', 'fantasy/league',
  'fantasy/prediction-setup', 'fantasy/matchups', 'fantasy/activity']);
const postPaths = new Set(['fantasy/connect', 'fantasy/predictions', 'bets/evaluate', 'query', 'sync']);
export function allowed(path: string, method: string) {
  return (method === 'GET' ? getPaths : method === 'POST' ? postPaths : new Set()).has(path);
}
export async function callService(path: string, method: string, query: string, body: unknown, user: SessionUser, profile: Profile | null) {
  if (!allowed(path, method)) error(404, 'Unknown football endpoint');
  const origin = process.env.FOOTBALL_SERVICE_URL;
  const key = process.env.FOOTBALL_SERVICE_KEY;
  if (!origin || !key || key.length < 32) {
    console.error('Football service check failed', { code: 'SERVICE_NOT_CONFIGURED' });
    error(503, 'Football service is not configured yet.');
  }
  let url: URL;
  try { url = new URL(origin); }
  catch {
    console.error('Football service check failed', { code: 'INVALID_SERVICE_URL' });
    error(503, 'Football service configuration is invalid.');
  }
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/' ||
      (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)))) {
    console.error('Football service check failed', { code: 'INVALID_SERVICE_URL' });
    error(503, 'Football service configuration is invalid.');
  }
  url.pathname = '/api/' + path;
  url.search = query;
  let response: Response;
  try {
    response = await fetch(url, { method, redirect: 'error', signal: AbortSignal.timeout(60000),
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json',
        'X-Football-Identity': Buffer.from(JSON.stringify({ id: user.id, is_admin: user.isAdmin, ...profile })).toString('base64url') },
      body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined });
  } catch (cause) {
    console.error('Football service connection failed', { code: diagnosticCode(cause) });
    error(503, 'Football service is temporarily unavailable.');
  }
  // An internal service credential failure is not a browser login failure.
  if (response.status === 401 || response.status === 403) {
    console.error('Football service check failed', { code: 'SERVICE_AUTH_REJECTED' });
    await response.body?.cancel();
    error(503, 'Football service authentication is not configured correctly.');
  }
  if (!response.headers.get('content-type')?.includes('application/json')) error(502, 'Invalid football service response');
  // Bound upstream responses while streaming, including chunked replies.
  const reader = response.body?.getReader();
  if (!reader) error(502, 'Empty football service response');
  const chunks: Uint8Array[] = []; let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 8 * 1024 * 1024) { await reader.cancel(); error(502, 'Football response is too large'); }
    chunks.push(value);
  }
  let data;
  try { data = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { error(502, 'Invalid football service response'); }
  return { status: response.status, data };
}
