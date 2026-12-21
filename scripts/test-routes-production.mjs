import assert from 'node:assert/strict';
import { Server } from '../.svelte-kit/output/server/index.js';
import { manifest } from '../.svelte-kit/output/server/manifest.js';
import { options } from '../.svelte-kit/output/server/internal.js';

// Exercise the built routes without a live account or production data.
const server = new Server(manifest);
await server.init({ env: process.env });
const get = (path) => server.respond(new Request('http://localhost' + path), {
  getClientAddress: () => '127.0.0.1'
});
const anonymous = await get('/admin');
assert.equal(anonymous.status, 303);
assert.equal(anonymous.headers.get('location'), '/login');
assert.equal((await get('/about')).headers.get('location'), '/');
assert.equal((await get('/login')).status, 200);

// The overrides are confined to this in-process test server.
options.hooks.handleError = ({ error }) => ({ message: error.message });
for (const isAdmin of [false, true]) {
  const user = { id: 1, email: 'user@example.test', displayName: 'Test User', isAdmin };
  options.hooks.handle = ({ event, resolve }) => {
    event.locals.user = user;
    event.locals.admin = isAdmin ? user : null;
    return resolve(event);
  };
  for (const path of ['/tools', '/tools/budget', '/%74ools/budget', '/tools/budget/api/catalog', '/photos', '/photos/1', '/log']) {
    assert.equal((await get(path)).status, 404, path);
  }
  const response = await get('/admin?tab=photos');
  assert.equal(response.status, isAdmin ? 200 : 403);
  if (isAdmin) {
    const html = await response.text();
    assert.match(html, /<h1[^>]*>Test User<\/h1>/);
    assert.match(html, /Log out/);
    assert.doesNotMatch(html, /photoUpload|photoDelete|logSave|aboutSave|settingsSave|admin-tabs/);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
  }
}
console.log('Built routes passed anonymous, member and administrator checks.');
