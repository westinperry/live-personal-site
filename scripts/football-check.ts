import 'dotenv/config';
import { connection } from './_env';
import { callService } from '../src/lib/server/football/service';
import { diagnosticCode } from '../src/lib/server/football/diagnostics';
import { isHttpError } from '@sveltejs/kit';

// Read-only checks. Never print URLs, credentials, cookies or raw driver errors.
let db;
try {
  db = await connection();
  await db.query('SELECT user_id,sleeper_user_id,sleeper_display_name FROM football_profiles LIMIT 0');
  await db.query('SELECT user_id,season,week,draft,revision FROM football_bet_drafts LIMIT 0');
  console.log('Football MySQL schema: ready');
} catch (cause) {
  console.error('Football MySQL check failed', { code: diagnosticCode(cause),
    hint: 'Check the Hostinger database configuration and run npm run db:migrate against that database.' });
  process.exitCode = 1;
} finally { await db?.end(); }
try {
  // A synthetic non-admin context reads only shared catalog metadata, no user data.
  const result = await callService('catalog', 'GET', '', null,
    { id: 1, email: null, displayName: null, isAdmin: false }, null);
  if (result.status !== 200 || !Array.isArray(result.data?.coverage)) {
    console.error('Football backend check failed', { status: result.status, hint: 'Inspect the Python API container logs.' });
    process.exitCode = 1;
  } else console.log('Football backend: reachable and service credential accepted');
} catch (cause) {
  console.error('Football backend check failed', {
    message: isHttpError(cause) ? cause.body.message : 'Unexpected service failure',
    hint: 'Check FOOTBALL_SERVICE_URL, matching FOOTBALL_SERVICE_KEY values, and whether the Python API is running. Loopback works only on the same host.'
  });
  process.exitCode = 1;
}
