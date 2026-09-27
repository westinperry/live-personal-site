// Use only an explicitly supplied isolated test database, never the app's .env.
import mysql from 'mysql2/promise';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const uri = process.env.FOOTBALL_TEST_DATABASE_URL;
if (!uri || !new URL(uri).pathname.endsWith('_test')) throw new Error('Set FOOTBALL_TEST_DATABASE_URL to a disposable database ending in _test');
const connection = await mysql.createConnection({ uri, multipleStatements: true });
try {
  await connection.query('DROP TABLE IF EXISTS football_bet_drafts,football_profiles,users');
  await connection.query('CREATE TABLE users(id BIGINT UNSIGNED PRIMARY KEY) ENGINE=InnoDB; INSERT INTO users VALUES(1),(2)');
  await connection.query(await readFile('database/migrations/006_football.sql', 'utf8'));
  process.env.DATABASE_URL = uri;
  const { readDraft, writeDraft, profile, saveProfile } = await import('../src/lib/server/football/repository');
  const first = { legs: [], stake: 10 };
  assert.equal(await writeDraft(1, 2026, 3, first, 0), 1);
  assert.equal(await writeDraft(1, 2026, 3, first, 0), null);
  assert.deepEqual(await readDraft(2, 2026, 3), { draft: null, revision: 0 });
  assert.deepEqual(await readDraft(1, 2026, 4), { draft: null, revision: 0 });
  assert.deepEqual(await readDraft(1, 2026, 3), { draft: first, revision: 1 });
  const revisions = await Promise.all([writeDraft(1, 2026, 3, first, 1), writeDraft(1, 2026, 3, first, 1)]);
  assert.equal(revisions.filter(value => value === 2).length, 1);
  assert.equal(revisions.filter(value => value === null).length, 1);
  await saveProfile(1, { sleeper_user_id: '123', sleeper_display_name: 'One' });
  assert.equal(await profile(2), null);
  await connection.query('DELETE FROM users WHERE id=1');
  assert.deepEqual(await readDraft(1, 2026, 3), { draft: null, revision: 0 });
  assert.equal(await profile(1), null);
  const { getPool } = await import('../src/lib/server/db');
  await getPool().end();
  console.log('Football MySQL migration, persistence, owner/week isolation, concurrent revisions and deletion cascade passed.');
} finally { await connection.end(); }
