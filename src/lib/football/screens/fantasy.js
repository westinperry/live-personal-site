// @ts-nocheck
// Adapted from football/web; all state belongs to this Svelte mount.
export function mount(scope) {
const { document, window, fetch, setTimeout, clearTimeout, setInterval, clearInterval } = scope;
(function () {
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[character]));
  const label = key => key.replaceAll('_', ' ').replace(/\b\w/g, letter => letter.toUpperCase())
    .replace(/\b(Ppr|Tds|Yac|Epa|Cpoe|Qb|Fg|Pat)\b/g, value => value.toUpperCase());
  const format = value => Number(value || 0).toLocaleString(undefined, {maximumFractionDigits: 2});
  const priority = ['fantasy_points_ppr', 'fantasy_points', 'passing_yards', 'passing_tds',
    'rushing_yards', 'rushing_tds', 'receptions', 'receiving_yards', 'receiving_tds',
    'targets', 'carries', 'fg_made', 'def_sacks', 'def_interceptions'];

  class PlayerStatsModal {
    constructor(dialog) {
      this.dialog = dialog;
      this.content = dialog.querySelector('#player-modal-content');
      this.name = dialog.querySelector('#player-modal-name');
      this.meta = dialog.querySelector('#player-modal-meta');
      this.searchForm = dialog.querySelector('#player-modal-search-form');
      this.searchInput = dialog.querySelector('#player-modal-search');
      this.searchResults = dialog.querySelector('#player-modal-search-results');
      this.swapButton = dialog.querySelector('#player-modal-swap');
      this.data = null;
      this.originalData = null;
      this.comparisonData = null;
      this.showingComparison = false;
      this.openVersion = 0;
      this.searchVersion = 0;
      this.searchTimer = null;
      this.tab = 'overview';
      this.trendScope = 'year';
      this.trendMetric = null;
      this.trendSeason = null;
      this.trendNormalize = false;
      this.opponentMetric = null;
      this.selectedOpponent = null;
      this.opponentSelections = new Map();
      this.opponentStartSeason = null;
      this.opponentEndSeason = null;
      this.opponentRanges = new Map();
    }

    bind(root = document) {
      root.addEventListener('click', event => {
        const trigger = event.target.closest('[data-player]');
        if (trigger) this.open(trigger.dataset.player);
      });
      this.dialog.addEventListener('click', event => {
        if (event.target === this.dialog || event.target.closest('[data-player-close]')) this.dialog.close();
        const tab = event.target.closest('[data-player-tab]');
        if (tab) this.setTab(tab.dataset.playerTab);
        const result = event.target.closest('[data-player-search-result]');
        if (result) this.selectComparison(result.dataset.playerSearchResult);
        if (event.target.closest('#player-modal-swap')) this.swapPlayers();
      });
      this.searchForm.addEventListener('submit', event => {
        event.preventDefault();
        clearTimeout(this.searchTimer);
        this.searchPlayers();
      });
      this.searchInput.addEventListener('input', () => {
        clearTimeout(this.searchTimer);
        if (!this.searchInput.value.trim()) return this.clearSearch();
        this.searchTimer = setTimeout(() => this.searchPlayers(), 220);
      });
      this.content.addEventListener('change', event => {
        if (event.target.id === 'trend-scope') this.trendScope = event.target.value;
        if (event.target.id === 'trend-metric') this.trendMetric = event.target.value;
        if (event.target.id === 'trend-season') this.trendSeason = Number(event.target.value);
        if (event.target.id === 'trend-normalize') this.trendNormalize = event.target.checked;
        if (event.target.id === 'opponent-metric') this.opponentMetric = event.target.value;
        if (event.target.id === 'opponent-start-season') {
          this.opponentStartSeason = Number(event.target.value);
          if (this.opponentStartSeason > this.opponentEndSeason) this.opponentEndSeason = this.opponentStartSeason;
          this.rememberOpponentRange();
        }
        if (event.target.id === 'opponent-end-season') {
          this.opponentEndSeason = Number(event.target.value);
          if (this.opponentEndSeason < this.opponentStartSeason) this.opponentStartSeason = this.opponentEndSeason;
          this.rememberOpponentRange();
        }
        this.render();
      });
      this.content.addEventListener('click', event => {
        const opponent = event.target.closest('[data-opponent]');
        if (!opponent) return;
        this.selectedOpponent = this.selectedOpponent === opponent.dataset.opponent ? null : opponent.dataset.opponent;
        if (this.data?.entity_id) this.opponentSelections.set(this.data.entity_id, this.selectedOpponent);
        this.renderOpponents();
      });
    }

    async open(playerId) {
      const version = ++this.openVersion;
      this.data = null;
      this.originalData = null;
      this.comparisonData = null;
      this.showingComparison = false;
      this.opponentSelections.clear();
      this.opponentRanges.clear();
      this.swapButton.hidden = true;
      this.clearSearch(true);
      this.name.textContent = 'Player statistics';
      this.meta.textContent = 'NFLVERSE HISTORY';
      this.content.innerHTML = '<p class="empty-state">Loading history from the local database…</p>';
      this.setTab('overview', false);
      if (!this.dialog.open) this.dialog.showModal();
      try {
        const data = await this.fetchHistory(playerId);
        if (version !== this.openVersion) return;
        this.originalData = data;
        this.applyPlayer(data, true);
      } catch (error) {
        if (version === this.openVersion) this.content.innerHTML = `<p class="page-error">${escapeHtml(error.message)}</p>`;
      }
    }

    async fetchHistory(playerId) {
      const response = await fetch(`/api/fantasy/player?player_id=${encodeURIComponent(playerId)}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Unable to load player history');
      return data;
    }

    applyPlayer(data, resetControls = false) {
      this.data = data;
      this.selectedOpponent = this.opponentSelections.get(data.entity_id) ?? null;
      const savedRange = this.opponentRanges.get(data.entity_id);
      this.opponentStartSeason = savedRange?.start ?? null;
      this.opponentEndSeason = savedRange?.end ?? null;
      this.name.textContent = data.name;
      const seasonCount = new Set(data.seasons.map(row => row.season)).size;
      const view = this.comparisonData
        ? (data === this.comparisonData ? 'searched player' : 'roster player') : null;
      this.meta.textContent = [data.position, data.current_team,
        `${seasonCount} season${seasonCount === 1 ? '' : 's'}`, view].filter(Boolean).join(' · ');
      if (resetControls) {
        const metrics = this.metrics(data.seasons);
        const weeklyMetrics = this.metrics(data.weeks);
        this.trendMetric = this.preferred(metrics.length ? metrics : weeklyMetrics);
        this.trendNormalize = false;
        this.opponentMetric = this.preferred(weeklyMetrics);
        this.selectedOpponent = null;
        this.opponentSelections.set(data.entity_id, null);
        const opponentSeasons = data.weeks.filter(row => row.opponent).map(row => row.season);
        this.opponentStartSeason = opponentSeasons.length ? Math.min(...opponentSeasons) : null;
        this.opponentEndSeason = opponentSeasons.length ? Math.max(...opponentSeasons) : null;
        this.rememberOpponentRange();
        this.trendSeason = Math.max(...data.weeks.map(row => row.season), new Date().getFullYear());
      }
      this.updateSwapButton();
      this.render();
    }

    rememberOpponentRange() {
      if (!this.data?.entity_id || this.opponentStartSeason === null || this.opponentEndSeason === null) return;
      this.opponentRanges.set(this.data.entity_id, {
        start: this.opponentStartSeason,
        end: this.opponentEndSeason,
      });
    }

    clearSearch(resetInput = false) {
      ++this.searchVersion;
      clearTimeout(this.searchTimer);
      this.searchResults.hidden = true;
      this.searchResults.innerHTML = '';
      if (resetInput) this.searchInput.value = '';
    }

    async searchPlayers() {
      const query = this.searchInput.value.trim();
      if (query.length < 2) {
        this.searchResults.hidden = false;
        this.searchResults.innerHTML = '<p>Type at least two characters.</p>';
        return;
      }
      const version = ++this.searchVersion;
      this.searchResults.hidden = false;
      this.searchResults.innerHTML = '<p>Searching local players…</p>';
      try {
        const response = await fetch(`/api/fantasy/player-search?q=${encodeURIComponent(query)}`);
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || 'Unable to search players');
        if (version !== this.searchVersion) return;
        const results = payload.results.filter(player => player.player_id !== this.originalData?.entity_id);
        this.searchResults.innerHTML = results.map(player => `<button type="button" role="option" data-player-search-result="${escapeHtml(player.player_id)}"><strong>${escapeHtml(player.name)}</strong><small>${escapeHtml([player.position, player.team, `${player.first_season}–${player.latest_season}`].filter(Boolean).join(' · '))}</small></button>`).join('') || '<p>No other imported players match.</p>';
      } catch (error) {
        if (version === this.searchVersion) this.searchResults.innerHTML = `<p>${escapeHtml(error.message)}</p>`;
      }
    }

    async selectComparison(playerId) {
      const version = ++this.searchVersion;
      this.searchResults.hidden = false;
      this.searchResults.innerHTML = '<p>Loading player history…</p>';
      try {
        const data = await this.fetchHistory(playerId);
        if (version !== this.searchVersion) return;
        if (data.entity_id === this.originalData?.entity_id) return this.swapTo(false);
        this.comparisonData = data;
        this.showingComparison = true;
        this.searchInput.value = data.name;
        this.searchResults.hidden = true;
        this.applyPlayer(data);
      } catch (error) {
        if (version === this.searchVersion) this.searchResults.innerHTML = `<p>${escapeHtml(error.message)}</p>`;
      }
    }

    swapPlayers() {
      if (!this.comparisonData || !this.originalData) return;
      this.swapTo(!this.showingComparison);
    }

    swapTo(showComparison) {
      this.showingComparison = showComparison;
      this.applyPlayer(showComparison ? this.comparisonData : this.originalData);
      this.focusOpenOpponent();
    }

    focusOpenOpponent() {
      if (this.tab !== 'opponents' || !this.selectedOpponent || !this.content.querySelectorAll) return;
      const opponent = [...this.content.querySelectorAll('[data-opponent]')]
        .find(button => button.dataset.opponent === this.selectedOpponent);
      if (!opponent) return;
      opponent.focus({preventScroll: true});
      opponent.scrollIntoView({
        block: 'center',
        behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      });
    }

    updateSwapButton() {
      if (!this.comparisonData || !this.originalData) {
        this.swapButton.hidden = true;
        return;
      }
      const target = this.showingComparison ? this.originalData : this.comparisonData;
      this.swapButton.hidden = false;
      this.swapButton.textContent = `Swap to ${target.name}`;
      this.swapButton.setAttribute('aria-label', `View statistics for ${target.name}`);
    }

    setTab(tab, render = true) {
      this.tab = tab;
      this.dialog.querySelectorAll('[data-player-tab]').forEach(button =>
        button.classList.toggle('active', button.dataset.playerTab === tab));
      if (render) this.render();
    }

    metrics(rows) {
      return [...new Set(rows.flatMap(row => Object.keys(row.stats || {})))]
        .filter(key => rows.some(row => Number.isFinite(Number(row.stats?.[key]))))
        .sort((a, b) => {
          const ai = priority.indexOf(a), bi = priority.indexOf(b);
          if (ai >= 0 || bi >= 0) return (ai < 0 ? 999 : ai) - (bi < 0 ? 999 : bi);
          return label(a).localeCompare(label(b));
        });
    }

    preferred(metrics) {
      return priority.find(metric => metrics.includes(metric)) || metrics[0] || '';
    }

    render() {
      if (!this.data) return;
      if (this.tab === 'trends') this.renderTrends();
      else if (this.tab === 'opponents') this.renderOpponents();
      else this.renderOverview();
    }

    renderOverview() {
      const regular = this.data.seasons.filter(row => row.phase === 'REG');
      const latest = regular.at(-1) || this.data.seasons.at(-1);
      const cardMetrics = priority.filter(key => latest?.stats?.[key] !== undefined).slice(0, 6);
      const seasons = [...new Set(regular.map(row => row.season))];
      const recent = [...this.data.weeks].sort((a, b) => b.season - a.season || b.week - a.week).slice(0, 6);
      this.content.innerHTML = `
        <div class="player-summary"><div><span>Seasons</span><strong>${seasons.length}</strong></div><div><span>Games logged</span><strong>${this.data.weeks.length}</strong></div><div><span>Latest season</span><strong>${latest?.season || '—'}</strong></div></div>
        <section class="player-modal-section"><h3>${latest ? `${latest.season} overview` : 'Overview'}</h3><div class="stat-card-grid">${cardMetrics.map(metric => `<div><span>${escapeHtml(label(metric))}</span><strong>${format(latest.stats[metric])}</strong></div>`).join('') || '<p class="empty-state">No season statistics have been imported.</p>'}</div></section>
        <section class="player-modal-section"><h3>Recent games</h3><div class="recent-games">${recent.map(row => `<div><span><b>${row.season} · W${row.week}</b><small>${escapeHtml(row.opponent ? `vs ${row.opponent}` : 'Opponent unavailable')}</small></span><em>${escapeHtml(this.gameSummary(row.stats))}</em></div>`).join('') || '<p class="empty-state">No weekly statistics have been imported.</p>'}</div></section>`;
    }

    gameSummary(stats) {
      return priority.filter(key => stats?.[key] !== undefined).slice(0, 3)
        .map(key => `${label(key)} ${format(stats[key])}`).join(' · ') || 'Stat line available';
    }

    metricOptions(metrics, selected) {
      return metrics.map(metric => `<option value="${escapeHtml(metric)}"${metric === selected ? ' selected' : ''}>${escapeHtml(label(metric))}</option>`).join('');
    }

    renderTrends() {
      const yearlyRows = this.data.seasons.filter(row => row.phase === 'REG');
      const years = [...new Set(this.data.weeks.map(row => row.season))].sort((a, b) => b - a);
      if (!years.includes(this.trendSeason)) this.trendSeason = years[0];
      const rows = this.trendScope === 'year' ? yearlyRows : this.data.weeks.filter(row => row.season === this.trendSeason);
      const metrics = this.metrics(rows);
      if (!metrics.includes(this.trendMetric)) this.trendMetric = this.preferred(metrics);
      const points = rows.map(row => {
        const game = [row.gameday, `${row.team || this.data.current_team} vs ${row.opponent || '—'}`].filter(Boolean).join(' · ');
        const rawValue = Number(row.stats?.[this.trendMetric] || 0);
        const weeklyGames = new Set(this.data.weeks
          .filter(gameRow => gameRow.season === row.season && gameRow.phase === 'REG')
          .map(gameRow => gameRow.game_id || gameRow.week)).size;
        const storedGames = Number(row.stats?.games);
        const games = Number.isFinite(storedGames) && storedGames > 0 ? storedGames : weeklyGames;
        const normalized = this.trendScope === 'year' && this.trendNormalize && games > 0;
        return {label: this.trendScope === 'year' ? String(row.season) : `W${row.week}`,
          value: normalized ? rawValue / games : rawValue,
          detail: this.trendScope === 'year'
            ? `${row.season} regular season${normalized ? ` · ${format(rawValue)} ÷ ${games} games` : ' total'}`
            : `${row.season} Week ${row.week}${game ? ` · ${game}` : ''}`};
      });
      const perGame = this.trendScope === 'year' && this.trendNormalize;
      const displayMetric = `${label(this.trendMetric || 'Statistic')}${perGame ? ' Per Game' : ''}`;
      this.content.innerHTML = `<div class="chart-controls"><label for="trend-scope">Group by<select id="trend-scope"><option value="year"${this.trendScope === 'year' ? ' selected' : ''}>Year</option><option value="week"${this.trendScope === 'week' ? ' selected' : ''}>Week</option></select></label><label for="trend-metric">Statistic<select id="trend-metric">${this.metricOptions(metrics, this.trendMetric)}</select></label><label for="trend-season"${this.trendScope === 'year' ? ' hidden' : ''}>Season<select id="trend-season">${years.map(year => `<option${year === this.trendSeason ? ' selected' : ''}>${year}</option>`).join('')}</select></label><label class="trend-normalize" for="trend-normalize"${this.trendScope !== 'year' ? ' hidden' : ''}>Normalize<span><input id="trend-normalize" type="checkbox"${this.trendNormalize ? ' checked' : ''}> Per game</span></label></div><section class="player-modal-section chart-section"><div><h3>${escapeHtml(displayMetric)}</h3><p class="hint">${this.trendScope === 'year' ? (perGame ? 'Regular-season totals divided by games played, using locally stored data.' : 'Imported regular-season totals stored in SQLite.') : `Game-by-game results stored locally for ${this.trendSeason}.`}</p></div>${this.chart(points, displayMetric)}</section>`;
    }

    chart(points, displayMetric = label(this.trendMetric)) {
      if (!points.length) return '<p class="empty-state">No data is available for this selection.</p>';
      const width = 760, height = 300, left = 48, right = 22, top = 30, bottom = 45;
      const values = points.map(point => point.value);
      const minimum = Math.min(0, ...values), maximum = Math.max(1, ...values);
      const range = maximum - minimum || 1;
      const average = values.reduce((sum, value) => sum + value, 0) / values.length;
      const x = index => points.length === 1 ? width / 2 : left + index * ((width - left - right) / (points.length - 1));
      const y = value => top + (maximum - value) / range * (height - top - bottom);
      const line = points.map((point, index) => `${x(index)},${y(point.value)}`).join(' ');
      const labelStep = points.length > 18 ? 3 : points.length > 12 ? 2 : 1;
      const labelBelow = index => {
        if (points.length === 1) return false;
        const current = points[index].value;
        if (index === 0) return points[1].value > current;
        if (index === points.length - 1) return points[index - 1].value > current;
        const previous = points[index - 1].value, next = points[index + 1].value;
        if (previous > current && next > current) return true;
        if (previous < current && next < current) return false;
        return (previous + next) / 2 > current;
      };
      const pointMarkup = points.map((point, index) => {
        const below = labelBelow(index);
        const valueY = below
          ? Math.min(height - bottom + 17, y(point.value) + 18)
          : Math.max(14, y(point.value) - 12);
        return `<g class="chart-point" tabindex="0" role="button" aria-label="${escapeHtml(`${point.detail}: ${displayMetric} ${format(point.value)}`)}"><title>${escapeHtml(`${point.detail} · ${displayMetric}: ${format(point.value)}`)}</title><circle cx="${x(index)}" cy="${y(point.value)}" r="5"/><text class="chart-value chart-value-${below ? 'below' : 'above'}" x="${x(index)}" y="${valueY}" text-anchor="middle">${format(point.value)}</text>${index % labelStep === 0 || index === points.length - 1 ? `<text x="${x(index)}" y="${height - 13}" text-anchor="middle">${escapeHtml(point.label)}</text>` : ''}</g>`;
      }).join('');
      return `<div class="line-chart"><svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(`${displayMetric} trend; average ${format(average)}`)}"><line x1="${left}" y1="${y(0)}" x2="${width - right}" y2="${y(0)}" class="chart-axis"/><line x1="${left}" y1="${y(average)}" x2="${width - right}" y2="${y(average)}" class="chart-average"/><text class="chart-average-label" x="${width - right - 4}" y="${Math.max(13, y(average) - 6)}" text-anchor="end">AVG ${format(average)}</text><polyline points="${line}" class="chart-line"/>${pointMarkup}</svg><p class="chart-help">Dashed line shows the average of the displayed points. Hover or focus a point to see its source game.</p></div>`;
    }

    renderOpponents() {
      const availableRows = this.data.weeks.filter(row => row.opponent);
      const seasons = [...new Set(availableRows.map(row => row.season))].sort((a, b) => a - b);
      if (!seasons.includes(this.opponentStartSeason)) this.opponentStartSeason = seasons[0] ?? null;
      if (!seasons.includes(this.opponentEndSeason)) this.opponentEndSeason = seasons.at(-1) ?? null;
      this.rememberOpponentRange();
      const rows = availableRows.filter(row => row.season >= this.opponentStartSeason && row.season <= this.opponentEndSeason);
      const metrics = this.metrics(availableRows);
      if (!metrics.includes(this.opponentMetric)) this.opponentMetric = this.preferred(metrics);
      const groups = new Map();
      rows.forEach(row => {
        if (!groups.has(row.opponent)) groups.set(row.opponent, []);
        groups.get(row.opponent).push(Number(row.stats?.[this.opponentMetric] || 0));
      });
      const opponents = [...groups].map(([opponent, values]) => ({opponent, games: values.length,
        total: values.reduce((sum, value) => sum + value, 0),
        average: values.reduce((sum, value) => sum + value, 0) / values.length,
        best: Math.max(...values)})).sort((a, b) => b.average - a.average);
      const maximum = Math.max(1, ...opponents.map(row => Math.abs(row.average)));
      const seasonOptions = selected => seasons.map(year => `<option value="${year}"${year === selected ? ' selected' : ''}>${year}</option>`).join('');
      const rangeLabel = this.opponentStartSeason === this.opponentEndSeason
        ? String(this.opponentStartSeason || '') : `${this.opponentStartSeason}–${this.opponentEndSeason}`;
      this.content.innerHTML = `<div class="chart-controls opponent-controls"><label for="opponent-metric">Statistic<select id="opponent-metric">${this.metricOptions(metrics, this.opponentMetric)}</select></label><label for="opponent-start-season">From season<select id="opponent-start-season">${seasonOptions(this.opponentStartSeason)}</select></label><label for="opponent-end-season">Through season<select id="opponent-end-season">${seasonOptions(this.opponentEndSeason)}</select></label></div><section class="player-modal-section"><h3>Performance by opponent</h3><p class="hint">Per-game averages for ${escapeHtml(rangeLabel)} calculated from locally stored game records. Select an opponent to inspect every game behind the average.</p><div class="opponent-chart">${opponents.map(row => {
        const selected = this.selectedOpponent === row.opponent;
        const games = rows.filter(game => game.opponent === row.opponent).sort((a, b) => b.season - a.season || b.week - a.week);
        return `<button class="opponent-row${selected ? ' active' : ''}" data-opponent="${escapeHtml(row.opponent)}" aria-expanded="${selected}"><b>${escapeHtml(row.opponent)}</b><span><i style="width:${Math.abs(row.average) / maximum * 100}%"></i></span><strong>${format(row.average)} avg</strong><small>${row.games} game${row.games === 1 ? '' : 's'} · ${format(row.total)} total · ${format(row.best)} best</small></button>${selected ? `<div class="opponent-detail"><header><strong>${escapeHtml(this.data.name)} vs ${escapeHtml(row.opponent)}</strong><span>${escapeHtml(label(this.opponentMetric))} source games · ${escapeHtml(rangeLabel)}</span></header>${games.map(game => `<div><span><b>${game.season} · Week ${game.week}</b><small>${escapeHtml([game.gameday, `${game.team} vs ${game.opponent}`].filter(Boolean).join(' · '))}</small></span><strong><small>${escapeHtml(label(this.opponentMetric))}</small>${format(game.stats?.[this.opponentMetric] || 0)}</strong></div>`).join('')}</div>` : ''}`;
      }).join('') || '<p class="empty-state">No opponent history is available.</p>'}</div><p class="sample-note">Opponent splits describe past results; they do not account for changing personnel, injuries, or defensive schemes.</p></section>`;
    }
  }

  window.PlayerStatsModal = PlayerStatsModal;
}());

const PlayerStatsModal = window.PlayerStatsModal;
const byId = id => document.getElementById(id);
const views = ['connect-view', 'league-picker', 'league-view'];
let bundle = null;
let activityLoaded = false;
let activityTransactions = [];
let rosterIndex = 0;
let swipeStartX = null;
let rosterWeek = null;
let rosterMatchups = [];
let rosterPlayers = {};
let rosterWeekRequest = 0;
let predictionSetup = null;
let predictionRequest = 0;
let predictionWeek = null;
let predictionData = null;
let predictionMode = 'player';
let teamProjectionRows = [];
const rosterSlots = ['QB', 'RB', 'RB', 'WR', 'WR', 'TE', 'FLEX', 'FLEX', 'K', 'DEF', 'BN', 'BN', 'BN', 'BN', 'BN'];

const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[character]));

async function api(path, options = {}) {
  const response = await fetch(path, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Unable to load fantasy data');
  return data;
}

function show(view) {
  views.forEach(id => { byId(id).hidden = id !== view; });
  byId('page-error').textContent = '';
}

function setBusy(form, busy) {
  [...form.elements].forEach(element => { element.disabled = busy; });
}

function decimalScore(settings = {}, prefix = 'fpts') {
  const whole = Number(settings[prefix] || 0);
  const decimal = Number(settings[`${prefix}_decimal`] || 0) / 100;
  return (whole + decimal).toFixed(2);
}

function ownerName(roster) {
  if (!roster) return 'Unknown roster';
  const owner = bundle.users.find(user => String(user.user_id) === String(roster.owner_id));
  return owner?.metadata?.team_name || owner?.display_name || owner?.username || `Roster ${roster.roster_id}`;
}

function rosterById(rosterId) {
  return bundle.rosters.find(roster => Number(roster.roster_id) === Number(rosterId));
}

function myRoster() {
  const userId = String(bundle.sleeper_user.user_id);
  return bundle.rosters.find(roster => String(roster.owner_id) === userId ||
    (roster.co_owners || []).map(String).includes(userId));
}

function playerName(playerId) {
  return bundle.players[String(playerId)]?.name || String(playerId);
}

function formatGame(player) {
  const game = player?.nflverse?.game;
  if (!game) return 'No imported game for this week';
  const opponent = game.home === player.team ? `vs ${game.away}` : `@ ${game.home}`;
  const kickoff = [game.weekday, game.gameday, game.gametime].filter(Boolean).join(' · ');
  return `${opponent}${kickoff ? ` · ${kickoff}` : ''}`;
}

function statSummary(player, weekly = false) {
  const local = player?.nflverse || {};
  const stats = weekly ? local.week_stats : local.season_stats;
  if (!local.mapped) return 'No nflverse ID match';
  if (!stats || !Object.keys(stats).length) return weekly ? 'No stats recorded yet' : 'No imported stats';
  const preferred = [
    ['passing_yards', 'Pass YD'], ['passing_tds', 'Pass TD'], ['rushing_yards', 'Rush YD'],
    ['rushing_tds', 'Rush TD'], ['receptions', 'REC'], ['receiving_yards', 'Rec YD'],
    ['receiving_tds', 'Rec TD'], ['fantasy_points_ppr', 'PPR'], ['fg_made', 'FG'],
    ['def_sacks', 'SACK'], ['def_interceptions', 'INT'],
  ];
  return preferred.filter(([key]) => stats[key] !== undefined).slice(0, 4)
    .map(([key, label]) => `${label} ${Number(stats[key]).toLocaleString()}`).join(' · ') || 'Stats available';
}

function renderLeaguePicker(data) {
  byId('active-season').textContent = data.nfl_state.league_season;
  byId('sleeper-profile').textContent = `${data.sleeper_user.display_name || data.sleeper_user.username} · ${data.leagues.length} league${data.leagues.length === 1 ? '' : 's'}`;
  byId('league-empty').hidden = data.leagues.length > 0;
  byId('league-list').innerHTML = data.leagues.map(league => `
    <button class="league-card" data-league="${escapeHtml(league.league_id)}">
      <span class="league-card-index">${String(league.total_rosters || 0).padStart(2, '0')} TEAMS</span>
      <strong>${escapeHtml(league.name)}</strong>
      <span>${escapeHtml(league.status?.replaceAll('_', ' ') || 'League')} · ${escapeHtml(league.season)}</span>
      <i>Open league →</i>
    </button>`).join('');
  show('league-picker');
}

async function loadHome() {
  const session = await api('/api/auth/session');
  byId('local-user').textContent = session.user.username;
  const data = await api('/api/fantasy/bootstrap');
  if (!data.connected) return show('connect-view');
  renderLeaguePicker(data);
}

function renderStandings() {
  const ordered = [...bundle.rosters].sort((a, b) =>
    Number(b.settings?.wins || 0) - Number(a.settings?.wins || 0) ||
    Number(decimalScore(b.settings)) - Number(decimalScore(a.settings)));
  byId('standings').innerHTML = ordered.map((roster, index) => {
    const mine = roster === myRoster();
    return `<button class="standing-row${mine ? ' mine' : ''}" data-roster="${roster.roster_id}"><b>${index + 1}</b><span><strong>${escapeHtml(ownerName(roster))}</strong><small>${roster.settings?.wins || 0}-${roster.settings?.losses || 0}${roster.settings?.ties ? `-${roster.settings.ties}` : ''}</small></span><em>${decimalScore(roster.settings)} PF</em></button>`;
  }).join('');
}

function renderMatchups() {
  byId('week-label').textContent = `Week ${bundle.week}`;
  byId('previous-week').disabled = bundle.week <= 1;
  byId('next-week').disabled = bundle.week >= 18;
  const groups = new Map();
  bundle.matchups.forEach(entry => {
    const key = entry.matchup_id ?? `unmatched-${entry.roster_id}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(entry);
  });
  byId('matchups').innerHTML = [...groups.values()].map(entries => {
    const containsMine = entries.some(entry => rosterById(entry.roster_id) === myRoster());
    const teams = entries.slice(0, 2).map((entry, index) => {
      const roster = rosterById(entry.roster_id);
      const starters = (entry.starters || []).slice(0, 3).map(playerName).join(', ');
      return `<button class="matchup-team ${index === 0 ? 'matchup-left' : 'matchup-right'}" data-roster="${entry.roster_id}"><span><strong>${escapeHtml(roster ? ownerName(roster) : `Roster ${entry.roster_id}`)}</strong><small>${escapeHtml(starters || 'Lineup not set')}</small></span><b>${Number(entry.custom_points ?? entry.points ?? 0).toFixed(2)}</b></button>`;
    });
    if (teams.length === 1) teams.push('<div class="matchup-team matchup-right"><span><strong>Opponent TBD</strong><small>Matchup not set</small></span><b>—</b></div>');
    return `<article class="matchup-card${containsMine ? ' mine' : ''}">${teams[0]}<span class="versus">VS</span>${teams[1]}</article>`;
  }).join('') || '<p class="empty-state">Sleeper has not published matchups for this week.</p>';
}

function playerRow(playerId, weekly = false, starter = false) {
  const player = bundle.players[String(playerId)] || { name: playerId };
  return `<div class="fantasy-player"><span class="position-chip">${escapeHtml(player.position || '—')}</span><span class="player-copy"><strong>${escapeHtml(player.name)}</strong><small>${escapeHtml([player.team, player.injury_status].filter(Boolean).join(' · ') || 'No team')}</small><small>${escapeHtml(weekly ? formatGame(player) : statSummary(player))}</small>${weekly ? `<small>${escapeHtml(statSummary(player, true))}</small>` : ''}</span>${starter ? '<em>START</em>' : ''}</div>`;
}

function renderWeeklySlate() {
  const roster = myRoster();
  if (!roster) {
    byId('weekly-slate').innerHTML = '<p class="empty-state">No roster is assigned to this Sleeper user.</p>';
    return;
  }
  const starters = new Set((roster.starters || []).map(String));
  const players = [...(roster.players || [])].sort((a, b) => Number(starters.has(String(b))) - Number(starters.has(String(a))));
  byId('weekly-slate').innerHTML = players.map(id => playerRow(id, true, starters.has(String(id)))).join('');
}

function rosterMatchup(roster) {
  return rosterMatchups.find(matchup => Number(matchup.roster_id) === Number(roster.roster_id));
}

function rosterPlayerPoints(roster, playerId) {
  if (!playerId) return null;
  const matchup = rosterMatchup(roster);
  const directPoints = matchup?.players_points?.[String(playerId)];
  if (directPoints !== null && directPoints !== undefined && Number.isFinite(Number(directPoints))) {
    return Number(directPoints);
  }
  const starterIndex = (matchup?.starters || []).map(String).indexOf(String(playerId));
  const starterPoints = starterIndex >= 0 ? matchup?.starters_points?.[starterIndex] : null;
  return starterPoints !== null && starterPoints !== undefined && Number.isFinite(Number(starterPoints))
    ? Number(starterPoints) : null;
}

function rosterGameStarted(player) {
  const local = player?.nflverse || {};
  const game = local.game;
  if (!game) return false;
  if (Object.keys(local.week_stats || {}).length) return true;
  if (game.home_score !== null && game.home_score !== undefined && game.home_score !== '' &&
      game.away_score !== null && game.away_score !== undefined && game.away_score !== '') return true;
  const kickoff = Date.parse(game.kickoff_at || '');
  return Number.isFinite(kickoff) && Date.now() >= kickoff;
}

function rosterPointDisplay(player, points) {
  const scheduled = Boolean(player?.nflverse?.game);
  if (scheduled && !rosterGameStarted(player)) {
    return '<span class="roster-pending">Yet to play</span>';
  }
  if (points === null) return '';
  return `<strong>${points.toFixed(2)}</strong><small>WK ${rosterWeek} PTS</small>`;
}

function rosterSlot(slot, playerId, roster) {
  const player = playerId ? rosterPlayers[String(playerId)] || bundle.players[String(playerId)] : null;
  const points = rosterPlayerPoints(roster, playerId);
  const tag = playerId ? 'button' : 'div';
  const attribute = playerId ? ` data-player="${escapeHtml(playerId)}"` : '';
  return `<${tag} class="roster-slot"${attribute}><b>${slot}</b><span><strong>${escapeHtml(player?.name || 'Open slot')}</strong><small>${player ? escapeHtml([player.team, player.position, statSummary(player)].filter(Boolean).join(' · ')) : '—'}</small></span><em class="roster-player-points">${rosterPointDisplay(player, points)}</em></${tag}>`;
}

function configureRosterWeekSelector() {
  byId('roster-week-select').innerHTML = Array.from({length: 18}, (_, index) =>
    `<option value="${index + 1}">Week ${index + 1}</option>`).join('');
  byId('roster-week-select').value = String(rosterWeek);
}

function renderRosterPage() {
  if (!bundle.rosters.length) {
    byId('roster-stage').innerHTML = '<p class="empty-state">No rosters are available.</p>';
    return;
  }
  rosterIndex = (rosterIndex + bundle.rosters.length) % bundle.rosters.length;
  const roster = bundle.rosters[rosterIndex];
  const matchup = rosterMatchup(roster);
  const starters = (matchup?.starters || roster.starters || []).map(String);
  const starterSet = new Set(starters);
  const bench = (matchup?.players || roster.players || []).map(String).filter(id => !starterSet.has(id));
  let starterIndex = 0, benchIndex = 0;
  const slots = rosterSlots.map(slot => rosterSlot(slot, slot === 'BN' ? bench[benchIndex++] : starters[starterIndex++], roster));
  byId('roster-page').textContent = `${rosterIndex + 1} / ${bundle.rosters.length}`;
  byId('roster-stage').innerHTML = `<article class="single-roster${roster === myRoster() ? ' mine' : ''}"><header><span><small>ROSTER ${roster.roster_id}</small><h2>${escapeHtml(ownerName(roster))}</h2></span><b>${roster.settings?.wins || 0}-${roster.settings?.losses || 0}</b></header><div class="roster-slots">${slots.join('')}</div></article>`;
}

async function loadRosterWeek(week) {
  const request = ++rosterWeekRequest;
  byId('roster-week-select').disabled = true;
  byId('roster-status').textContent = `Loading Week ${week} points…`;
  try {
    const data = await api(`/api/fantasy/matchups?league_id=${encodeURIComponent(bundle.league.league_id)}&week=${week}`);
    if (request !== rosterWeekRequest) return;
    rosterWeek = Number(data.week);
    rosterMatchups = data.matchups || [];
    rosterPlayers = data.players || {};
    byId('roster-week-select').value = String(rosterWeek);
    byId('roster-status').textContent = '';
    renderRosterPage();
  } catch (error) {
    if (request !== rosterWeekRequest) return;
    byId('roster-week-select').value = String(rosterWeek);
    byId('roster-status').textContent = error.message;
  } finally {
    if (request === rosterWeekRequest) byId('roster-week-select').disabled = false;
  }
}

function changeRoster(delta) {
  rosterIndex += delta;
  renderRosterPage();
}

function showRoster(rosterId) {
  const index = bundle.rosters.findIndex(roster => Number(roster.roster_id) === Number(rosterId));
  if (index >= 0) rosterIndex = index;
  activateTab('rosters');
  renderRosterPage();
}

function renderLeague() {
  byId('league-kicker').textContent = `${bundle.league.season} · ${bundle.league.status?.replaceAll('_', ' ')}`;
  byId('league-name').textContent = bundle.league.name;
  byId('league-meta').textContent = `${bundle.league.total_rosters} teams · ${bundle.league.roster_positions?.join(' · ') || 'Roster settings unavailable'}`;
  const mine = myRoster();
  rosterIndex = Math.max(0, bundle.rosters.indexOf(mine));
  configureRosterWeekSelector();
  renderStandings(); renderMatchups(); renderWeeklySlate(); renderRosterPage();
  activateTab('overview');
  show('league-view');
}

async function openLeague(leagueId) {
  show('league-view');
  byId('fantasy-status').textContent = 'Loading league…';
  try {
    bundle = await api(`/api/fantasy/league?league_id=${encodeURIComponent(leagueId)}`);
    activityLoaded = false;
    rosterWeek = Number(bundle.week);
    rosterMatchups = bundle.matchups || [];
    rosterPlayers = bundle.players || {};
    rosterWeekRequest += 1;
    byId('roster-status').textContent = '';
    predictionSetup = bundle.prediction_setup || null;
    predictionWeek = Number(predictionSetup?.week || bundle.week);
    predictionData = null;
    predictionMode = 'player';
    teamProjectionRows = [];
    predictionRequest += 1;
    byId('prediction-show-actual').checked = false;
    byId('prediction-show-actual').disabled = true;
    for (const id of ['prediction-algorithm', 'prediction-week-select', 'prediction-player-a', 'prediction-player-b']) byId(id).disabled = true;
    if (predictionSetup) configurePredictionControls(predictionSetup);
    setPredictionMode('player', false);
    byId('fantasy-status').textContent = '';
    renderLeague();
  } catch (error) {
    byId('fantasy-status').textContent = error.message;
  }
}

async function changeWeek(delta) {
  const week = bundle.week + delta;
  byId('fantasy-status').textContent = `Loading week ${week}…`;
  try {
    const data = await api(`/api/fantasy/matchups?league_id=${encodeURIComponent(bundle.league.league_id)}&week=${week}`);
    bundle.week = data.week; bundle.matchups = data.matchups; bundle.players = data.players; bundle.nflverse = data.nflverse;
    byId('fantasy-status').textContent = '';
    renderMatchups(); renderWeeklySlate();
  } catch (error) { byId('fantasy-status').textContent = error.message; }
}

async function loadActivity() {
  if (activityLoaded) return;
  byId('activity-list').innerHTML = '<p class="empty-state">Loading player activity…</p>';
  try {
    const data = await api(`/api/fantasy/activity?league_id=${encodeURIComponent(bundle.league.league_id)}`);
    Object.entries(data.players || {}).forEach(([id, player]) => {
      if (!bundle.players[id]) bundle.players[id] = player;
    });
    activityTransactions = data.transactions;
    const managers = [...bundle.rosters].sort((a, b) => ownerName(a).localeCompare(ownerName(b)));
    byId('activity-manager').innerHTML = '<option value="">Choose a manager</option>' + managers.map(roster => `<option value="${roster.roster_id}">${escapeHtml(ownerName(roster))}</option>`).join('');
    renderActivity();
    activityLoaded = true;
  } catch (error) { byId('activity-list').innerHTML = `<p class="page-error">${escapeHtml(error.message)}</p>`; }
}

function predictionOptions(candidates) {
  const groups = [
    ['starter', 'My starters'],
    ['bench', 'My bench'],
    ['opponent', `Week ${predictionWeek} opponent`],
  ];
  return groups.map(([source, label]) => {
    const options = candidates.filter(player => player.source === source).map(player => {
      const slot = predictionSlotLabel(player);
      const meta = [player.position, player.team, player.injury_status].filter(Boolean).join(' · ');
      return `<option value="${escapeHtml(player.player_id)}">${slot ? `${escapeHtml(slot)} · ` : ''}${escapeHtml(player.name)}${meta ? ` — ${escapeHtml(meta)}` : ''}</option>`;
    }).join('');
    return options ? `<optgroup label="${label}">${options}</optgroup>` : '';
  }).join('');
}

function predictionSlotLabel(player) {
  if (!player?.lineup_slot) return '';
  return Number(player.lineup_slot_count) > 1 ?
    `${player.lineup_slot} ${player.lineup_slot_index}` : player.lineup_slot;
}

function predictionSlotKey(player) {
  return player?.lineup_slot ? `${player.lineup_slot}:${player.lineup_slot_index || 1}` : '';
}

function predictionCandidate(playerId, candidates = predictionSetup?.candidates || []) {
  return candidates.find(player => String(player.player_id) === String(playerId));
}

function samePredictionRole(previous, candidate) {
  const mine = source => source === 'starter' || source === 'bench';
  return mine(previous?.source) ? mine(candidate?.source) : previous?.source === candidate?.source;
}

function preservedPredictionPlayer(previous, candidates, preserveAcrossRoles = false) {
  if (!previous) return null;
  const exact = predictionCandidate(previous.player_id, candidates);
  if (exact && (preserveAcrossRoles || samePredictionRole(previous, exact))) return exact;
  const roleCandidates = candidates.filter(candidate => samePredictionRole(previous, candidate));
  const slotKey = predictionSlotKey(previous);
  return roleCandidates.find(candidate => slotKey && predictionSlotKey(candidate) === slotKey) ||
    roleCandidates.find(candidate => previous.lineup_slot && candidate.lineup_slot === previous.lineup_slot) ||
    roleCandidates.find(candidate => candidate.position === previous.position) || null;
}

function mirroredOpponent(player, candidates, previous = null) {
  const opponents = candidates.filter(candidate => candidate.source === 'opponent' &&
    String(candidate.player_id) !== String(player?.player_id));
  const slotKey = predictionSlotKey(player);
  const exact = previous && predictionCandidate(previous.player_id, opponents);
  if (exact && (!slotKey || predictionSlotKey(exact) === slotKey)) return exact;
  return opponents.find(candidate => slotKey && predictionSlotKey(candidate) === slotKey) ||
    opponents.find(candidate => player?.lineup_slot && candidate.lineup_slot === player.lineup_slot) ||
    opponents.find(candidate => candidate.position === player?.position) || opponents[0] || null;
}

function setPredictionChoice(side, player) {
  const select = byId(`prediction-player-${side}`);
  if (!player) {
    select.value = '';
    return;
  }
  if (![...select.options].some(option => String(option.value) === String(player.player_id))) {
    const group = document.createElement('optgroup');
    group.label = 'Saved selection';
    group.dataset.searchChoice = '';
    const option = document.createElement('option');
    option.value = player.player_id;
    option.textContent = `${player.name} — ${[player.position, player.team].filter(Boolean).join(' · ')}`;
    group.append(option);
    select.append(group);
  }
  select.value = String(player.player_id);
}

function configurePredictionControls(setup, previousSelections = null) {
  const algorithms = setup.algorithms || [];
  const candidates = setup.candidates || [];
  const selectedAlgorithm = byId('prediction-algorithm').value;
  predictionWeek = Number(setup.week || predictionWeek || bundle.week);
  byId('prediction-week').textContent = `WEEK ${predictionWeek}`;
  byId('prediction-algorithm').innerHTML = algorithms.length ? algorithms.map(algorithm =>
    `<option value="${escapeHtml(algorithm.id)}">${escapeHtml(algorithm.name)}</option>`).join('') :
    '<option value="">No algorithms available</option>';
  if (algorithms.some(algorithm => algorithm.id === selectedAlgorithm)) {
    byId('prediction-algorithm').value = selectedAlgorithm;
  }
  byId('prediction-week-select').innerHTML = Array.from({length: 18}, (_, index) =>
    `<option value="${index + 1}">Week ${index + 1}</option>`).join('');
  byId('prediction-week-select').value = String(predictionWeek);
  const options = predictionOptions(candidates);
  for (const id of ['prediction-player-a', 'prediction-player-b']) {
    byId(id).innerHTML = `<option value="">Choose a player</option>${options}`;
  }
  const starters = candidates.filter(player => player.source === 'starter');
  const quickPlayers = candidates.filter(player => player.source !== 'available');
  const first = preservedPredictionPlayer(previousSelections?.a, candidates, true) ||
    starters[0] || quickPlayers[0];
  let second = previousSelections?.b?.source === 'opponent' ?
    mirroredOpponent(first, candidates, previousSelections.b) :
    preservedPredictionPlayer(previousSelections?.b, candidates, true);
  second = second || mirroredOpponent(first, candidates) ||
    quickPlayers.find(player => player.player_id !== first?.player_id);
  setPredictionChoice('a', first);
  setPredictionChoice('b', second);
  byId('prediction-algorithm').disabled = !algorithms.length;
  byId('prediction-week-select').disabled = false;
  byId('prediction-player-a').disabled = !candidates.length;
  byId('prediction-player-b').disabled = !candidates.length;
  byId('prediction-show-actual').disabled = true;
  const hasAvailable = candidates.some(player => player.source === 'available');
  for (const side of ['a', 'b']) {
    byId(`prediction-search-${side}`).value = '';
    byId(`prediction-search-${side}`).disabled = !hasAvailable;
    byId(`prediction-search-results-${side}`).hidden = true;
  }
  configureTeamProjection(setup, teamProjectionRows);
}

function teamSlotDescriptors(lineup) {
  const counts = {};
  const totals = (lineup || rosterSlots).reduce((result, slot) => {
    result[slot] = (result[slot] || 0) + 1;
    return result;
  }, {});
  return (lineup || rosterSlots).map((slot, order) => {
    counts[slot] = (counts[slot] || 0) + 1;
    return {slot, index: counts[slot], count: totals[slot], order,
      key: `${slot}:${counts[slot]}`, active: slot !== 'BN'};
  });
}

function playerFitsTeamSlot(player, slot) {
  if (!player) return false;
  if (slot === 'BN') return true;
  if (slot === 'FLEX') return ['RB', 'WR', 'TE'].includes(player.position);
  if (slot === 'SUPER_FLEX') return ['QB', 'RB', 'WR', 'TE'].includes(player.position);
  if (slot === 'REC_FLEX') return ['WR', 'TE'].includes(player.position);
  return player.position === slot;
}

function configureTeamProjection(setup, previousRows = []) {
  const candidates = setup.candidates || [];
  const previous = new Map(previousRows.map(row => [row.key, row]));
  const used = new Set();
  teamProjectionRows = teamSlotDescriptors(setup.lineup).map(descriptor => {
    const expectedSource = descriptor.active ? 'starter' : 'bench';
    const base = candidates.find(player => player.source === expectedSource &&
      predictionSlotKey(player) === descriptor.key);
    const old = previous.get(descriptor.key);
    const saved = old?.custom ? predictionCandidate(old.player_id, candidates) : null;
    const player = saved && playerFitsTeamSlot(saved, descriptor.slot) && !used.has(saved.player_id) ?
      saved : base;
    if (player) used.add(String(player.player_id));
    return {...descriptor, player_id: player?.player_id || '', custom: Boolean(saved), result: null};
  });
  renderTeamProjection();
}

function teamPlayerOptions(row) {
  const candidates = predictionSetup?.candidates || [];
  const groups = [['starter', 'My starters'], ['bench', 'My bench']];
  let html = '<option value="">Open slot</option>';
  for (const [source, label] of groups) {
    const options = candidates.filter(player => player.source === source &&
      playerFitsTeamSlot(player, row.slot)).map(player =>
      `<option value="${escapeHtml(player.player_id)}"${String(player.player_id) === String(row.player_id) ? ' selected' : ''}>${escapeHtml(player.name)} — ${escapeHtml([player.position, player.team].filter(Boolean).join(' · '))}</option>`).join('');
    if (options) html += `<optgroup label="${label}">${options}</optgroup>`;
  }
  const selected = predictionCandidate(row.player_id);
  if (selected && !['starter', 'bench'].includes(selected.source)) {
    html += `<optgroup label="Selected player"><option value="${escapeHtml(selected.player_id)}" selected>${escapeHtml(selected.name)} — ${escapeHtml([selected.position, selected.team].filter(Boolean).join(' · '))}</option></optgroup>`;
  }
  return html;
}

function teamResultDetails(result, showActual = false) {
  if (!result) return '<p class="prediction-unavailable">Waiting for projection.</p>';
  if (!result.eligible) return `<p class="prediction-unavailable">${escapeHtml(result.reason)}</p>`;
  const format = value => Number(value).toLocaleString('en-US', {maximumFractionDigits: 3});
  const points = value => `${Number(value) > 0 ? '+' : ''}${Number(value).toFixed(2)}`;
  const components = result.components.map(component => {
    const label = component.label === 'Position-specific expected points' ? 'Projected points' : component.label;
    const detailed = Object.hasOwn(component, 'projected_amount');
    const calculation = component.key === 'calibration' ? '' : detailed ? (hasPredictionScore(component.projected_amount) ?
      `${format(component.projected_amount)} × ${format(component.scoring_weight)}` :
      component.scoring_terms?.length ? 'Combined rates' : '') :
      `${format(component.average)} × ${format(component.multiplier)}`;
    const actual = hasPredictionScore(component.actual_contribution);
    const actualCalculation = hasPredictionScore(component.actual_amount) ?
      `${format(component.actual_amount)} × ${format(component.scoring_weight)}` :
      (component.actual_terms || []).map(term =>
        `${term.key.replaceAll('_', ' ')}: ${format(term.amount)} × ${format(term.weight)}`).join('; ');
    return `<div class="detail-stat-row" role="row"><strong role="cell">${escapeHtml(label)}</strong><div role="cell"><small>${escapeHtml(calculation)}</small><b>${points(component.contribution)}</b></div>${showActual ? `<div role="cell"><small>${escapeHtml(actualCalculation)}</small><b>${actual ? points(component.actual_contribution) : '—'}</b></div>` : ''}</div>`;
  }).join('');
  return `<div class="detail-stats${showActual ? ' with-actual' : ''}" role="table" aria-label="Scoring breakdown"><div class="detail-stat-row detail-stat-heading" role="row"><span role="columnheader">Category</span><span role="columnheader">Projected</span>${showActual ? '<span role="columnheader">Actual</span>' : ''}</div>${components}<div class="detail-stat-row detail-stat-total" role="row"><strong role="cell">Total points</strong><b role="cell">${Number(result.value).toFixed(2)}</b>${showActual ? `<b role="cell">${hasPredictionScore(result.actual_points) ? Number(result.actual_points).toFixed(2) : '—'}</b>` : ''}</div></div>`;

}

function hasPredictionScore(value) {
  return value !== null && value !== undefined && Number.isFinite(Number(value));
}

function scoreDifference(projected, actual) {
  if (!hasPredictionScore(projected) || !hasPredictionScore(actual)) return null;
  return Number(actual) - Number(projected);
}

function formatScoreDifference(difference) {
  return difference === null ? 'Not in matchup data' : `Δ ${difference >= 0 ? '+' : ''}${difference.toFixed(2)}`;
}

function configureActualToggle(data, visibleResults = data?.results || []) {
  const actualToggle = byId('prediction-show-actual');
  actualToggle.disabled = !visibleResults.some(result => hasPredictionScore(result?.actual_points));
  if (actualToggle.disabled) actualToggle.checked = false;
  actualToggle.closest('label').classList.toggle('available', !actualToggle.disabled);
}

function missingActualPointsLabel() {
  if (predictionData?.actuals_warning) return 'Sleeper points temporarily unavailable';
  return predictionData?.completed_week ? 'No Sleeper points recorded' : 'Player yet to play';
}

function teamPlayerScore(result) {
  const projected = hasPredictionScore(result?.value) ? Number(result.value).toFixed(2) : '—';
  return `<p class="team-comparison-score"><strong>${projected}</strong></p>`;
}

function teamActualScore(result, label) {
  const available = hasPredictionScore(result?.actual_points);
  return `<p><span>${label}</span><strong>${available ? Number(result.actual_points).toFixed(2) : '—'}</strong>${available ? '' : `<small>${missingActualPointsLabel()}</small>`}</p>`;
}



function renderTeamProjection() {
  const container = byId('team-projection-lineup');
  const expanded = new Set([...container.querySelectorAll('[data-team-detail]:not([hidden])')].map(element => element.dataset.teamDetail));
  const showActual = byId('prediction-show-actual').checked && !byId('prediction-show-actual').disabled;
  container.classList.toggle('show-actual', showActual);
  container.innerHTML = `<header class="sleeper-lineup-columns"><span>Position</span><span>Player</span><span>Sleeper projection</span><span>Details${showActual ? ' / Actual' : ''}</span></header>` + teamProjectionRows.map(row => {
    const current = predictionCandidate(row.player_id);
    return `<article class="team-projection-row" data-team-slot="${escapeHtml(row.key)}">
      <div class="sleeper-lineup-row"><b>${escapeHtml(row.count > 1 ? `${row.slot} ${row.index}` : row.slot)}</b>
      <div class="team-current-player"><label>Player<select data-team-player>${teamPlayerOptions(row)}</select></label>
      <span>${escapeHtml([current?.position, current?.team].filter(Boolean).join(' · '))}</span>
      <button type="button" data-team-search-toggle="current" aria-expanded="false">Replace</button>
      <div class="team-player-search" data-team-search="current" hidden><input type="search" aria-label="Search ${escapeHtml(row.slot)} players" autocomplete="off"><div class="prediction-search-results" data-team-search-results hidden></div></div></div>
      ${teamPlayerScore(row.result)}<div><button type="button" data-team-expand aria-expanded="${expanded.has(row.key)}">Details</button>${showActual ? teamActualScore(row.result, 'Actual') : ''}</div>
      <div class="sleeper-lineup-detail" data-team-detail="${escapeHtml(row.key)}" ${expanded.has(row.key) ? '' : 'hidden'}>${teamResultDetails(row.result, showActual)}</div>
      </div></article>`;
  }).join('');
  const active = teamProjectionRows.filter(row => row.active && row.player_id);
  const projected = active.filter(row => hasPredictionScore(row.result?.value));
  const total = projected.reduce((sum, row) => sum + Number(row.result.value), 0);
  byId('team-projection-summary').innerHTML = `<div class="team-summary-score"><span>Starting lineup</span><strong>${projected.length ? total.toFixed(2) : '—'}</strong><small>${projected.length}/${active.length} players have a Sleeper projection. Bench points excluded.</small></div>`;
}

function setPredictionMode(mode, load = true) {
  predictionMode = mode === 'team' ? 'team' : 'player';
  document.querySelectorAll('[data-prediction-mode]').forEach(button =>
    button.classList.toggle('active', button.dataset.predictionMode === predictionMode));
  byId('player-prediction-panel').hidden = predictionMode !== 'player';
  byId('team-prediction-panel').hidden = predictionMode !== 'team';
  byId('prediction-algorithm-control').hidden = false;
  byId('prediction-title').textContent = predictionMode === 'team' ? 'Team projection' : 'Projection comparison';
  byId('prediction-hint').textContent = predictionMode === 'team' ?
    'Build a what-if lineup using Sleeper weekly projections.' :
    'Compare players using Sleeper weekly projections and league scoring.';
  if (predictionMode === 'team') renderTeamProjection();
  if (load && predictionSetup) loadActivePredictions();
}

function loadActivePredictions() { return predictionMode === 'team' ? loadTeamPredictions() : loadPredictions(); }

async function loadTeamPredictions() {
  if (!predictionSetup) return;
  const request = ++predictionRequest;
  const selectedRows = teamProjectionRows.filter(row => row.player_id);
  if (!selectedRows.length) {
    byId('prediction-status').textContent = 'Choose at least one player for the team projection.';
    return renderTeamProjection();
  }
  if (new Set(selectedRows.map(row => String(row.player_id))).size !== selectedRows.length) {
    byId('prediction-status').textContent = 'Each player can occupy only one lineup slot.';
    return;
  }
  byId('prediction-show-actual').disabled = true;
  byId('prediction-status').textContent = `Projecting the Week ${predictionWeek} lineup…`;
  try {
    const data = await api('/api/fantasy/predictions', {
      method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({league_id: bundle.league.league_id, week: predictionWeek,
        algorithm_id: byId('prediction-algorithm').value,
        player_ids: selectedRows.map(row => row.player_id)}),
    });
    if (request !== predictionRequest) return;
    const results = new Map(data.results.map(result => [String(result.player_id), result]));
    selectedRows.forEach(row => {
      const result = results.get(String(row.player_id));
      row.result = result ? {...result, algorithm: data.algorithm} : null;
    });
    predictionData = data;
    configureActualToggle(data, teamProjectionRows.flatMap(row =>
      [row.result, row.recommendation?.result].filter(Boolean)));
    byId('prediction-status').textContent = `${selectedRows.length} players projected with ${data.algorithm.name}. ${data.model?.warning || ''}`;
    renderTeamProjection();
  } catch (error) {
    if (request !== predictionRequest) return;
    byId('prediction-status').textContent = error.message;
  }
}


function teamRowElement(key) {
  return [...byId('team-projection-lineup').querySelectorAll('[data-team-slot]')]
    .find(element => element.dataset.teamSlot === key);
}

function replaceTeamPlayer(key, playerId) {
  const row = teamProjectionRows.find(item => item.key === key);
  if (!row) return;
  const previousId = row.player_id;
  const player = predictionCandidate(playerId);
  if (playerId && (!player || !playerFitsTeamSlot(player, row.slot))) return;
  const occupied = teamProjectionRows.find(item => item !== row &&
    String(item.player_id) === String(playerId));
  if (occupied) {
    const previous = predictionCandidate(previousId);
    occupied.player_id = previous && playerFitsTeamSlot(previous, occupied.slot) ? previousId : '';
    occupied.custom = true;
    occupied.result = null;
  }
  row.player_id = playerId;
  row.custom = true;
  row.result = null;
  renderTeamProjection();
  loadTeamPredictions();
}


function renderTeamPlayerSearch(key, query, side = 'current') {
  const row = teamProjectionRows.find(item => item.key === key);
  const element = teamRowElement(key);
  const results = element?.querySelector(`[data-team-search="${side}"] [data-team-search-results]`);
  if (!row || !results) return;
  const normalized = query.trim().toLowerCase();
  const matches = (predictionSetup?.candidates || []).filter(player =>
    playerFitsTeamSlot(player, row.slot) &&
    (!normalized || [player.name, player.team, player.position].filter(Boolean).some(value =>
      String(value).toLowerCase().includes(normalized))));
  results.innerHTML = matches.map(player => `<button type="button" data-team-search-player="${escapeHtml(player.player_id)}"><strong>${escapeHtml(player.name)}</strong><small>${escapeHtml([player.position, player.team, recommendationSource(player), player.injury_status].filter(Boolean).join(' · '))}</small></button>`).join('') || '<p>No eligible players found.</p>';
  results.hidden = false;
}

function renderPredictionSearch(side, query) {
  const container = byId(`prediction-search-results-${side}`);
  const normalized = query.trim().toLowerCase();
  if (normalized.length < 2 || !predictionSetup) {
    container.hidden = true;
    container.innerHTML = '';
    return;
  }
  const matches = predictionSetup.candidates.filter(player => player.source === 'available' &&
    [player.name, player.team, player.position].filter(Boolean).some(value =>
      String(value).toLowerCase().includes(normalized))).slice(0, 8);
  container.innerHTML = matches.map(player => `<button type="button" data-prediction-search-player="${escapeHtml(player.player_id)}" data-prediction-side="${side}"><strong>${escapeHtml(player.name)}</strong><small>${escapeHtml([player.position, player.team, player.injury_status].filter(Boolean).join(' · '))}</small></button>`).join('') || '<p>No available players found.</p>';
  container.hidden = false;
}

function selectPredictionSearchPlayer(side, playerId) {
  const player = predictionSetup.candidates.find(candidate =>
    candidate.source === 'available' && String(candidate.player_id) === String(playerId));
  if (!player) return;
  const select = byId(`prediction-player-${side}`);
  let group = select.querySelector('[data-search-choice]');
  if (!group) {
    group = document.createElement('optgroup');
    group.label = 'Search selection';
    group.dataset.searchChoice = '';
    select.append(group);
  }
  group.replaceChildren();
  const option = document.createElement('option');
  option.value = player.player_id;
  option.textContent = `${player.name} — ${[player.position, player.team].filter(Boolean).join(' · ')}`;
  group.append(option);
  select.disabled = false;
  select.value = player.player_id;
  byId(`prediction-search-${side}`).value = '';
  byId(`prediction-search-results-${side}`).hidden = true;
  if (side === 'a') mirrorPredictionOpponent();
  loadPredictions();
}

function mirrorPredictionOpponent() {
  const first = predictionCandidate(byId('prediction-player-a').value);
  const current = predictionCandidate(byId('prediction-player-b').value);
  if (!first || current?.source !== 'opponent') return;
  setPredictionChoice('b', mirroredOpponent(first, predictionSetup.candidates, current));
}

function predictionCard(result, winner, showActual) {
  const components = result.components.map(component => `
    <li><span><strong>${escapeHtml(component.label)}</strong><small>${Number(component.average).toFixed(2)} × ${Number(component.multiplier).toFixed(2)}</small></span><b>${component.contribution >= 0 ? '+' : ''}${Number(component.contribution).toFixed(2)}</b></li>`).join('');
  const context = result.source === 'sleeper' ?
    [result.team, result.opponent ? `vs ${result.opponent}` : null, 'Sleeper projection'] :
    [result.team, result.opponent ? `vs ${result.opponent}` : null,
      result.sample_size ? `${result.sample_size} prior games` : 'No sample'];
  const hasActual = result.actual_points !== null && result.actual_points !== undefined;
  const hasProjection = result.value !== null && result.value !== undefined;
  const difference = hasActual && hasProjection ? Number(result.actual_points) - Number(result.value) : null;
  const actual = showActual ? `<div class="prediction-actual"><span>Actual Sleeper points</span><strong>${hasActual ? Number(result.actual_points).toFixed(2) : '—'}</strong><small>${hasActual ? formatScoreDifference(difference) : missingActualPointsLabel()}</small></div>` : '';
  return `<article class="prediction-card${winner ? ' winner' : ''}">
    <header><span class="position-chip">${escapeHtml(result.position || '—')}</span><div><h3>${escapeHtml(result.name)}</h3><p>${escapeHtml(context.filter(Boolean).join(' · '))}</p></div>${winner ? '<em>EDGE</em>' : ''}</header>
    <div class="prediction-score${showActual ? ' with-actual' : ''}"><div><span>Projected score</span><strong>${result.value === null ? '—' : Number(result.value).toFixed(2)}</strong></div>${actual}</div>
    ${result.eligible ? (result.breakdown ? teamResultDetails(result, showActual) : `<ul>${components}</ul>`) : `<p class="prediction-unavailable">${escapeHtml(result.reason)}</p>`}
  </article>`;
}

function renderPredictions(data) {
  predictionData = data;
  configureActualToggle(data);
  const actualToggle = byId('prediction-show-actual');
  const showActual = actualToggle.checked && !actualToggle.disabled;
  const valid = data.results.filter(result => result.value !== null);
  const high = valid.length > 1 ? Math.max(...valid.map(result => result.value)) : null;
  byId('prediction-results').innerHTML = data.results.map(result =>
    predictionCard(result, high !== null && result.value === high, showActual)).join('');
}

async function loadPredictions() {
  if (!predictionSetup) return;
  const first = byId('prediction-player-a').value;
  const second = byId('prediction-player-b').value;
  if (!first || !second || first === second) {
    byId('prediction-show-actual').disabled = true;
    byId('prediction-status').textContent = first === second && first ? 'Choose two different players.' : 'Choose two players.';
    byId('prediction-results').innerHTML = '<p class="empty-state">Choose two different players to compare.</p>';
    return;
  }
  const request = ++predictionRequest;
  byId('prediction-show-actual').disabled = true;
  byId('prediction-status').textContent = `Calculating Week ${predictionWeek} projections…`;
  try {
    const data = await api('/api/fantasy/predictions', {
      method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({league_id: bundle.league.league_id, week: predictionWeek,
        algorithm_id: byId('prediction-algorithm').value, player_ids: [first, second]}),
    });
    if (request !== predictionRequest) return;
    const actualNote = data.completed_week && !data.actuals_available ?
      ' Sleeper actual points are unavailable for the selected players.' : '';
    byId('prediction-status').textContent = `${data.algorithm.description}${actualNote} ${data.model?.warning || ''}`;
    renderPredictions(data);
  } catch (error) {
    if (request !== predictionRequest) return;
    byId('prediction-status').textContent = error.message;
    byId('prediction-results').innerHTML = '';
  }
}

async function loadPredictionSetup() {
  byId('prediction-week').textContent = `WEEK ${predictionWeek || bundle.week}`;
  if (predictionSetup) return loadActivePredictions();
  byId('prediction-show-actual').disabled = true;
  for (const id of ['prediction-algorithm', 'prediction-week-select', 'prediction-player-a', 'prediction-player-b']) byId(id).disabled = true;
  byId('prediction-status').textContent = 'Loading Sleeper projections and eligible players…';
  try {
    predictionSetup = await api(`/api/fantasy/prediction-setup?league_id=${encodeURIComponent(bundle.league.league_id)}&week=${predictionWeek || bundle.week}`);
    configurePredictionControls(predictionSetup);
    loadActivePredictions();
  } catch (error) {
    byId('prediction-status').textContent = error.message;
    byId('prediction-algorithm').innerHTML = '<option value="">Unable to load Sleeper projections</option>';
    for (const id of ['prediction-player-a', 'prediction-player-b']) {
      byId(id).innerHTML = '<option value="">Unable to load players</option>';
    }
  }
}

async function loadPredictionWeek(week) {
  const request = ++predictionRequest;
  const previousSelections = {
    a: predictionCandidate(byId('prediction-player-a').value),
    b: predictionCandidate(byId('prediction-player-b').value),
  };
  byId('prediction-show-actual').disabled = true;
  byId('prediction-status').textContent = `Loading Week ${week} opponent…`;
  for (const id of ['prediction-player-a', 'prediction-player-b']) byId(id).disabled = true;
  try {
    const setup = await api(`/api/fantasy/prediction-setup?league_id=${encodeURIComponent(bundle.league.league_id)}&week=${week}`);
    if (request !== predictionRequest) return;
    predictionSetup = setup;
    configurePredictionControls(setup, previousSelections);
    loadActivePredictions();
  } catch (error) {
    if (request !== predictionRequest) return;
    byId('prediction-status').textContent = error.message;
    for (const id of ['prediction-player-a', 'prediction-player-b']) byId(id).disabled = false;
  }
}

function renderActivity(managerId = '') {
  if (byId('activity-manager').disabled) managerId = '';
  if (!byId('activity-manager').disabled && !managerId) {
    byId('activity-list').innerHTML = '<p class="empty-state">Choose a manager to see their activity.</p>';
    return;
  }
  const involved = transaction => (transaction.roster_ids || []).map(String).includes(String(managerId)) ||
    [...Object.values(transaction.adds || {}), ...Object.values(transaction.drops || {})].map(String).includes(String(managerId));
  const transactions = managerId ? activityTransactions.filter(involved) : activityTransactions;
  byId('activity-list').innerHTML = transactions.map(transaction => {
    const changes = [];
    Object.entries(transaction.adds || {}).forEach(([id, rosterId]) => {
      if (!managerId || String(rosterId) === String(managerId)) changes.push(`<li><b>Added</b> ${escapeHtml(playerName(id))} <span>→ ${escapeHtml(ownerName(rosterById(rosterId)))}</span></li>`);
    });
    Object.entries(transaction.drops || {}).forEach(([id, rosterId]) => {
      if (!managerId || String(rosterId) === String(managerId)) changes.push(`<li><b>Dropped</b> ${escapeHtml(playerName(id))} <span>← ${escapeHtml(ownerName(rosterById(rosterId)))}</span></li>`);
    });
    const date = transaction.created ? new Date(transaction.created).toLocaleString() : '';
    return `<article class="activity-card"><header><strong>${escapeHtml((transaction.type || 'transaction').replaceAll('_', ' '))}</strong><span>Week ${transaction._week} · ${escapeHtml(date)}</span></header><ul>${changes.join('') || '<li>Roster or draft-pick transaction</li>'}</ul></article>`;
  }).join('') || `<p class="empty-state">No activity found${managerId ? ` for ${escapeHtml(ownerName(rosterById(managerId)))}` : ''}.</p>`;
}

function activateTab(name) {
  document.querySelectorAll('.league-tabs button').forEach(item => item.classList.toggle('active', item.dataset.tab === name));
  document.querySelectorAll('.league-tab').forEach(tab => { tab.hidden = tab.id !== `${name}-tab`; });
  if (name === 'activity') loadActivity();
  if (name === 'predictions') loadPredictionSetup();
}

byId('connect-form').addEventListener('submit', async event => {
  event.preventDefault();
  // currentTarget is cleared when event dispatch ends, before the request resolves.
  const form = event.currentTarget;
  setBusy(form, true); byId('page-error').textContent = '';
  try {
    const data = await api('/api/fantasy/connect', { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({identity: byId('sleeper-identity').value}) });
    renderLeaguePicker(data);
  } catch (error) { byId('page-error').textContent = error.message; }
  finally { setBusy(form, false); }
});
byId('change-sleeper').addEventListener('click', () => show('connect-view'));
byId('league-list').addEventListener('click', event => { const card = event.target.closest('[data-league]'); if (card) openLeague(card.dataset.league); });
byId('back-to-leagues').addEventListener('click', loadHome);
byId('previous-week').addEventListener('click', () => changeWeek(-1));
byId('next-week').addEventListener('click', () => changeWeek(1));
byId('previous-roster').addEventListener('click', () => changeRoster(-1));
byId('next-roster').addEventListener('click', () => changeRoster(1));
byId('roster-week-select').addEventListener('change', event => loadRosterWeek(Number(event.target.value)));
for (const id of ['matchups', 'standings']) byId(id).addEventListener('click', event => {
  const target = event.target.closest('[data-roster]');
  if (target) showRoster(target.dataset.roster);
});
byId('roster-stage').addEventListener('touchstart', event => { swipeStartX = event.changedTouches[0].clientX; }, {passive: true});
byId('roster-stage').addEventListener('touchend', event => {
  if (swipeStartX === null) return;
  const distance = event.changedTouches[0].clientX - swipeStartX;
  if (Math.abs(distance) > 50) changeRoster(distance < 0 ? 1 : -1);
  swipeStartX = null;
}, {passive: true});
document.querySelector('.activity-filter').addEventListener('click', event => {
  const button = event.target.closest('[data-activity-mode]');
  if (!button) return;
  document.querySelectorAll('[data-activity-mode]').forEach(item => item.classList.toggle('active', item === button));
  const perManager = button.dataset.activityMode === 'manager';
  byId('activity-manager').disabled = !perManager;
  renderActivity(perManager ? byId('activity-manager').value : '');
});
byId('activity-manager').addEventListener('change', event => renderActivity(event.target.value));
byId('prediction-algorithm').addEventListener('change', loadActivePredictions);
byId('prediction-player-a').addEventListener('change', () => {
  mirrorPredictionOpponent();
  loadPredictions();
});
byId('prediction-player-b').addEventListener('change', loadPredictions);
byId('prediction-week-select').addEventListener('change', event => loadPredictionWeek(Number(event.target.value)));
byId('prediction-show-actual').addEventListener('change', () => {
  if (!predictionData) return;
  if (predictionMode === 'team') renderTeamProjection();
  else renderPredictions(predictionData);
});
document.querySelector('.prediction-mode').addEventListener('click', event => {
  const button = event.target.closest('[data-prediction-mode]');
  if (button) setPredictionMode(button.dataset.predictionMode);
});
byId('team-projection-lineup').addEventListener('click', event => {
  const element = event.target.closest('[data-team-slot]');
  if (!element) return;
  const detailsButton = event.target.closest('[data-team-expand]');
  if (detailsButton) {
    const expanded = detailsButton.getAttribute('aria-expanded') !== 'true';
    element.querySelectorAll('[data-team-detail]').forEach(detail => { detail.hidden = !expanded; });
    detailsButton.setAttribute('aria-expanded', String(expanded));
  }
  const toggle = event.target.closest('[data-team-search-toggle]');
  if (toggle) {
    const side = toggle.dataset.teamSearchToggle;
    const search = element.querySelector(`[data-team-search="${side}"]`);
    search.hidden = !search.hidden;
    toggle.setAttribute('aria-expanded', String(!search.hidden));
    if (!search.hidden) {
      const bounds = toggle.getBoundingClientRect();
      const playerBounds = toggle.closest('.team-current-player,.team-predictor-player').getBoundingClientRect();
      const width = Math.min(playerBounds.width - 20, window.innerWidth - 20);
      search.style.width = `${width}px`;
      search.style.left = `${Math.max(10, Math.min(playerBounds.left + 10, window.innerWidth - width - 10))}px`;
      search.style.top = `${Math.max(10, Math.min(bounds.bottom + 6, window.innerHeight - 310))}px`;
      search.querySelector('input').focus();
      renderTeamPlayerSearch(element.dataset.teamSlot, search.querySelector('input').value, side);
    }
  }
  const choice = event.target.closest('[data-team-search-player]');
  if (choice) {
    const side = choice.closest('[data-team-search]').dataset.teamSearch;
    replaceTeamPlayer(element.dataset.teamSlot, choice.dataset.teamSearchPlayer);
  }
});
function closeTeamPlayerSearches(event) {
  if (event?.target instanceof Element && event.target.closest('[data-team-search], [data-team-search-toggle]')) return;
  byId('team-projection-lineup').querySelectorAll('[data-team-search]').forEach(search => { search.hidden = true; });
  byId('team-projection-lineup').querySelectorAll('[data-team-search-toggle]').forEach(button => button.setAttribute('aria-expanded', 'false'));
}
document.addEventListener('click', closeTeamPlayerSearches);
document.addEventListener('scroll', closeTeamPlayerSearches, true);
window.addEventListener('resize', closeTeamPlayerSearches);
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') closeTeamPlayerSearches();
});
byId('team-projection-lineup').addEventListener('input', event => {
  if (event.target.matches('[data-team-search] input')) {
    renderTeamPlayerSearch(event.target.closest('[data-team-slot]').dataset.teamSlot,
      event.target.value, event.target.closest('[data-team-search]').dataset.teamSearch);
  }
});
byId('team-projection-lineup').addEventListener('change', event => {
  const element = event.target.closest('[data-team-slot]');
  const row = teamProjectionRows.find(item => item.key === element?.dataset.teamSlot);
  if (!row) return;
  if (event.target.matches('[data-team-player]')) return replaceTeamPlayer(row.key, event.target.value);
});
for (const side of ['a', 'b']) {
  byId(`prediction-search-${side}`).addEventListener('input', event =>
    renderPredictionSearch(side, event.target.value));
  byId(`prediction-search-results-${side}`).addEventListener('click', event => {
    const choice = event.target.closest('[data-prediction-search-player]');
    if (choice) selectPredictionSearchPlayer(choice.dataset.predictionSide, choice.dataset.predictionSearchPlayer);
  });
}
document.querySelector('.league-tabs').addEventListener('click', event => {
  const button = event.target.closest('[data-tab]'); if (!button) return;
  activateTab(button.dataset.tab);
});

const playerStatsModal = new PlayerStatsModal(byId('player-modal'));
playerStatsModal.bind();
loadHome().catch(error => { show('connect-view'); byId('page-error').textContent = error.message; });

}
