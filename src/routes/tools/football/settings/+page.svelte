<script lang="ts">
  import { onMount } from 'svelte';
  import { page } from '$app/state';
  let status = $state('Checking import status…');
  let busy = $state(false);
  let job = $state<Record<string, any>>({});
  let year = $state(new Date().getFullYear());
  let includePlays = $state(true);
  let storage = $state('');
  let imported = $state<number[]>([]);
  let controller: AbortController;
  const stages = ['schedule','rosters','team season statistics','player season statistics','team weekly statistics','player weekly statistics','team postseason statistics','player postseason statistics','publishing statistics','play-by-play'];
  function describe(data: Record<string, any>) {
    job = data;
    status = data.status === 'completed' ? `Season ${data.year}: ${Number(data.records).toLocaleString()} statistical records${data.include_plays ? ` and ${Number(data.plays).toLocaleString()} plays` : ''} imported. ${(data.warnings || []).join(' ')}` :
      data.status === 'failed' ? data.error : data.status === 'paused' ? `Season ${data.year}: ready for ${stages[data.step] || 'the next step'}.` : 'Choose a season to import.';
  }
  async function api(body?: Record<string, any>) {
    const response = await fetch('/tools/football/api/sync', { method: body ? 'POST' : 'GET', signal: controller.signal,
      headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Unable to read import status.');
    return data;
  }
  async function refresh() {
    const data = await api(); describe(data); imported = data.seasons || [];
    storage = `${(Number(data.storage_bytes || 0)/1024/1024).toFixed(1)} MB compressed football data stored`;
  }
  async function sync(resume = false) {
    busy = true;
    try {
      let data = resume ? await api() : await api({ year, include_plays: includePlays, reset: true });
      while (['paused','failed'].includes(data.status) && !controller.signal.aborted) {
        status = `Season ${data.year}: importing ${stages[data.step]}… Keep this page open.`;
        data = await api({ job_id: data.job_id, step: data.step }); describe(data);
        if (data.busy) { status = 'Another import request is running. Wait briefly, then Resume.'; break; }
        if (data.status === 'failed') break;
      }
      await refresh();
    } catch (error) { if (!controller.signal.aborted) status = `${error instanceof Error ? error.message : 'Import interrupted.'} Reopen Settings to check progress and resume.`; }
    finally { busy = false; }
  }
  onMount(() => { controller = new AbortController(); void refresh().catch(error => { status = error.message; }); return () => controller.abort(); });
</script>
<svelte:head><title>Settings — Football — Westin Perry</title></svelte:head>
<section class="page-shell settings-page">
  <h1>Football settings</h1>
  <p>Complete source data and imported history are stored in MySQL. Existing seasons are kept when you import another year.</p>
  <p><a href="/tools/football/fantasy">Manage your Sleeper profile in Fantasy</a>.</p>
  <h2>Shared data</h2>
  <p>{storage}</p>
  {#if imported.length}<p>Imported seasons: {imported.join(', ')}</p>{/if}
  <p role="status" aria-live="polite">{status}</p>
  {#if page.data.isAdmin}
    <div class="import-controls">
      <label>Season <input type="number" min="1999" max={new Date().getFullYear()} bind:value={year} disabled={busy}/></label>
      <label><input type="checkbox" bind:checked={includePlays} disabled={busy}/> Include complete play-by-play</label>
      <button onclick={() => sync()} disabled={busy}>Import or refresh season</button>
      {#if ['paused','failed'].includes(job.status)}<button onclick={() => sync(true)} disabled={busy}>Resume season {job.year}</button>{/if}
    </div>
    <p>Keep this page open while importing. If you leave or the connection drops, return here and resume. Start with the current season and the previous season for the Bets model.</p>
  {:else}<p>An administrator can refresh shared NFL data.</p>{/if}
</section>
<style>.import-controls{display:flex;gap:1rem;align-items:center;flex-wrap:wrap}.import-controls label{display:flex;gap:.5rem;align-items:center}.import-controls input[type=number]{width:7rem}</style>
