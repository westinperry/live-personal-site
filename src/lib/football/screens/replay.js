// @ts-nocheck
// Adapted from football/web; all state belongs to this Svelte mount.
export function mount(scope) {
const { document, window, fetch, setTimeout, clearTimeout, setInterval, clearInterval } = scope;
'use strict';
const replayEl = id => document.getElementById(`replay-${id}`);
const replayEscape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let replayPeriods = [], replayData = null, replayIndex = -1, replayRequest = 0, replayTimer = null;
const metricNames = {completions:'Completions',attempts:'Pass attempts',passing_yards:'Pass yards',passing_tds:'Pass TD',interceptions:'INT',sacks:'Sacks taken',carries:'Carries',rushing_yards:'Rush yards',rushing_tds:'Rush TD',targets:'Targets',receptions:'Receptions',receiving_yards:'Rec yards',receiving_tds:'Rec TD'};

async function replayApi(path, options = {}) {
  const response = await fetch(path, options);
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || 'Unable to load replay');
  return body;
}
function replayOptions(id, values, selected) {
  const select = replayEl(id);
  select.innerHTML = values.map(([value, label]) => `<option value="${replayEscape(value)}">${replayEscape(label)}</option>`).join('');
  if (values.some(([value]) => String(value) === String(selected))) select.value = selected;
  select.disabled = !values.length;
}
function stopReplay() {
  clearInterval(replayTimer); replayTimer = null;
  replayEl('auto').textContent = 'Autoplay'; replayEl('auto').setAttribute('aria-pressed', 'false');
}
function clearReplay(message) {
  stopReplay(); replayData = null; replayIndex = -1;
  replayEl('content').hidden = true; replayEl('error').textContent = '';
  replayEl('status').textContent = message;
}
async function loadReplay() {
  const token = ++replayRequest;
  clearReplay('Loading imported games…');
  try {
    replayEl('workspace').hidden = false;
    const catalog = await replayApi('/api/replay/catalog');
    if (token !== replayRequest) return;
    replayPeriods = catalog.periods;
    replayOptions('season', [...new Set(replayPeriods.map(p => p.season))].map(s => [s, s]));
    if (!replayPeriods.length) {
      ['phase', 'week', 'game'].forEach(id => replayOptions(id, []));
      replayEl('status').textContent = 'No imported play-by-play yet. Use Settings → Sync latest data, or import an older season from the command line.';
      return;
    }
    updateReplayPeriods(true);
  } catch (error) { if (token === replayRequest) replayFailure(error); }
}
function updateReplayPeriods(resetPhase = false) {
  const season = Number(replayEl('season').value);
  const phases = [...new Set(replayPeriods.filter(p => p.season === season).map(p => p.phase))];
  replayOptions('phase', phases.map(p => [p, p === 'REG' ? 'Regular season' : 'Playoffs']), resetPhase ? 'REG' : replayEl('phase').value);
  const weeks = replayPeriods.filter(p => p.season === season && p.phase === replayEl('phase').value).map(p => p.week);
  replayOptions('week', weeks.map(w => [w, `Week ${w}`]), resetPhase ? null : replayEl('week').value);
  loadReplayGames();
}
async function loadReplayGames() {
  const token = ++replayRequest;
  clearReplay('Loading games…'); replayOptions('game', []);
  const params = new URLSearchParams({season: replayEl('season').value, phase: replayEl('phase').value, week: replayEl('week').value});
  try {
    const data = await replayApi(`/api/replay/games?${params}`);
    if (token !== replayRequest) return;
    replayOptions('game', data.games.map(g => [g.id, `${g.away_team} at ${g.home_team} · ${g.gameday || ''} · ${g.plays} events`]));
    if (data.games.length) loadReplayGame();
    else replayEl('status').textContent = 'No imported events for this week.';
  } catch (error) { if (token === replayRequest) replayFailure(error); }
}
async function loadReplayGame() {
  const token = ++replayRequest;
  clearReplay('Loading play-by-play…');
  try {
    const data = await replayApi(`/api/replay/game?${new URLSearchParams({game_id: replayEl('game').value})}`);
    if (token !== replayRequest) return;
    replayData = data;
    replayEl('status').textContent = `${data.plays.length} imported events · local nflverse data · no live feed`;
    replayEl('timeline').max = data.plays.length;
    replayEl('notes').innerHTML = data.notes.map(note => `<p>${replayEscape(note)}</p>`).join('');
    replayEl('content').hidden = false;
    renderReplay();
  } catch (error) { if (token === replayRequest) replayFailure(error); }
}
function replayFailure(error) {
  clearReplay('Replay unavailable. Try selecting a game again or refresh the page.');
  replayEl('error').textContent = error.message;
}
function replayTotals(data, through) {
  // Rebuild from deltas: stepping backward or jumping cannot double count.
  const totals = Object.fromEntries(data.players.map(p => [p.key, Object.fromEntries(data.metrics.map(m => [m, 0]))]));
  for (const play of data.plays.slice(0, through + 1)) {
    for (const [key, changes] of Object.entries(play.changes)) {
      for (const [metric, value] of Object.entries(changes)) totals[key][metric] += value;
    }
  }
  return totals;
}
function replayField(play) {
  const field = play?.field, x = yards => 50 + yards * 5;
  let svg = '<svg viewBox="0 0 600 230" role="img" aria-labelledby="replay-field-title"><title id="replay-field-title">Schematic football field, offense moves left to right</title><rect width="600" height="230" rx="5" fill="#224d39"/><rect x="50" y="15" width="500" height="200" fill="#306449" stroke="#e6eee5"/>';
  for (let yard = 0; yard <= 100; yard += 10) {
    svg += `<path d="M${x(yard)} 15V215" stroke="#c7dcc9" opacity=".6"/>`;
    if (yard > 0 && yard < 100) svg += `<text x="${x(yard)}" y="40" text-anchor="middle" fill="#e6eee5" font-size="12">${Math.min(yard, 100-yard)}</text>`;
  }
  if (field?.start != null) {
    if (field.first_down != null) svg += `<path d="M${x(field.first_down)} 15V215" stroke="#ffdf65" stroke-width="3" stroke-dasharray="6 4"/>`;
    svg += `<path d="M${x(field.start)} 15V215" stroke="#82cfff" stroke-width="3"/>`;
    if (field.end != null) svg += `<path d="M${x(field.start)} 120H${x(field.end)}" stroke="${field.end >= field.start ? '#d6ff35' : '#ff9d8c'}" stroke-width="9"/><circle cx="${x(field.end)}" cy="120" r="6" fill="#d6ff35"/>`;
    svg += `<circle cx="${x(field.start)}" cy="120" r="7" fill="white" stroke="#10100f"/>`;
  }
  svg += '<text x="300" y="200" text-anchor="middle" fill="#e6eee5" font-size="11">OFFENSE →</text></svg>';
  replayEl('field').innerHTML = svg;
  replayEl('direction').textContent = play?.offense ? `${play.offense} →` : 'Offense →';
  replayEl('field-note').textContent = !play ? 'Choose Next to start the replay.' : field.start == null ? 'Field position unavailable for this event.' : field.end == null ? 'Starting position shown; movement is not inferred for this event.' : 'Reported gain/loss from the starting spot; not a next-snap location or a player route.';
}
function renderReplay() {
  if (!replayData) return;
  const {game, plays, players} = replayData, play = plays[replayIndex];
  const totals = replayTotals(replayData, replayIndex);
  const changed = new Set(Object.keys(play?.changes || {}));
  for (const side of ['away', 'home']) {
    const team = game[`${side}_team`];
    replayEl(side).innerHTML = `<span>${replayEscape(team)}${play?.offense === team ? ' · possession at snap' : ''}</span><strong>${play ? play.scores[team] ?? '—' : '—'}</strong>`;
  }
  replayEl('situation').textContent = play ? `Q${play.quarter ?? '—'} · ${play.clock || '—'} at snap${play.down ? ` · ${play.down} & ${play.distance ?? '—'}` : ''}` : 'Before first imported event';
  replayEl('counter').textContent = `Event ${replayIndex + 1} / ${plays.length}`;
  replayEl('timeline').value = replayIndex + 1;
  replayEl('timeline').setAttribute('aria-valuetext', play ? `Event ${replayIndex + 1}: ${play.description}` : 'Before first event');
  replayEl('prev').disabled = replayEl('reset').disabled = replayIndex < 0;
  replayEl('next').disabled = replayEl('auto').disabled = replayIndex >= plays.length - 1;
  replayEl('play-label').textContent = play ? `${play.type.replaceAll('_', ' ')} · source play ${play.play_id}${play.touchdown ? ' · TOUCHDOWN' : ''}${play.turnover ? ' · TURNOVER' : ''}` : 'READY TO REPLAY';
  replayEl('description').textContent = play?.description || 'Start at the beginning, or jump to any event on the timeline.';
  const facts = play ? [['Gain', play.gain], ['Air yards', play.air_yards], ['After catch', play.yards_after_catch], ['Penalty yards', play.penalty_yards]] : [];
  replayEl('play-stats').innerHTML = facts.filter(([,v]) => v != null).map(([label, value]) => `<div><dt>${label}</dt><dd>${replayEscape(value)}</dd></div>`).join('');
  replayEl('changes').innerHTML = Object.entries(play?.changes || {}).map(([key, delta]) => {
    const name = players.find(p => p.key === key)?.name || key;
    return `<p><strong>${replayEscape(name)}</strong> ${Object.entries(delta).map(([metric, value]) => `${value > 0 ? '+' : ''}${value} ${metricNames[metric]}`).join(' · ')}</p>`;
  }).join('');
  replayEl('play-note').textContent = [play?.penalty, ...(play?.notes || [])].filter(Boolean).join(' ');
  replayField(play);
  const groups = [
    {label:'Passing', positions:['QB'], metrics:['completions','attempts','passing_yards','passing_tds','interceptions','sacks'], headers:['Cmp','Att','Yds','TD','INT','Sk']},
    {label:'Rushing', positions:['RB','FB'], metrics:['carries','rushing_yards','rushing_tds'], headers:['Att','Yds','TD']},
    {label:'Receiving', positions:['WR','TE','RB','FB'], metrics:['targets','receptions','receiving_yards','receiving_tds'], headers:['Tgt','Rec','Yds','TD']},
  ];
  replayEl('teams').innerHTML = [game.away_team, game.home_team].map(team => `<section class="replay-team"><h3>${replayEscape(team)}</h3>${groups.map(group => {
    const rows = players.filter(p => p.team === team && (group.positions.includes(p.position) || group.metrics.some(m => totals[p.key][m] !== 0)));
    return `<table><caption>${group.label}</caption><thead><tr><th scope="col">Player</th>${group.metrics.map((m,i) => `<th scope="col" title="${metricNames[m]}">${group.headers[i]}</th>`).join('')}</tr></thead><tbody>${rows.length ? rows.map(p => `<tr class="${changed.has(p.key) ? 'replay-affected' : ''}"><th scope="row">${replayEscape(p.name)}</th>${group.metrics.map(m => `<td>${totals[p.key][m]}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${group.metrics.length+1}">No player stats yet</td></tr>`}</tbody></table>`;
  }).join('')}</section>`).join('');
}
function stepReplay(index) {
  if (!replayData) return;
  replayIndex = Math.max(-1, Math.min(index, replayData.plays.length - 1));
  if (replayIndex === replayData.plays.length - 1) stopReplay();
  renderReplay();
}
replayEl('season').addEventListener('change', () => updateReplayPeriods(true));
replayEl('phase').addEventListener('change', () => updateReplayPeriods());
replayEl('week').addEventListener('change', loadReplayGames);
replayEl('game').addEventListener('change', loadReplayGame);
replayEl('prev').addEventListener('click', () => { stopReplay(); stepReplay(replayIndex - 1); });
replayEl('next').addEventListener('click', () => { stopReplay(); stepReplay(replayIndex + 1); });
replayEl('reset').addEventListener('click', () => { stopReplay(); stepReplay(-1); });
replayEl('timeline').addEventListener('input', event => { stopReplay(); stepReplay(Number(event.target.value) - 1); });
replayEl('auto').addEventListener('click', () => {
  if (replayTimer) return stopReplay();
  if (!replayData || replayIndex >= replayData.plays.length - 1) return;
  replayEl('auto').textContent = 'Pause'; replayEl('auto').setAttribute('aria-pressed', 'true');
  replayTimer = setInterval(() => stepReplay(replayIndex + 1), Number(replayEl('speed').value));
});
replayEl('speed').addEventListener('change', stopReplay);
document.addEventListener('visibilitychange', () => { if (document.hidden) stopReplay(); });
window.addEventListener('pagehide', stopReplay);
document.addEventListener('keydown', event => {
  if (event.altKey || event.ctrlKey || event.metaKey || /^(INPUT|SELECT|TEXTAREA)$/.test(event.target.tagName) || event.target.isContentEditable || !replayData) return;
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault(); stopReplay(); stepReplay(replayIndex + (event.key === 'ArrowLeft' ? -1 : 1));
  }
});

loadReplay();

}
