import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
const port = 13487;
const child = spawn(process.execPath, ['build'], {
  env: {
    ...process.env,
    PORT: String(port),
    HOST: '127.0.0.1',
    ORIGIN: `http://127.0.0.1:${port}`,
    DATABASE_URL: 'mysql://unused:unused@127.0.0.1:1/unused'
  },
  stdio: 'ignore'
});
const origin = `http://127.0.0.1:${port}`;
try {
  let ready = false;
  for (let i = 0; i < 50; i++) {
    try {
      await fetch(origin + '/tools/budget', { redirect: 'manual' });
      ready = true;
      break;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  assert.ok(ready, 'Production server must start');
  for (const path of [
    '/tools',
    '/tools/budget',
    '/tools/budget?month=2025-04',
    '/%74ools/budget',
    '/tools/budget/__data.json'
  ]) {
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
  for (const path of ['/tools/budget/api/catalog', '/%74ools/budget/api/catalog']) {
    const response = await fetch(origin + path);
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: 'Sign in to continue' });
  }
  console.log(
    'Built SvelteKit server: anonymous Tools pages, data requests and encoded paths are protected; APIs return 401.'
  );
} finally {
  child.kill('SIGTERM');
  await new Promise((resolve) => child.once('exit', resolve));
}

// Exercise route resolution with member locals in a separate in-process Kit server.
// The actual Node server above keeps the real auth hook.
const { Server } = await import('../.svelte-kit/output/server/index.js');
const { manifest } = await import('../.svelte-kit/output/server/manifest.js');
const { options } = await import('../.svelte-kit/output/server/internal.js');
const server = new Server(manifest);
await server.init({ env: process.env });
options.hooks.handle = ({ event, resolve }) => {
  event.locals.user = { id: 1, email: 'member@example.test', isAdmin: false };
  return resolve(event);
};
for (const [path, status] of [
  ['/tools/budget', 200],
  ['/tools/football', 404],
  ['/tools/football/api/catalog', 404]
]) {
  const response = await server.respond(new Request(origin + path), {
    getClientAddress: () => '127.0.0.1'
  });
  assert.equal(response.status, status, path);
  assert.match(await response.text(), /member@example\.test/);
}
console.log('Member fixture reached Budget. Retired Tools page and API both returned 404.');
// The in-process application's MySQL pool otherwise keeps the smoke-test CLI alive.
process.exit(0);
