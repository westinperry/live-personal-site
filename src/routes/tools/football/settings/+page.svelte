<script lang="ts">
  import { onMount } from 'svelte';
  import { page } from '$app/state';
  let status = $state('Checking import status…');
  let busy = $state(false);
  let timer: ReturnType<typeof setTimeout>;
  let controller: AbortController;
  async function refresh() {
    try {
      const response = await fetch('/tools/football/api/sync', { signal: controller.signal });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      busy = ['queued', 'running'].includes(data.status);
      status = data.status === 'queued' ? `Season ${data.year} is queued for import.` : data.status === 'running' ? `Importing season ${data.year}…` :
        data.status === 'completed' ? `${Number(data.records).toLocaleString()} stat records and ${Number(data.plays ?? 0).toLocaleString()} plays imported. ${data.warnings?.join(' ') ?? ''}` :
        data.status === 'failed' ? data.error : 'No import has been queued yet.';
      if (busy) timer = setTimeout(refresh, 2000);
    } catch (error) { if (!controller.signal.aborted) status = error instanceof Error ? error.message : 'Unable to read import status.'; }
  }
  async function sync() {
    busy = true;
    try {
      const response = await fetch('/tools/football/api/sync', { method: 'POST', signal: controller.signal });
      const data = await response.json();
      if (!response.ok && response.status !== 409) throw new Error(data.error);
      await refresh();
    } catch (error) { if (!controller.signal.aborted) { busy = false; status = error instanceof Error ? error.message : 'Unable to queue import.'; } }
  }
  onMount(() => { controller = new AbortController(); void refresh(); return () => { controller.abort(); clearTimeout(timer); }; });
</script>
<svelte:head><title>Settings — Football — Westin Perry</title></svelte:head>
<section class="page-shell settings-page">
  <h1>Football settings</h1>
  <p>Statistics, schedules, rosters and play-by-play are stored on Hostinger.</p>
  <p><a href="/tools/football/fantasy">Manage your Sleeper profile in Fantasy</a>.</p>
  <h2>Shared data</h2>
  <p role="status" aria-live="polite">{status}</p>
  {#if page.data.isAdmin}<button onclick={sync} disabled={busy}>Refresh current NFL season</button>
  {:else}<p>An administrator can refresh the shared NFL data.</p>{/if}
</section>
