// @ts-nocheck
// Adapted from football/web; all state belongs to this Svelte mount.
export function mount(scope) {
const { document, window, fetch, setTimeout, clearTimeout, setInterval, clearInterval } = scope;
const el = id => document.getElementById(id);
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const percent = n => n == null ? '—' : `${(n * 100).toFixed(1)}%`;
const money = n => n == null ? '—' : `$${n.toFixed(2)}`;
const signed = n => n == null ? '—' : `${n >= 0 ? '+' : ''}${n}`;
let catalog, board, markets = new Map(), legs = [], evaluation = null;
let tab = 'games', page = 0, boardRequest = 0, slipRequest = 0, timer;
const qbChoices = new Map();
let edits = new Map();
const PAGE_SIZE = 1;

async function api(path, body) {
  const response = await fetch(path, body ? {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)} : {});
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Unable to load Bets');
  return data;
}

const draftRevisions = new Map();
let draftQueue = Promise.resolve();
let draftReady = false;
let draftWrites = 0;
function draftPath(season, week) { return `/api/bets/draft?season=${season}&week=${week}`; }
function saveDraft() {
  if (!board || !draftReady) return;
  const { season, week } = board;
  const key = `${season}:${week}`;
  const snapshot = { legs: legs.map(({market_id, side, line}) => ({market_id, side, line: line ?? null})), stake: Number(el('bets-stake').value) };
  draftWrites++;
  el('bets-save-status').textContent = 'Saving draft…';
  draftQueue = draftQueue.then(async () => {
    if (!draftReady) return;
    const response = await fetch(draftPath(season, week), {method:'PUT', headers:{'Content-Type':'application/json'},
      body:JSON.stringify({...snapshot, revision: draftRevisions.get(key) ?? 0})});
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Draft could not be saved');
    draftRevisions.set(key, data.revision);
  }).catch(error => {
    draftReady = false;
    el('bets-save-status').textContent = `Draft not saved: ${error.message} Reload to retry; your current selections remain on screen.`;
  }).finally(() => {
    draftWrites--;
    if (draftReady && draftWrites === 0) el('bets-save-status').textContent = 'Draft saved to your account.';
  });
}
async function restoreDraft(season, week, request) {
  draftReady = false;
  const response = await fetch(draftPath(season, week));
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Unable to load your saved draft');
  if (request !== boardRequest) return;
  draftRevisions.set(`${season}:${week}`, result.revision);
  const saved = result.draft;
  legs = [];
  if (saved) {
    const seen = new Set();
    legs = (Array.isArray(saved.legs) ? saved.legs : []).filter(leg => {
      const market = markets.get(leg.market_id);
      if (!market || seen.has(market.id) || !market.sides.includes(leg.side)) return false;
      seen.add(market.id); return true;
    }).slice(0, 16);
  }
  el('bets-stake').value = saved?.stake ?? 10;
  draftReady = true;
  el('bets-save-status').textContent = saved ? 'Saved draft loaded.' : 'Drafts are saved to your account.';
}
window.addEventListener('beforeunload', event => {
  if (draftWrites) { event.preventDefault(); event.returnValue = ''; }
});
scope.pending = () => draftWrites > 0;
scope.flush = () => draftQueue;

async function loadHome() {
  el('bets-workspace').hidden = false;
  catalog = await api('/api/bets/catalog');
  const seasons = [...new Set(catalog.weeks.map(row => row.season))].sort((a,b) => b-a);
  el('bets-season').innerHTML = seasons.map(year => `<option>${year}</option>`).join('');
  if (!catalog.default) { el('bets-status').textContent = 'No local schedule. Import an NFL season in Settings.'; return; }
  el('bets-season').value = catalog.default.season;
  setWeeks(catalog.default.week);
  await loadBoard();
}
function setWeeks(preferred) {
  const weeks = catalog.weeks.filter(row => row.season === Number(el('bets-season').value));
  el('bets-week').innerHTML = weeks.map(row => `<option value="${row.week}">Week ${row.week}</option>`).join('');
  if (weeks.some(row => row.week === Number(preferred))) el('bets-week').value = preferred;
}
async function loadBoard() {
  const request = ++boardRequest; ++slipRequest;
  await draftQueue;
  if (request !== boardRequest) return;
  draftReady = false;
  clearTimeout(timer);
  board = null; markets = new Map(); legs = []; evaluation = null; edits = new Map();
  el('bets-board').innerHTML = ''; el('bets-parlay').innerHTML = ''; renderLegs();
  el('bets-status').textContent = 'Building pre-week distributions from local NFL history…';
  el('bets-slip-status').textContent = ''; el('bets-copy').disabled = true;
  try {
    const data = await api(`/api/bets/board?season=${el('bets-season').value}&week=${el('bets-week').value}`);
    if (request !== boardRequest) return;
    board = data;
    markets = new Map(board.games.flatMap(game => game.markets.map(m => [m.id, m])));
    page = 0;
    el('bets-game').innerHTML = '<option value="">All matchups</option>' + board.games.map(g => `<option value="${escape(g.id)}">${escape(g.away)} @ ${escape(g.home)}</option>`).join('');
    el('bets-status').textContent = `${data.quote_source}. Cutoff: ${new Date(data.cutoff).toLocaleString()}. ${data.samples.toLocaleString()} scenarios/game. Latest history: ${new Date(data.latest_history).toLocaleDateString()}.`;
    await restoreDraft(board.season, board.week, request);
    if (request !== boardRequest) return;
    renderBoard(); renderLegs(); evaluateSlip();
  } catch (error) { if (request === boardRequest) el('bets-status').textContent = error.message; }
}

function quote(m) { return edits.get(m.id) || {line:m.line, odds:{...m.odds}, prices:m.prices, source:'model'}; }
function sideLabel(m, side, line) {
  if (m.kind === 'moneyline') return side === 'home' ? m.home : m.away;
  if (m.kind === 'spread') return `${side === 'home' ? m.home : m.away} ${signed(side === 'home' ? Number(line) : -Number(line))}`;
  return `${side === 'over' ? 'Over' : 'Under'} ${line}`;
}
function priceStats(price) {
  if (!price) return '<span>Calculate probability for this line</span>';
  return `<span>Win ${percent(price.win_probability)} · push ${percent(price.push_probability)}</span><small>No-push win ${percent(price.conditional_win_probability)} · our fair odds ${signed(price.fair_american)}</small>`;
}
function marketRow(m) {
  const q = quote(m);
  return `<div class="bet-market" data-market="${escape(m.id)}"><div class="bet-market-name"><strong>${escape(m.label)}</strong><small>${m.qb_name ? escape(m.qb_name) + ' · ' : ''}Projected ${m.kind === 'moneyline' || m.kind === 'spread' ? `${m.home} margin ` : ''}${m.mean.toFixed(1)} · 80% range ${m.interval80.join('–')}</small><span class="bet-source">OUR FAIR ODDS · NO VIG</span></div>
    <div class="bet-sides">${m.sides.map(side => `<button type="button" aria-label="Add ${escape(m.label)} ${escape(sideLabel(m,side,q.line))} to builder" class="bet-side${legs.some(l => l.market_id === m.id && l.side === side) ? ' selected' : ''}" data-add="${side}"><strong>${escape(sideLabel(m,side,q.line))} <b>${signed(q.odds[side])}</b></strong>${priceStats(q.prices?.[side])}</button>`).join('')}</div>
    ${m.kind !== 'moneyline' ? `<details class="bet-quote-editor"><summary>Explore an alternate line</summary><div class="bet-quote-fields"><label>${m.kind === 'spread' ? `${m.home} handicap` : 'Line'}<input data-quote-line type="number" step="0.5" value="${escape(q.line)}"></label><button data-reprice type="button">Calculate our odds</button></div><p class="bet-price-error" role="status"></p></details>` : ''}</div>`;
}
function visibleGames() {
  const games = (board?.games || []).filter(g => (!el('bets-upcoming').checked || !g.started) && (!el('bets-game').value || g.id === el('bets-game').value));
  if (el('bets-sort').value === 'probability') {
    const best = game => Math.max(-Infinity, ...game.markets.filter(m => tab === 'games' ? !m.qb_id : m.assumed_starter)
      .flatMap(m => Object.values(quote(m).prices || {}).map(price => price.conditional_win_probability ?? -Infinity)));
    games.sort((a,b) => best(b) - best(a));
  }
  return games;
}
function renderBoard() {
  const games = visibleGames(); const pages = Math.max(1, Math.ceil(games.length / PAGE_SIZE));
  page = Math.min(page, pages - 1);
  el('bets-board-title').textContent = tab === 'props' ? 'QB passing props' : 'Game lines';
  el('bets-page').textContent = `${games.length} games · ${page + 1} / ${pages}`;
  el('bets-previous').disabled = !page; el('bets-next').disabled = page + 1 >= pages;
  el('bets-board').innerHTML = games.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map(g => {
    let content;
    if (tab === 'games') content = g.markets.filter(m => !m.qb_id).map(marketRow).join('');
    else content = [g.away,g.home].map(team => {
      const candidates = g.qbs.filter(q => q.team === team);
      const key = `${g.id}:${team}`;
      const chosen = candidates.find(q => q.id === qbChoices.get(key)) || candidates[0];
      if (!chosen) return `<p class="hint">${escape(team)}: no prior QB starts available. No invented forecast.</p>`;
      return `<div class="bets-qb"><label>Assumed ${escape(team)} starting QB<select data-qb="${escape(key)}">${candidates.map(q => `<option value="${escape(q.id)}"${q.id === chosen.id ? ' selected' : ''}>${escape(q.name)}${q.assumed_starter ? ' · recent starter' : ' · alternate'}</option>`).join('')}</select></label><p class="hint">${chosen.prior_starts} prior starts · ${chosen.matchup_games} vs this opponent · last seen ${new Date(chosen.last_seen).toLocaleDateString()}. Confirm availability.</p>${g.markets.filter(m => m.qb_id === chosen.id).map(marketRow).join('')}</div>`;
    }).join('');
    return `<article class="bets-game-card"><header><div><h3>${escape(g.away)} <span>@</span> ${escape(g.home)}</h3><small>${new Date(g.kickoff_at).toLocaleString()}${g.started ? ' · Started / historical analysis' : ''}</small></div><div class="bets-score"><span>Model score</span><strong>${escape(g.away)} ${g.away_mean} · ${escape(g.home)} ${g.home_mean}</strong></div></header>${content}</article>`;
  }).join('') || '<p class="empty-state">No unstarted games match this filter. Choose another week or turn off “Unstarted games only” for historical analysis.</p>';
}

function renderLegs() {
  el('bets-leg-count').textContent = legs.length;
  el('bets-legs').innerHTML = legs.map((leg,index) => {
    const m = markets.get(leg.market_id);
    const g = board.games.find(g => g.id === m.game_id);
    return `<article class="bet-leg" data-leg="${index}"><div><strong>${escape(m.qb_name || `${m.away} @ ${m.home}`)}</strong><button data-remove="${index}" aria-label="Remove ${escape(m.label)}">×</button></div><p>${escape(m.label)} · ${escape(sideLabel(m,leg.side,leg.line))}${g.started ? ' · STARTED / HISTORICAL' : ''}</p><small>Our model estimate</small><div class="bet-leg-inputs">${m.kind !== 'moneyline' ? `<label>${m.kind === 'spread' ? `${m.home} handicap` : 'Line'}<input data-leg-field="line" type="number" step="0.5" value="${escape(leg.line)}"></label>` : ''}</div><div class="bet-leg-stats" data-leg-stats="${index}"></div></article>`;
  }).join('') || '<p class="empty-state">Select a side to start comparing a parlay.</p>';
}
function invalidateSlip() {
  ++slipRequest; clearTimeout(timer); evaluation = null; el('bets-parlay').innerHTML = '';
  document.querySelectorAll('[data-leg-stats]').forEach(node => { node.innerHTML = ''; });
  el('bets-copy').disabled = true;
  saveDraft(); timer = setTimeout(evaluateSlip, 250);
}
async function evaluateSlip() {
  const request = ++slipRequest;
  if (!board || !legs.length) { el('bets-slip-status').textContent = ''; return; }
  el('bets-slip-status').textContent = 'Evaluating shared scenarios…';
  try {
    const data = await api('/api/bets/evaluate', {season:board.season, week:board.week, legs, stake:el('bets-stake').value, pricing:'model'});
    if (request !== slipRequest) return;
    evaluation = data;
    data.legs.forEach((leg,index) => { const node = document.querySelector(`[data-leg-stats="${index}"]`); if (node) node.innerHTML = priceStats(leg); });
    const p = data.parlay;
    el('bets-parlay').innerHTML = `<div class="bets-parlay-main"><span>${legs.length === 1 ? 'Single-leg' : 'Joint parlay'} win estimate</span><strong>${percent(p.win_probability)}</strong><small>${p.same_game ? 'Same-game dependence included by assumption' : 'Separate games assumed independent'} · uncalibrated</small></div><dl class="bets-parlay-metrics"><dt>Our fair odds, no pushes</dt><dd>${signed(p.fair_american)}</dd><dt>No-push win probability</dt><dd>${percent(p.conditional_win_probability)}</dd><dt>Naive independent estimate</dt><dd>${percent(p.independent_win_probability)}</dd><dt>Survives with push(es)</dt><dd>${percent(p.push_survival_probability)}</dd><dt>Return at our odds</dt><dd>${money(p.model_return)}</dd><dt>Profit at our odds</dt><dd>${money(p.model_profit)}</dd></dl><p class="hint">Fair odds condition on no pushed/voided legs (${percent(p.no_push_probability)} of simulations). These are our estimates, not an offered payout. Return includes stake. “—” means no finite estimate from the sampled outcomes.</p>`;
    el('bets-slip-status').textContent = p.win_probability === 0 ? 'No all-win scenarios sampled. Check for conflicting legs; this is not proof of impossibility.' : 'Our model odds are ready to copy for your own comparisons.';
    el('bets-copy').disabled = false;
  } catch (error) { if (request === slipRequest) el('bets-slip-status').textContent = error.message; }
}

el('bets-season').addEventListener('change', () => { setWeeks(1); loadBoard(); });
el('bets-week').addEventListener('change', loadBoard);
for (const id of ['bets-game','bets-upcoming','bets-sort']) el(id).addEventListener('change', () => { page = 0; renderBoard(); });
document.querySelector('.bets-market-tabs').addEventListener('click', event => {
  const button = event.target.closest('[data-market-tab]'); if (!button) return;
  tab = button.dataset.marketTab; page = 0;
  document.querySelectorAll('[data-market-tab]').forEach(b => b.classList.toggle('active', b === button)); renderBoard();
});
el('bets-previous').addEventListener('click', () => { page--; renderBoard(); });
el('bets-next').addEventListener('click', () => { page++; renderBoard(); });
el('bets-board').addEventListener('change', event => {
  if (event.target.dataset.qb) { qbChoices.set(event.target.dataset.qb, event.target.value); renderBoard(); }
});
el('bets-board').addEventListener('click', async event => {
  const row = event.target.closest('[data-market]'); if (!row) return;
  const m = markets.get(row.dataset.market); const q = quote(m);
  const add = event.target.closest('[data-add]');
  if (add) {
    const prior = legs.findIndex(leg => leg.market_id === m.id);
    const leg = {market_id:m.id, side:add.dataset.add, line:q.line};
    if (prior >= 0) legs[prior] = leg;
    else if (legs.length < 16) legs.push(leg);
    else { el('bets-slip-status').textContent = 'Maximum 16 selections.'; return; }
    renderLegs(); renderBoard(); invalidateSlip(true);
  }
  if (event.target.closest('[data-reprice]')) {
    const line = row.querySelector('[data-quote-line]')?.value ?? null;
    const generation = boardRequest;
    const button = row.querySelector('[data-reprice]'); button.disabled = true;
    try {
      // Separate requests: opposite selections are intentionally invalid in a parlay.
      const prices = {};
      for (const side of m.sides) {
        const data = await api('/api/bets/evaluate', {season:board.season,week:board.week,pricing:'model',legs:[{market_id:m.id,side,line}]});
        prices[side] = data.legs[0];
      }
      if (generation !== boardRequest) return;
      edits.set(m.id, {line:line === null ? null : Number(line), odds:Object.fromEntries(Object.entries(prices).map(([k,v]) => [k,v.fair_american])), prices,source:'model'});
      renderBoard();
    } catch (error) { if (generation === boardRequest) row.querySelector('.bet-price-error').textContent = error.message; }
    finally { button.disabled = false; }
  }
});
el('bets-legs').addEventListener('click', event => {
  const button = event.target.closest('[data-remove]'); if (!button) return;
  legs.splice(Number(button.dataset.remove),1); renderLegs(); renderBoard(); invalidateSlip(true);
});
el('bets-legs').addEventListener('change', event => {
  const field = event.target.dataset.legField; if (!field) return;
  const index = Number(event.target.closest('[data-leg]').dataset.leg);
  legs[index][field] = event.target.value;
  renderLegs(); invalidateSlip(true);
});
el('bets-stake').addEventListener('input', () => invalidateSlip());
el('bets-clear').addEventListener('click', () => { legs = []; renderLegs(); renderBoard(); invalidateSlip(true); });
el('bets-copy').addEventListener('click', async () => {
  if (!evaluation) return;
  const lines = legs.map((leg,index) => { const m = markets.get(leg.market_id); const result = evaluation.legs[index]; return `${m.away} @ ${m.home} | ${m.qb_name || ''} ${m.label}: ${sideLabel(m,leg.side,leg.line)} | Our fair odds ${signed(result.fair_american)} | Win ${percent(result.win_probability)}`; });
  const p = evaluation.parlay;
  const text = [`NFL ${board.season} Week ${board.week} · OUR MODEL ODDS from imported NFL stats`, ...lines,
    `Joint model win estimate: ${percent(p.win_probability)} (uncalibrated)`,
    `Our fair parlay odds: ${signed(p.fair_american)} (conditional on no pushes/voids)`,
    `Model: ${board.model}; forecast cutoff: ${board.cutoff}`].join('\n');
  try { await navigator.clipboard.writeText(text); el('bets-slip-status').textContent = 'Our odds copied.'; }
  catch { el('bets-slip-status').textContent = 'Clipboard unavailable in this browser.'; }
});
loadHome().catch(error => { el('bets-error').textContent = error.message; });

}
