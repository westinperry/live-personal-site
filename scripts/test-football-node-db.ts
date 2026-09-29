// Explicit disposable MySQL database only. Never reads the app's database URL.
import mysql from "mysql2/promise";
import { readFile } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { resolve, basename } from "node:path";
import assert from "node:assert/strict";
const uri = process.env.FOOTBALL_TEST_DATABASE_URL;
if (!uri || !new URL(uri).pathname.endsWith("_test"))
  throw new Error(
    "Set FOOTBALL_TEST_DATABASE_URL to an isolated database ending in _test",
  );
process.env.DATABASE_URL = uri;
const db = await mysql.createConnection({ uri, multipleStatements: true });
const originalFetch = globalThis.fetch;
try {
  await db.query(
    "DROP TABLE IF EXISTS football_provider_cache,football_sources,football_datasets,football_import,football_seasons",
  );
  await db.query(
    await readFile("database/migrations/007_football_node.sql", "utf8"),
  );
  const raw = resolve(
    process.env.FOOTBALL_TEST_RAW || "../football/raw/nflverse/2025",
  );
  globalThis.fetch = async (input: any) => {
    const url = String(input);
    if (url.endsWith("/state/nfl"))
      return Response.json({ season: "2026", league_season: "2026", week: 3 });
    const filename = basename(new URL(url).pathname);
    if (
      !/^(games|roster_2025|stats_(team|player)_(reg|post|week)_2025|play_by_play_2025)\.csv(?:\.gz)?$/.test(
        filename,
      )
    )
      throw new Error("Unexpected test URL");
    return new Response(
      Readable.toWeb(
        createReadStream(resolve(raw, filename)),
      ) as ReadableStream,
      { headers: { "content-type": "application/octet-stream" } },
    );
  };
  const { syncStep } = await import("../src/lib/server/football/node/importer");
  const { dataset, seasons, storageUsage } = await import(
    "../src/lib/server/football/node/store"
  );
  const { callService } = await import("../src/lib/server/football/service");
  const { getPool } = await import("../src/lib/server/db");
  const user = { id: 1, email: null, displayName: null, isAdmin: true };
  assert.deepEqual(
    (await callService("catalog", "GET", "", null, user, null)).data.coverage,
    [],
  );
  let state = await syncStep({ year: 2025, include_plays: true });
  assert.equal(state.step, 0);
  const started = Date.now();
  while (state.status !== "completed") {
    const step = state.step;
    state = await syncStep({ job_id: state.job_id, step });
    console.log({
      step,
      status: state.status,
      elapsed_s: Math.round((Date.now() - started) / 1000),
      error: state.error,
    });
    assert.notEqual(state.status, "failed");
    const retry = await syncStep({ job_id: state.job_id, step });
    assert.equal(retry.step, state.step, "retry must not repeat the next step");
  }
  const core = await dataset(2025);
  assert.equal(core.games.length, 285);
  assert.ok(core.records.length > 10000);
  const info = (await seasons())[0];
  assert.equal(info.generation, info.replay_generation);
  const replay = await dataset(2025, "plays_2025_01_DAL_PHI");
  assert.ok(replay.length > 100);
  assert.ok(
    Object.keys(replay[0].details).length > 300,
    "all play fields must survive",
  );
  const catalog = await callService(
    "replay/catalog",
    "GET",
    "",
    null,
    user,
    null,
  );
  assert.ok(catalog.data.periods.length >= 20);
  const game = await callService(
    "replay/game",
    "GET",
    "game_id=2025_01_DAL_PHI",
    null,
    user,
    null,
  );
  assert.ok(game.data.plays.length > 100);
  const history = await callService(
    "fantasy/player",
    "GET",
    "player_id=4984",
    null,
    user,
    null,
  );
  assert.ok(history.data.weeks.length >= 17);
  const query = await callService(
    "query",
    "POST",
    "",
    { season: 2025, sql: "SELECT COUNT(*) AS games FROM analytics_games" },
    user,
    null,
  );
  assert.deepEqual(query.data.rows, [[285]]);
  const search = await callService(
    "search",
    "GET",
    "year=2025&phase=REG&kind=player&mode=season&q=Allen",
    null,
    user,
    null,
  );
  assert.ok(search.data.results.length > 0);
  const [chunks] = await db.query<mysql.RowDataPacket[]>(
    "SELECT payload FROM football_sources WHERE season=2025 AND generation=? AND name='play_by_play' ORDER BY chunk",
    [info.generation],
  );
  assert.ok(
    Buffer.concat(chunks.map((c) => c.payload)).equals(
      await readFile(resolve(raw, "play_by_play_2025.csv.gz")),
    ),
    "original compressed file must be byte-exact",
  );
  // A broken refresh must leave the active generation and complete source untouched.
  const replacement = await syncStep({ year: 2025, include_plays: true });
  globalThis.fetch = async () => new Response("down", { status: 502 });
  const failed = await syncStep({
    job_id: replacement.job_id,
    step: replacement.step,
  });
  assert.equal(failed.status, "failed");
  assert.equal((await seasons())[0].generation, info.generation);
  assert.equal((await dataset(2025)).games.length, 285);
  const conn = await getPool().getConnection();
  try {
    console.log({
      compressed_storage_mb: Math.round(
        (await storageUsage(conn)) / 1024 / 1024,
      ),
      records: core.records.length,
      plays: state.plays,
    });
  } finally {
    conn.release();
  }
  await getPool().end();
  console.log(
    "Full 2025 Node/MySQL import, exact raw preservation, APIs, idempotency, and failed-refresh isolation passed.",
  );
} finally {
  globalThis.fetch = originalFetch;
  await db.end();
}
