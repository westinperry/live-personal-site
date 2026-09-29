import { error, isHttpError } from "@sveltejs/kit";
import type { SessionUser } from "$lib/server/auth/session";
import type { Profile } from "./repository";
import { diagnosticCode } from "./diagnostics";
import { FootballError, type Data } from "./node/types";
import { research } from "./node/research";
import { fantasy } from "./node/fantasy";
import { replay } from "./node/replay";
import { bets } from "./node/bets";
import { weatherGame } from "./node/weather";
import { query as runQuery, querySchema } from "./node/query";
import { syncStep } from "./node/importer";
import { importState, seasons, storageUsage } from "./node/store";
import { getPool } from "../db";

const getPaths = new Set([
  "catalog",
  "periods",
  "search",
  "record",
  "sync",
  "query/schema",
  "weather/game",
  "replay/catalog",
  "replay/games",
  "replay/game",
  "bets/catalog",
  "bets/board",
  "fantasy/bootstrap",
  "fantasy/player",
  "fantasy/player-search",
  "fantasy/league",
  "fantasy/prediction-setup",
  "fantasy/matchups",
  "fantasy/activity",
]);
const postPaths = new Set([
  "fantasy/connect",
  "fantasy/predictions",
  "bets/evaluate",
  "query",
  "sync",
]);
export function allowed(path: string, method: string) {
  return (
    method === "GET" ? getPaths : method === "POST" ? postPaths : new Set()
  ).has(path);
}
let active = 0;
const rates = new Map<number, { minute: number; count: number }>();
export async function callService(
  path: string,
  method: string,
  search: string,
  input: unknown,
  user: SessionUser,
  profile: Profile | null,
) {
  if (!allowed(path, method)) error(404, "Unknown football endpoint");
  if (!user?.id) error(401, "Sign in to continue");
  if (path === "sync" && method === "POST" && !user.isAdmin)
    error(403, "Only administrators can refresh shared data");
  const minute = Math.floor(Date.now() / 60000);
  for (const [id, rate] of rates) if (rate.minute !== minute) rates.delete(id);
  const rate = rates.get(user.id) || { minute, count: 0 };
  if (rate.count >= 120 || (rates.size >= 5000 && !rates.has(user.id)))
    error(429, "Too many requests. Try again shortly.");
  rate.count++;
  rates.set(user.id, rate);
  if (active >= 2) error(503, "Football is busy. Try again shortly.");
  active++;
  try {
    const q = new URLSearchParams(search),
      body = (input || {}) as Data;
    let data: unknown;
    if (path === "sync") {
      if (method === "POST") data = await syncStep(body);
      else {
        const db = await getPool().getConnection();
        try {
          data = {
            ...(await importState(db)),
            seasons: (await seasons()).map((s) => s.season),
            storage_bytes: await storageUsage(db),
            storage_budget_mb: Number(process.env.FOOTBALL_STORAGE_MB || 2048),
            backend: "node-mysql",
          };
        } finally {
          db.release();
        }
      }
    } else if (path.startsWith("fantasy/"))
      data = await fantasy(path, q, body, { ...user, ...profile });
    else if (path.startsWith("replay/")) data = await replay(path, q);
    else if (path.startsWith("bets/")) data = await bets(path, q, body);
    else if (path === "weather/game")
      data = await weatherGame(q.get("game_id"));
    else if (path === "query/schema") data = await querySchema();
    else if (path === "query") data = await runQuery(body);
    else data = await research(path, q);
    if (data === null)
      error(
        404,
        "No imported data is available for this selection. Refresh the season in Football Settings.",
      );
    if (Buffer.byteLength(JSON.stringify(data)) > 8 * 1024 * 1024)
      error(413, "The result is too large. Narrow your selection.");
    return { status: 200, data: data as any };
  } catch (cause) {
    if (isHttpError(cause)) throw cause;
    if (cause instanceof FootballError) error(400, cause.message);
    const code = diagnosticCode(cause);
    console.error("Football Node backend failed", { path, code });
    if (["ER_NO_SUCH_TABLE", "ER_BAD_FIELD_ERROR"].includes(code))
      error(
        503,
        "Football database setup is incomplete. Redeploy with the standard npm run build command.",
      );
    error(503, "Football data could not be loaded. Please try again shortly.");
  } finally {
    active--;
  }
}
