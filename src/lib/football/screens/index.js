// @ts-nocheck
// Adapted from football/web; all state belongs to this Svelte mount.
export function mount(scope) {
const { document, window, fetch, setTimeout, clearTimeout, setInterval, clearInterval } = scope;
const $ = (id) => document.getElementById(id);
const selected = new Map();
let coverage = [], matches = [], offset = 0, total = 0, requestVersion = 0, periodVersion = 0, loadingPeriods = false, selectionVersion = 0, timer;
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const label = (key) => key.replaceAll('_',' ').replace(/\b\w/g, c => c.toUpperCase()).replace(/\b(Epa|Cpoe|Ppr|Tds|Fg|Pat|Qb|Yac)\b/g, c => c.toUpperCase());
function toNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}
function calculateSleeperFantasyPPR(stats = {}) {
  if (!stats || typeof stats !== 'object') return 0;
  const passingYards = toNumber(stats.passing_yards);
  const passingTds = toNumber(stats.passing_tds);
  const passingInterceptions = toNumber(stats.passing_interceptions);
  const rushingYards = toNumber(stats.rushing_yards);
  const rushingTds = toNumber(stats.rushing_tds);
  const receivingYards = toNumber(stats.receiving_yards);
  const receivingTds = toNumber(stats.receiving_tds);
  const receptions = toNumber(stats.receptions);
  const passingTwoPt = toNumber(stats.passing_2pt_conversions);
  const rushingTwoPt = toNumber(stats.rushing_2pt_conversions);
  const receivingTwoPt = toNumber(stats.receiving_2pt_conversions);
  const specialTeamsTds = toNumber(stats.special_teams_tds);
  const fumbleRecoveryTds = toNumber(stats.fumble_recovery_tds);
  const fumblesLost = toNumber(stats.fumbles_lost_total)
    || (toNumber(stats.rushing_fumbles_lost) + toNumber(stats.receiving_fumbles_lost));
  const fieldGoalMade =
    toNumber(stats.fg_made_0_19) + toNumber(stats.fg_made_20_29) + toNumber(stats.fg_made_30_39);
  const fieldGoalMade40To49 = toNumber(stats.fg_made_40_49);
  const fieldGoalMade50Plus = toNumber(stats.fg_made_50_59) + toNumber(stats.fg_made_60_);
  const fieldGoalMissed =
    toNumber(stats.fg_missed_0_19) + toNumber(stats.fg_missed_20_29) + toNumber(stats.fg_missed_30_39)
    + toNumber(stats.fg_missed_40_49) + toNumber(stats.fg_missed_50_59) + toNumber(stats.fg_missed_60_);
  const extraPointsMade = toNumber(stats.pat_made);
  const extraPointsMissed = toNumber(stats.pat_missed);

  const score =
    passingYards * 0.04 +
    passingTds * 4 +
    passingInterceptions * -1 +
    (rushingYards + receivingYards) * 0.10 +
    (rushingTds + receivingTds) * 6 +
    receptions +
    (passingTwoPt + rushingTwoPt + receivingTwoPt) * 2 +
    fumblesLost * -2 +
    (specialTeamsTds + fumbleRecoveryTds) * 6 +
    fieldGoalMade * 3 +
    fieldGoalMade40To49 * 4 +
    fieldGoalMade50Plus * 5 +
    fieldGoalMissed * -1 +
    extraPointsMade +
    extraPointsMissed * -1;

  return Number(score.toFixed(2));
}
function applySleeperFantasyPPR(record) {
  if (!record || record.kind !== 'player' || record.scope !== 'game' || !record.stats) return record;
  return {
    ...record,
    stats: {
      ...record.stats,
      sleeper_fantasy_ppr: calculateSleeperFantasyPPR(record.stats),
    },
  };
}
async function api(path, params={}) {
  const response = await fetch(`/api/${path}?${new URLSearchParams(params)}`);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Unable to load data');
  return data;
}
function options(id, values, text, value) {
  $(id).innerHTML = values.map(v => `<option value="${escapeHtml(value(v))}">${escapeHtml(text(v))}</option>`).join('');
}
function context() {
  return {year:$('year').value, phase:$('phase').value, kind:$('kind').value,
    mode:$('mode').value, week:$('week').value, game:$('game').value, q:$('search').value, offset};
}
function resultSubtitle(r) {
  return [r.team, r.position, r.season, r.phase === 'REG' ? 'Regular season' : 'Playoffs',
    r.scope === 'game' ? `Week ${r.week} · ${r.game_id.split('_').slice(2).join(' @ ')}` : 'Season total'].filter(Boolean).join(' · ');
}
function renderResults() {
  $('results').innerHTML = matches.map(r => `<div class="result"><div><strong>${escapeHtml(r.name)}</strong><small>${escapeHtml(resultSubtitle(r))}</small></div><button data-add="${escapeHtml(r.id)}" ${selected.has(r.id) ? 'disabled' : ''} aria-label="Add ${escapeHtml(r.name)} to comparison">${selected.has(r.id) ? 'Added' : '+ Add'}</button></div>`).join('');
  $('previous').disabled = offset === 0;
  $('next').disabled = offset + matches.length >= total;
}
async function search() {
  if (loadingPeriods) return;
  const version = ++requestVersion;
  $('status').textContent = 'Searching…';
  matches = []; total = 0; renderResults();
  const params = context();
  if (!params.year || (params.mode === 'week' && !params.week) || (params.mode === 'game' && !params.game)) {
    $('status').textContent = 'No imported statistics for this period. Select another season or phase.';
    return;
  }
  try {
    const data = await api('search', params);
    if (version !== requestVersion) return;
    matches = data.results; total = data.total;
    $('status').textContent = total ? `${offset+1}–${offset+matches.length} of ${total} results` : 'No recorded statistics match. A bye or a player without a recorded stat line will not appear.';
    renderResults();
  } catch (error) { if (version === requestVersion) $('status').textContent = error.message; }
}
async function updatePeriods() {
  const version = ++periodVersion;
  ++requestVersion; loadingPeriods = true;
  clearTimeout(timer); matches = []; total = 0; offset = 0; renderResults();
  $('week').innerHTML = ''; $('game').innerHTML = '';
  $('week-field').hidden = $('mode').value !== 'week';
  $('game-field').hidden = $('mode').value !== 'game';
  $('status').textContent = 'Loading periods…';
  if (!$('year').value) { loadingPeriods = false; return; }
  try {
    const data = await api('periods', {year:$('year').value, phase:$('phase').value});
    if (version !== periodVersion) return;
    options('week', data.weeks, w => `Week ${w}`, w => w);
    options('game', data.games, g => `W${g.week} · ${g.away} @ ${g.home} · ${g.date || ''}`, g => g.id);
    loadingPeriods = false;
    search();
  } catch(error) { if(version === periodVersion) { loadingPeriods = false; $('status').textContent = error.message; } }
}
const metadata = new Set(['player_id','player_name','player_display_name','position','position_group','headshot_url','season','season_type','recent_team','team','opponent_team','week','game_id']);
function group(key) {
  if (['games','wins','losses','ties','points_for','points_against','fantasy_points','fantasy_points_ppr','sleeper_fantasy_ppr'].includes(key)) return 'Overview';
  if (/^(pass|completions|attempts|sack|pacr)/.test(key)) return 'Passing';
  if (/^(rush|carries)/.test(key)) return 'Rushing';
  if (/^(receiv|receptions|targets|target_share|air_yards_share|wopr|racr)/.test(key)) return 'Receiving';
  if (/^(def_|fumble_recovery)/.test(key)) return 'Defense';
  if (/^(fg_|pat_|gwfg_|pt_|punt_|kickoff_|special_)/.test(key)) return 'Special teams';
  return 'Other';
}
const groups = ['Overview','Passing','Rushing','Receiving','Defense','Special teams','Other'];
function display(value) {
  if (value === null || value === undefined || value === '') return '<span class="missing">—</span>';
  if (typeof value === 'number') return `<span class="metric-value" title="${value}">${value.toLocaleString(undefined,{maximumFractionDigits:3})}</span>`;
  return escapeHtml(value);
}
function renderComparison() {
  const records = [...selected.values()];
  $('count').textContent = `${records.length} / 6`;
  if (!records.length) {
    $('comparison').innerHTML = '<div class="empty"><span class="empty-symbol">↔</span><h3>Your comparison starts here</h3><p>Add players or teams from the search panel.<br>Compare the same player across years, or two sides of a matchup.</p></div>';
    return;
  }
  const query = $('stat-filter').value.toLowerCase();
  const keys = [...new Set(records.flatMap(r => Object.keys(r.stats)))].filter(key =>
    !metadata.has(key) && `${key} ${label(key)}`.toLowerCase().includes(query) &&
    (!$('hide-zero').checked || records.some(r => r.stats[key] !== null && r.stats[key] !== undefined && r.stats[key] !== '' && r.stats[key] !== 0)));
  let body = '';
  for (const section of groups) {
    const fields = keys.filter(k => group(k) === section);
    if (!fields.length) continue;
    body += `<tr class="section"><th scope="row">${section}</th>${records.map(() => '<td></td>').join('')}</tr>`;
    body += fields.map(k => `<tr><th scope="row" title="${escapeHtml(k)}">${escapeHtml(label(k))}</th>${records.map(r => `<td>${display(r.stats[k])}</td>`).join('')}</tr>`).join('');
  }
  const headings = records.map(r => {
    const game = r.details.game;
    const score = game ? `${game.gameday || ''} · ${game.away_team} ${game.away_score ?? '—'} – ${game.home_team} ${game.home_score ?? '—'}` : '';
    return `<th scope="col"><span class="column-name">${escapeHtml(r.name)}</span><span class="column-meta">${escapeHtml(resultSubtitle(r))}</span><span class="column-meta">${escapeHtml(score)}</span><button class="remove" data-remove="${escapeHtml(r.id)}" aria-label="Remove ${escapeHtml(r.name)}">Remove ×</button></th>`;
  }).join('');
  $('comparison').innerHTML = `<table><caption class="sr-only">Statistics compared across selected players or teams</caption><thead><tr><th scope="col">${keys.length} statistics</th>${headings}</tr></thead><tbody>${body || `<tr><td colspan="${records.length+1}">No statistics match these filters.</td></tr>`}</tbody></table>`;
}
$('results').addEventListener('click', async event => {
  const button = event.target.closest('[data-add]'); if (!button) return;
  if (selected.size >= 6) { $('notice').textContent = 'Remove a column before adding more than six comparisons.'; return; }
  const candidate = matches.find(r => r.id === button.dataset.add);
  if (!candidate) return;
  const first = selected.values().next().value;
  if (first && first.kind !== candidate.kind) { $('notice').textContent = 'Clear the current comparison to switch between players and teams.'; return; }
  button.disabled = true;
  const version = selectionVersion;
  try {
    const record = await api('record', {id: candidate.id});
    const enrichedRecord = applySleeperFantasyPPR(record);
    if (version !== selectionVersion) return;
    // Check again after the request in case another click changed the selection.
    const current = selected.values().next().value;
    if (selected.size < 6 && (!current || current.kind === enrichedRecord.kind)) selected.set(enrichedRecord.id,enrichedRecord);
    $('notice').textContent = '';
    renderComparison(); renderResults();
  } catch(error) { $('notice').textContent = error.message; button.disabled = false; }
});
$('comparison').addEventListener('click', event => { const button = event.target.closest('[data-remove]'); if(button) { selected.delete(button.dataset.remove); renderComparison(); renderResults(); } });
$('clear').addEventListener('click', () => { ++selectionVersion; selected.clear(); $('notice').textContent=''; renderComparison(); renderResults(); });
for (const id of ['year','phase','mode']) $(id).addEventListener('change',updatePeriods);
for (const id of ['kind','week','game']) $(id).addEventListener('change',() => { clearTimeout(timer); offset=0; search(); });
$('search').addEventListener('input',() => { ++requestVersion; clearTimeout(timer); offset=0; timer=setTimeout(search,200); });
$('previous').addEventListener('click',() => { offset=Math.max(0,offset-30); search(); });
$('next').addEventListener('click',() => { offset+=30; search(); });
$('stat-filter').addEventListener('input',renderComparison);
$('hide-zero').addEventListener('change',renderComparison);
async function start() {
  try {
    const data = await api('catalog'); coverage = data.coverage;
    const years = [...new Set(coverage.map(r => r.season))].sort((a,b) => b-a);
    options('year',years,y=>y,y=>y);
    $('year').disabled = $('search').disabled = !years.length;
    $('coverage').textContent = years.length ? `${years.at(-1)}–${years[0]} · ${years.length} seasons` : 'No seasons imported';
    $('freshness').textContent = `nflverse · ${data.updated_at ? `Last imported ${data.updated_at} UTC` : 'No data imported yet.'}${data.excluded_rows ? ` · ${data.excluded_rows} source rows excluded for missing identifiers.` : ''}`;
    if (years.length) await updatePeriods();
    else $('status').textContent = 'No data yet. Import a season in Football Settings, then refresh.';
  } catch(error) { $('status').textContent = error.message; $('coverage').textContent = 'Unable to load seasons'; }
}
start();

}
