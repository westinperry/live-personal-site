import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
const port = 13487;
const child = spawn(process.execPath, ['build'], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', ORIGIN: `http://127.0.0.1:${port}`, DATABASE_URL: 'mysql://unused:unused@127.0.0.1:1/unused' }, stdio: 'ignore' });
const origin = `http://127.0.0.1:${port}`;
try {
  let ready = false;
  for (let i = 0; i < 50; i++) {
    try { await fetch(origin + '/tools/football', { redirect: 'manual' }); ready = true; break; }
    catch { await new Promise(resolve => setTimeout(resolve, 100)); }
  }
  assert.ok(ready, 'Production server must start');
  for (const path of ['/tools', '/tools/budget', '/tools/football', '/tools/football/fantasy', '/tools/football/replay', '/tools/football/bets', '/tools/football/query', '/tools/football/settings', '/%74ools/football', '/tools/football/__data.json']) {
    const response = await fetch(origin + path, { redirect: 'manual' });
    // SvelteKit serializes a redirect into its data-request protocol.
    if (path.endsWith('__data.json')) {
      assert.match(await response.text(), /redirect/);
    } else {
      assert.equal(response.status, 303, path);
      assert.ok(response.headers.get('location').startsWith('/login?next='));
    }
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
  }
  for (const path of ['/tools/football/api/catalog', '/%74ools/football/api/catalog']) {
    const response = await fetch(origin + path);
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: 'Sign in to continue' });
  }
  console.log('Built SvelteKit server: anonymous Tools pages, data requests and encoded paths are protected; APIs return 401.');
} finally { child.kill('SIGTERM'); await new Promise(resolve => child.once('exit', resolve)); }
