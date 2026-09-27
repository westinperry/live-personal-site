import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';

// The browser exercises the real screen modules with deterministic provider fixtures.
// Authentication and MySQL are tested separately without introducing a production auth bypass.
const drafts = new Map(); let owner = 'one'; let conflict = false; let connecting = true; let connectFails = true;
const players = [{ player_id: '1', name: 'First QB', position: 'QB', team: 'BUF', source: 'starter' },
  { player_id: '2', name: 'Second QB', position: 'QB', team: 'NE', source: 'opponent' }];
const league = { league_id: '123', name: 'Test League', season: '2026', total_rosters: 2, status: 'in_season', roster_positions: ['QB'], scoring_settings: { pass_yd: .04 } };
const setup = { week: 3, lineup: ['QB'], candidates: players, algorithms: [{ id: 'sleeper_weekly', name: 'Sleeper weekly projection', description: 'Sleeper projection', source: 'sleeper' }] };
const market = { id: 'g:moneyline', game_id: 'g', home: 'BUF', away: 'NE', kind: 'moneyline', label: 'Moneyline', mean: 3, interval80: [-7, 13], sides: ['home', 'away'], line: null, odds: { home: -110, away: 110 }, prices: {} };
const errors = [];
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    let body = ''; for await (const chunk of req) body += chunk;
    const data = body ? JSON.parse(body) : {};
    const send = (value, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(value)); };
    if (url.pathname.startsWith('/tools/football/api/')) {
      const path = url.pathname.slice('/tools/football/api/'.length);
      if (path === 'auth/session') return send({ authenticated: true, user: { username: owner } });
      if (path === 'catalog') return send({ coverage: [], updated_at: null });
      if (path === 'replay/catalog') return send({ periods: [] });
      if (path === 'query/schema') return send({ views: { analytics_records: ['id', 'name', 'stats'] } });
      if (path === 'query') return send({ columns: ['name', 'yards'], rows: [['First QB', 300]], elapsed_ms: 1, row_limit: 5000, truncated: false });
      if (path === 'fantasy/connect') {
        if (connectFails) return send({error: 'Football service is temporarily unavailable.'}, 503);
        connecting = false;
        return send({ connected: true, sleeper_user: { user_id: '100', display_name: 'Owner' }, nfl_state: { league_season: '2026' }, leagues: [league] });
      }
      if (path === 'fantasy/bootstrap' && connecting) return send({connected: false});
      if (path === 'fantasy/bootstrap') return send({ connected: true, sleeper_user: { user_id: '100', display_name: 'Owner' }, nfl_state: { league_season: '2026' }, leagues: [league] });
      if (path === 'fantasy/league') return send({ league, week: 3, sleeper_user: { user_id: '100' }, users: [], rosters: [], matchups: [], players: {}, nflverse: {}, prediction_setup: setup });
      if (path === 'fantasy/prediction-setup') return send(setup);
      if (path === 'fantasy/predictions') {
        assert.equal(data.algorithm_id, 'sleeper_weekly'); assert.ok(!data.recommend_lineup);
        return send({ algorithm: setup.algorithms[0], results: players.filter(p => data.player_ids.includes(p.player_id)).map(p => ({ ...p, value: 20, eligible: true, source: 'sleeper', components: [], actual_points: null })) });
      }
      if (path === 'bets/catalog') return send({ weeks: [{ season: 2026, week: 3 }, { season: 2026, week: 4 }], default: { season: 2026, week: 3 } });
      if (path === 'bets/board') return send({ season: 2026, week: Number(url.searchParams.get('week')), quote_source: 'Test model', cutoff: '2026-09-01', latest_history: '2026-08-31', samples: 12000,
        games: [{ id: 'g', home: 'BUF', away: 'NE', home_mean: 24, away_mean: 21, kickoff_at: '2099-09-01', started: false, markets: [market], qbs: [] }] });
      if (path === 'bets/evaluate') return send({ legs: data.legs, parlay: { win_probability: .5, no_push_probability: 1, conditional_win_probability: .5, independent_win_probability: .5, fair_american: 100, model_return: 20, model_profit: 10, push_survival_probability: 0 } });
      if (path === 'bets/draft') {
        const key = owner + ':' + url.search;
        if (req.method === 'GET') return send(drafts.get(key) ?? { draft: null, revision: 0 });
        if (conflict) return send({ error: 'This draft changed in another tab. Reload before editing.' }, 409);
        const old = drafts.get(key);
        assert.equal(data.revision, old?.revision ?? 0);
        const result = { draft: { legs: data.legs, stake: data.stake }, revision: data.revision + 1 };
        drafts.set(key, result); return send({ revision: result.revision });
      }
      return send({ error: 'Missing fixture ' + path }, 404);
    }
    if (url.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      return res.end('<!doctype html><html><head><link rel="stylesheet" href="/styles.css"></head><body><div class="football-app" id="app"></div></body></html>');
    }
    const files = new Set(['runtime.js', 'styles.css', ...['index','fantasy','bets','query','replay'].flatMap(n => ['screens/'+n+'.html', 'screens/'+n+'.js'])]);
    const path = url.pathname.slice(1);
    if (!files.has(path)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': path.endsWith('.js') ? 'text/javascript' : path.endsWith('.css') ? 'text/css' : 'text/html' });
    res.end(await readFile('src/lib/football/' + path));
  } catch (error) { errors.push(error.message); res.writeHead(500); res.end('{}'); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  await page.evaluate(() => {
    Storage.prototype.setItem = () => { throw new Error('Football must not persist in browser storage'); };
  });
  const mount = async name => {
    await page.evaluate(async name => {
      window.scope?.dispose();
      const root = document.querySelector('#app');
      root.innerHTML = await (await fetch(`/screens/${name}.html`)).text();
      const { screenRuntime } = await import('/runtime.js');
      window.scope = screenRuntime(root);
      (await import(`/screens/${name}.js`)).mount(window.scope);
    }, name);
  };
  await mount('index'); await page.locator('#coverage').filter({ hasText: 'No seasons imported' }).waitFor();
  await mount('query'); await page.locator('#schema-list strong').waitFor();
  await page.locator('#run-query').click(); await page.getByText('First QB', { exact: true }).waitFor();
  await mount('replay'); await page.locator('#replay-status').filter({ hasText: 'No imported play-by-play' }).waitFor();
  await mount('fantasy');
  await page.locator('#connect-view').waitFor({state: 'visible'});
  await page.locator('#sleeper-identity').fill('example');
  await page.locator('#connect-form button').click();
  await page.locator('#page-error').filter({hasText: 'Football service is temporarily unavailable.'}).waitFor();
  assert.equal(await page.locator('#connect-form button').isEnabled(), true);
  assert.equal(await page.locator('#sleeper-identity').isEnabled(), true);
  assert.deepEqual(errors, []);
  connectFails = false;
  await page.locator('#connect-form button').click();
  await page.getByText('Test League', { exact: true }).click();
  await page.locator('[data-tab=predictions]').click();
  await page.locator('.prediction-card').first().waitFor();
  assert.deepEqual(await page.locator('#prediction-algorithm option').allTextContents(), ['Sleeper weekly projection']);
  await page.locator('[data-prediction-mode=team]').click();
  await page.locator('.sleeper-lineup-row').first().waitFor();
  assert.equal(await page.getByText('Run lineup predictor', { exact: true }).count(), 0);
  await mount('bets'); await page.locator('[data-add=home]').click();
  await page.locator('#bets-save-status').filter({ hasText: 'Draft saved to your account.' }).waitFor();
  assert.equal([...drafts.values()][0].draft.legs.length, 1);
  await mount('bets'); await page.locator('#bets-leg-count').filter({ hasText: '1' }).waitFor();
  await page.locator('#bets-week').selectOption('4');
  await page.locator('#bets-save-status').filter({ hasText: 'Drafts are saved' }).waitFor();
  assert.equal(await page.locator('#bets-leg-count').textContent(), '0');
  owner = 'two'; await mount('bets');
  await page.locator('#bets-save-status').filter({ hasText: 'Drafts are saved' }).waitFor();
  assert.equal(await page.locator('#bets-leg-count').textContent(), '0');
  conflict = true; await page.locator('[data-add=home]').click();
  await page.locator('#bets-save-status').filter({ hasText: 'Draft not saved' }).waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: '/tmp/football-bets-mobile.png', fullPage: true });
  await page.evaluate(() => window.scope.dispose());
  assert.deepEqual(errors, []);
  console.log('Football browser checks passed: screen mounts, query, empty replay, Sleeper projections, lineup, drafts, account/week isolation, conflicts, cleanup and no browser storage.');
} finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
