// @ts-nocheck
// Adapted from football/web; all state belongs to this Svelte mount.
export function mount(scope) {
const { document, window, fetch, setTimeout, clearTimeout, setInterval, clearInterval } = scope;
const queryById = id => document.getElementById(id);
let queryResult = null;
let resultMode = 'table';

const queryEscape = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;',
}[character]));

const examples = {
  'week-one': `SELECT
  season,
  name AS team,
  json_extract(stats, '$.passing_yards') AS passing_yards,
  json_extract(stats, '$.rushing_yards') AS rushing_yards
FROM analytics_records
WHERE kind = 'team'
  AND scope = 'game'
  AND phase = 'REG'
  AND week = 1
ORDER BY season DESC, team;`,
  career: `SELECT
  season,
  team,
  json_extract(stats, '$.passing_yards') AS passing_yards,
  json_extract(stats, '$.passing_tds') AS passing_tds,
  json_extract(stats, '$.rushing_yards') AS rushing_yards,
  json_extract(stats, '$.fantasy_points_ppr') AS fantasy_points_ppr
FROM analytics_records
WHERE kind = 'player'
  AND scope = 'season'
  AND phase = 'REG'
  AND name = 'Josh Allen'
ORDER BY season;`,
  metrics: `SELECT DISTINCT
  metric.key AS statistic
FROM analytics_records AS record,
     json_each(record.stats) AS metric
WHERE record.kind = 'player'
  AND record.scope = 'season'
  AND record.phase = 'REG'
  AND record.season = (SELECT MAX(season) FROM analytics_records)
  AND typeof(metric.value) IN ('integer', 'real')
ORDER BY statistic;`,
};

async function queryApi(path, options = {}) {
  const response = await fetch(path, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Request failed');
  return data;
}

async function loadQueryLab() {
  queryById('query-workspace').hidden = false;
  const schema = await queryApi('/api/query/schema');
  queryById('query-season').innerHTML = (schema.seasons || []).slice().reverse().map(year => `<option value="${Number(year)}">${Number(year)}</option>`).join('');
  queryById('schema-list').innerHTML = Object.entries(schema.views).map(([view, columns]) =>
    `<section><strong>${queryEscape(view)}</strong><code>${columns.map(queryEscape).join('<br>')}</code></section>`).join('');
  if (!queryById('sql-editor').value) queryById('sql-editor').value = examples['week-one'];
}

async function runQuery() {
  const button = queryById('run-query');
  button.disabled = true;
  queryById('query-error').textContent = '';
  queryById('query-message').textContent = 'Running read-only query…';
  try {
    queryResult = await queryApi('/api/query', {
      method: 'POST', headers: {'Content-Type':'application/json'},
      body: JSON.stringify({season: Number(queryById('query-season').value), week: Number(queryById('query-week').value), sql: queryById('sql-editor').value}),
    });
    resultMode = 'table';
    document.querySelectorAll('[data-result-mode]').forEach(item => item.classList.toggle('active', item.dataset.resultMode === 'table'));
    queryById('query-results').hidden = false;
    queryById('query-message').textContent = '';
    queryById('result-meta').textContent = `${queryResult.rows.length.toLocaleString()} row${queryResult.rows.length === 1 ? '' : 's'} · ${queryResult.elapsed_ms} ms${queryResult.truncated ? ` · truncated at ${queryResult.row_limit.toLocaleString()}` : ''}`;
    prepareChartOptions();
    renderResults();
    queryById('query-results').scrollIntoView({behavior:'smooth', block:'start'});
  } catch (error) {
    queryById('query-message').textContent = '';
    queryById('query-error').textContent = error.message;
  } finally { button.disabled = false; }
}

function renderResults() {
  queryById('chart-options').hidden = resultMode !== 'chart';
  if (resultMode === 'chart') renderChart();
  else renderTable();
}

function renderTable() {
  const visible = queryResult.rows.slice(0, 1000);
  queryById('result-output').innerHTML = `<div class="query-table-wrap"><table class="query-table"><thead><tr>${queryResult.columns.map(column => `<th>${queryEscape(column)}</th>`).join('')}</tr></thead><tbody>${visible.map(row => `<tr>${row.map(value => `<td>${value === null ? '<span class="missing">—</span>' : queryEscape(value)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>${queryResult.rows.length > visible.length ? `<p class="query-render-note">Showing the first ${visible.length.toLocaleString()} rows. Refine the SQL to inspect the remaining rows.</p>` : ''}`;
}

function prepareChartOptions() {
  const numeric = queryResult.columns.filter((_, index) => queryResult.rows.some(row => typeof row[index] === 'number'));
  const x = queryResult.columns[0] || '';
  const y = numeric.find(column => column !== x) || numeric[0] || '';
  queryById('chart-options').innerHTML = `<label>Chart<select id="query-chart-type"><option value="line">Line</option><option value="bar">Bar</option></select></label><label>X axis<select id="query-chart-x">${queryResult.columns.map(column => `<option${column === x ? ' selected' : ''}>${queryEscape(column)}</option>`).join('')}</select></label><label>Y axis<select id="query-chart-y">${numeric.map(column => `<option${column === y ? ' selected' : ''}>${queryEscape(column)}</option>`).join('')}</select></label><label>Series<select id="query-chart-series"><option value="">One series</option>${queryResult.columns.map(column => `<option>${queryEscape(column)}</option>`).join('')}</select></label>`;
  queryById('chart-options').querySelectorAll('select').forEach(select => select.addEventListener('change', renderChart));
}

function renderChart() {
  if (!queryResult.rows.length) {
    queryById('result-output').innerHTML = '<p class="empty-state">The query returned no rows to chart.</p>';
    return;
  }
  const type = queryById('query-chart-type')?.value || 'line';
  const xName = queryById('query-chart-x')?.value;
  const yName = queryById('query-chart-y')?.value;
  const seriesName = queryById('query-chart-series')?.value;
  const xIndex = queryResult.columns.indexOf(xName), yIndex = queryResult.columns.indexOf(yName);
  const seriesIndex = queryResult.columns.indexOf(seriesName);
  if (xIndex < 0 || yIndex < 0) {
    queryById('result-output').innerHTML = '<p class="empty-state">Select a numeric Y-axis column to draw a chart.</p>';
    return;
  }
  const categories = [...new Set(queryResult.rows.map(row => String(row[xIndex] ?? '—')))].slice(0, 60);
  const seriesValues = seriesIndex >= 0 ? [...new Set(queryResult.rows.map(row => String(row[seriesIndex] ?? '—')))].slice(0, 8) : ['Result'];
  const series = seriesValues.map(name => ({name, points: categories.map(category => {
    const row = queryResult.rows.find(item => String(item[xIndex] ?? '—') === category && (seriesIndex < 0 || String(item[seriesIndex] ?? '—') === name));
    return row && typeof row[yIndex] === 'number' ? row[yIndex] : null;
  })}));
  queryById('result-output').innerHTML = drawQueryChart(categories, series, type, yName) +
    (queryResult.rows.length > 60 ? '<p class="query-render-note">Chart limited to 60 X-axis values and 8 series. The table retains the broader result.</p>' : '');
}

function drawQueryChart(categories, series, type, yLabel) {
  const width = 1000, height = 420, left = 62, right = 22, top = 30, bottom = 65;
  const values = series.flatMap(item => item.points).filter(value => typeof value === 'number');
  const minimum = Math.min(0, ...values), maximum = Math.max(1, ...values), range = maximum - minimum || 1;
  const x = index => categories.length === 1 ? width / 2 : left + index * ((width-left-right) / Math.max(1,categories.length-1));
  const y = value => top + (maximum-value) / range * (height-top-bottom);
  const colors = ['#10100f','#7a9d00','#785f3e','#637c76','#a42615','#695079','#2d6188','#8a7132'];
  const step = categories.length > 30 ? 5 : categories.length > 15 ? 3 : categories.length > 8 ? 2 : 1;
  let marks = '';
  if (type === 'bar') {
    const available = (width-left-right) / Math.max(1,categories.length), barWidth = Math.max(2,available/(series.length+1));
    series.forEach((item,seriesNumber) => item.points.forEach((value,index) => {
      if (value === null) return;
      const base = y(0), topY = y(value);
      marks += `<rect x="${left+index*available+seriesNumber*barWidth+barWidth/2}" y="${Math.min(base,topY)}" width="${barWidth}" height="${Math.max(1,Math.abs(base-topY))}" fill="${colors[seriesNumber]}"><title>${queryEscape(`${item.name} · ${categories[index]} · ${yLabel}: ${value}`)}</title></rect>`;
    }));
  } else {
    series.forEach((item,seriesNumber) => {
      const points = item.points.map((value,index) => value === null ? null : `${x(index)},${y(value)}`).filter(Boolean).join(' ');
      marks += `<polyline points="${points}" fill="none" stroke="${colors[seriesNumber]}" stroke-width="3"/>`;
      marks += item.points.map((value,index) => value === null ? '' : `<circle cx="${x(index)}" cy="${y(value)}" r="4" fill="${colors[seriesNumber]}"><title>${queryEscape(`${item.name} · ${categories[index]} · ${yLabel}: ${value}`)}</title></circle>`).join('');
    });
  }
  return `<div class="query-chart"><svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Query results chart"><line x1="${left}" y1="${y(0)}" x2="${width-right}" y2="${y(0)}" class="chart-axis"/>${marks}${categories.map((category,index) => index%step === 0 || index === categories.length-1 ? `<text x="${x(index)}" y="${height-25}" text-anchor="middle">${queryEscape(category)}</text>` : '').join('')}<text x="15" y="20">${queryEscape(yLabel)}</text></svg><div class="query-legend">${series.map((item,index) => `<span><i style="background:${colors[index]}"></i>${queryEscape(item.name)}</span>`).join('')}</div></div>`;
}

queryById('run-query').addEventListener('click', runQuery);
queryById('sql-editor').addEventListener('keydown', event => { if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); runQuery(); } });
document.querySelector('.query-examples').addEventListener('click', event => { const button = event.target.closest('[data-example]'); if (button) queryById('sql-editor').value = examples[button.dataset.example]; });
document.querySelector('.result-modes').addEventListener('click', event => { const button = event.target.closest('[data-result-mode]'); if (!button || !queryResult) return; resultMode = button.dataset.resultMode; document.querySelectorAll('[data-result-mode]').forEach(item => item.classList.toggle('active', item === button)); renderResults(); });

loadQueryLab().catch(error => { queryById('query-error').textContent = error.message; setQueryView(false); });

}
