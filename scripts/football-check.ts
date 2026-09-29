import "dotenv/config";
import { connection } from "./_env";
import { callService } from "../src/lib/server/football/service";
import { diagnosticCode } from "../src/lib/server/football/diagnostics";
import { getPool } from "../src/lib/server/db";
import { isHttpError } from "@sveltejs/kit";

// Read-only checks. Never print URLs, credentials, cookies or raw driver errors.
let db;
try {
  db = await connection();
  await db.query(
    "SELECT user_id,sleeper_user_id,sleeper_display_name FROM football_profiles LIMIT 0",
  );
  await db.query(
    "SELECT user_id,season,week,draft,revision FROM football_bet_drafts LIMIT 0",
  );
  for (const table of [
    "football_seasons",
    "football_datasets",
    "football_sources",
    "football_import",
    "football_provider_cache",
  ])
    await db.query(`SELECT 1 FROM ${table} LIMIT 0`);
  console.log("Football MySQL schema: ready");
} catch (cause) {
  console.error("Football MySQL check failed", {
    code: diagnosticCode(cause),
    hint: "Check Hostinger database variables and redeploy with npm run build to apply migrations.",
  });
  process.exitCode = 1;
} finally {
  await db?.end();
}
try {
  // A synthetic non-admin context reads only shared catalog metadata, no user data.
  const result = await callService(
    "catalog",
    "GET",
    "",
    null,
    { id: 1, email: null, displayName: null, isAdmin: false },
    null,
  );
  if (result.status !== 200 || !Array.isArray(result.data?.coverage)) {
    console.error("Football backend check failed", {
      status: result.status,
      hint: "Inspect the Node application logs.",
    });
    process.exitCode = 1;
  } else console.log("Football backend: Node/MySQL catalog is ready");
} catch (cause) {
  console.error("Football backend check failed", {
    message: isHttpError(cause)
      ? cause.body.message
      : "Unexpected service failure",
    hint: "Check the existing MySQL variables and migration 007. No football service URL or key is needed.",
  });
  process.exitCode = 1;
}

await getPool().end();
