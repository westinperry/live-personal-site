import { diagnosticCode } from '$lib/server/football/diagnostics';
import { error, json, isHttpError } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { allowed, callService } from '$lib/server/football/service';
import { profile, saveProfile, readDraft, writeDraft } from '$lib/server/football/repository';

const headers = { 'Cache-Control': 'private, no-store' };
async function bodyJSON(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) return {};
  let size = 0; const chunks: Uint8Array[] = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 25000) { await reader.cancel(); error(413, 'Request is too large'); }
    chunks.push(value);
  }
  if (!size) return {};
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!body || Array.isArray(body) || typeof body !== 'object') error(400, 'Expected a JSON object');
    return body;
  } catch { error(400, 'Invalid JSON'); }
}

const handle: RequestHandler = async ({ locals, params, request, url }) => {
  let stage = 'authorize';
  try {
    const user = locals.user;
    if (!user) error(401, 'Sign in to continue');
    const method = request.method;
    if (method !== 'GET' && request.headers.get('origin') !== url.origin) error(403, 'Request origin rejected');
    const path = params.path;
    if (path === 'auth/session' && method === 'GET') return json({ authenticated: true,
      user: { username: user.displayName ?? user.email ?? 'Member', is_admin: user.isAdmin } }, { headers });
    if (path === 'sync' && method === 'POST' && !user.isAdmin) error(403, 'Only administrators can refresh shared data');
    if (path === 'bets/draft') {
      if (!['GET', 'PUT'].includes(method)) error(405, 'Method not allowed');
      const season = Number(url.searchParams.get('season')), week = Number(url.searchParams.get('week'));
      if (!Number.isInteger(season) || season < 2000 || season > 2100 || !Number.isInteger(week) || week < 1 || week > 18) error(400, 'Invalid season or week');
      stage = 'read-draft';
      if (method === 'GET') return json(await readDraft(user.id, season, week), { headers });
      const body = await bodyJSON(request);
      if (!Number.isInteger(body.revision) || body.revision < 0 || body.revision > 4294967294 ||
          !Array.isArray(body.legs) || body.legs.length > 16 ||
          typeof body.stake !== 'number' || !Number.isFinite(body.stake) || body.stake < 0 || body.stake > 100000) error(400, 'Invalid draft');
      const legs = body.legs.map((leg: { market_id?: unknown; side?: unknown; line?: unknown }) => {
        if (!leg || typeof leg.market_id !== 'string' || leg.market_id.length > 160 ||
            !['home', 'away', 'over', 'under'].includes(String(leg.side)) ||
            !(leg.line === null || (typeof leg.line === 'number' && Number.isFinite(leg.line)))) error(400, 'Invalid selection');
        return { market_id: leg.market_id, side: leg.side, line: leg.line };
      });
      // Validate the market identities and contradictory selections using the same engine as the board.
      if (legs.length) {
        const checked = await callService('bets/evaluate', 'POST', '', { season, week, legs, stake: body.stake, pricing: 'model' }, user, null);
        if (checked.status !== 200) return json(checked.data, { status: checked.status, headers });
      }
      stage = 'write-draft';
      const revision = await writeDraft(user.id, season, week, { legs, stake: body.stake }, body.revision);
      if (revision === null) error(409, 'This draft changed in another tab. Reload before editing.');
      return json({ revision }, { headers });
    }
    if (!allowed(path, method)) error(404, 'Unknown football endpoint');
    const body = method === 'POST' ? await bodyJSON(request) : null;
    if (path === 'fantasy/predictions' && (body.algorithm_id !== 'sleeper_weekly' || body.recommend_lineup)) error(400, 'Only Sleeper weekly projections are available');
    stage = 'read-profile';
    const connection = path.startsWith('fantasy/') ? await profile(user.id) : null;
    stage = 'football-service';
    const result = await callService(path, method, url.search, body, user, connection);
    if (path === 'fantasy/connect' && result.status === 200) {
      stage = 'save-profile';
      await saveProfile(user.id, result.data);
      stage = 'load-leagues';
      const home = await callService('fantasy/bootstrap', 'GET', '', null, user, result.data);
      return json(home.data, { status: home.status, headers });
    }
    return json(result.data, { status: result.status, headers });
  } catch (cause) {
    if (isHttpError(cause)) return json({ error: cause.body.message }, { status: cause.status, headers });
    const code = diagnosticCode(cause);
    console.error('Football request failed', { stage, code });
    if (code === 'ER_NO_SUCH_TABLE' || code === 'ER_BAD_FIELD_ERROR') {
      return json({ error: 'Football account storage is not ready. Please contact the site owner.' }, { status: 503, headers });
    }
    return json({ error: 'Football is temporarily unavailable. Please try again.' }, { status: 503, headers });
  }
};
export const GET = handle;
export const POST = handle;
export const PUT = handle;
