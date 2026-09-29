<script lang="ts">
  import { onMount } from 'svelte';
  import { page } from '$app/state';
  let status = $state('Checking import status…');
  let busy = $state(false);
  let ready = $state(false);
  let stopRequested = $state(false);
  let job = $state<Record<string, any>>({});
  let year = $state(new Date().getFullYear());
  let includePlays = $state(true);
  let storage = $state('');
  let imported = $state<number[]>([]);
  let controller: AbortController;
  const stages = ['schedule','rosters','team season statistics','player season statistics','team weekly statistics','player weekly statistics','team postseason statistics','player postseason statistics','publishing statistics','play-by-play'];
  const resumable = $derived(['paused', 'failed'].includes(job.status) || (job.status === 'completed' && job.remaining?.length > 0));
  function describe(data: Record<string, any>) {
    job = data;
    status = data.mode === 'all' && data.total === 0 ? 'All available seasons already include complete play-by-play. Use Refresh latest season to get new data.' : data.status === 'completed' && data.remaining?.length ? `Season ${data.year} imported. ${data.remaining.length} seasons remaining; resume to continue.` : data.status === 'completed' ? `Season ${data.year}: ${Number(data.records).toLocaleString()} statistical records${data.include_plays ? ` and ${Number(data.plays).toLocaleString()} plays` : ''} imported. ${(data.warnings || []).join(' ')}` :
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
    storage = `${(Number(data.storage_bytes || 0)/1024/1024).toFixed(1)} MB of ${Number(data.storage_budget_mb || 2048).toLocaleString()} MB football storage budget used`;
    ready = true;
  }
  async function sync(mode: 'single' | 'all' | 'latest' | 'resume') {
    busy = true;
    stopRequested = false;
    try {
      let data = mode === 'resume' ? await api() : await api({ mode, year, include_plays: includePlays, reset: true });
      describe(data);
      while (!stopRequested && !controller.signal.aborted) {
        if (data.busy) {
          status = 'Another import request is running. Wait briefly, then Resume.';
          return;
        }
        if (!['paused', 'failed'].includes(data.status) && !(data.status === 'completed' && data.remaining?.length)) break;
        status = `Season ${data.year}: ${data.status === 'completed' ? 'preparing the next season' : `importing ${stages[data.step] || 'data'}`}… Keep this page open.`;
        data = await api({ job_id: data.job_id, step: data.step });
        describe(data);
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
    <div class="setup-card">
      <h3>Set up the full archive</h3>
      <p>Import every available season from 1999 through the latest NFL season, newest first. Includes complete play-by-play and skips seasons already fully imported.</p>
      <div class="import-controls">
        <button onclick={() => sync('all')} disabled={busy || !ready}>Import all seasons</button>
        <button onclick={() => sync('latest')} disabled={busy || !ready}>Refresh latest season</button>
      </div>
      <p>Keep this page open while importing. Progress is saved in MySQL. If you leave, return here and resume. Imports stop at the storage budget and keep existing history.</p>
      {#if job.mode === 'all' && job.total > 0}
        <p>Full archive: {job.status === 'completed' ? job.position : job.position - 1} of {job.total} queued seasons complete{job.remaining?.length || job.status !== 'completed' ? ` · Season ${job.year}` : ''}.</p>
        <progress max={job.total} value={job.status === 'completed' ? job.position : job.position - 1} aria-label="Seasons imported"></progress>
      {/if}
      <div class="import-controls">
        {#if resumable}<button onclick={() => sync('resume')} disabled={busy || !ready}>{job.mode === 'all' ? 'Resume all seasons' : `Resume season ${job.year}`}</button>{/if}
        {#if busy}<button onclick={() => stopRequested = true} disabled={stopRequested}>{stopRequested ? 'Pausing after this step…' : 'Pause after this step'}</button>{/if}
      </div>
    </div>
    <details>
      <summary>Import or refresh a specific season</summary>
      <div class="import-controls">
        <label>Season <input type="number" min="1999" max={new Date().getFullYear()} bind:value={year} disabled={busy}/></label>
        <label><input type="checkbox" bind:checked={includePlays} disabled={busy}/> Include complete play-by-play</label>
        <button onclick={() => sync('single')} disabled={busy || !ready}>Import or refresh season</button>
      </div>
    </details>
  {:else}<p>An administrator can refresh shared NFL data.</p>{/if}
</section>
<style>.setup-card{margin:1.5rem 0;padding:1.25rem;border:1px solid currentColor;border-radius:.75rem}.setup-card h3{margin-top:0}progress{width:100%;margin-bottom:1rem}details .import-controls{margin-top:1rem}.import-controls{display:flex;gap:1rem;align-items:center;flex-wrap:wrap}.import-controls label{display:flex;gap:.5rem;align-items:center}.import-controls input[type=number]{width:7rem}</style>
