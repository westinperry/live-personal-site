import { createHash } from "node:crypto";
import { rows, execute } from "../../db";
import { pack, unpack } from "./store";
import { FootballError } from "./types";
import { error } from "@sveltejs/kit";
import { MiB, identifier, integer, type Data } from "./types";
const cache = new Map<string, { until: number; value: any; bytes: number }>();
const pending = new Map<string, Promise<any>>();
let cacheBytes = 0;
export async function providerJSON(
  url: string,
  ttl = 60000,
  maxBytes = 4 * MiB,
): Promise<any> {
  const cached = cache.get(url);
  if (cached && cached.until > Date.now()) return cached.value;
  if (pending.has(url)) return pending.get(url);
  const work = (async () => {
    const cacheKey = createHash("sha256").update(url).digest("hex");
    const saved = await rows<any>(
      "SELECT payload,expires_at FROM football_provider_cache WHERE cache_key=? AND expires_at>?",
      [cacheKey, Date.now()],
    );
    if (saved[0]) {
      const value = await unpack(saved[0].payload),
        bytes = Buffer.byteLength(JSON.stringify(value));
      if (cached) {
        cacheBytes -= cached.bytes;
        cache.delete(url);
      }
      while (
        cache.size &&
        (cache.size >= 128 || cacheBytes + bytes > 40 * MiB)
      ) {
        const key = cache.keys().next().value!;
        cacheBytes -= cache.get(key)!.bytes;
        cache.delete(key);
      }
      cache.set(url, { until: Number(saved[0].expires_at), value, bytes });
      cacheBytes += bytes;
      return value;
    }
    const response = await fetch(url, {
      signal: AbortSignal.timeout(20000),
      headers: { accept: "application/json" },
    });
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      error(
        502,
        "The football data provider is unavailable. Please try again shortly.",
      );
    }
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    for await (const chunk of response.body as any) {
      bytes += chunk.length;
      if (bytes > maxBytes)
        error(
          502,
          "The football data provider response exceeds the size limit.",
        );
      chunks.push(chunk);
    }
    const value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (value === null)
      error(404, "The provider could not find that user or league.");
    if (cached) {
      cacheBytes -= cached.bytes;
      cache.delete(url);
    }
    while (cache.size && (cache.size >= 128 || cacheBytes + bytes > 40 * MiB)) {
      const key = cache.keys().next().value!;
      cacheBytes -= cache.get(key)!.bytes;
      cache.delete(key);
    }
    cache.set(url, { until: Date.now() + ttl, value, bytes });
    cacheBytes += bytes;
    const payload = await pack(value);
    await execute("DELETE FROM football_provider_cache WHERE expires_at<?", [
      Date.now(),
    ]);
    const usage = await rows<any>(
      "SELECT COUNT(*) AS entries,COALESCE(SUM(bytes),0) AS bytes FROM football_provider_cache",
    );
    if (
      Number(usage[0].entries) >= 256 ||
      Number(usage[0].bytes) + payload.length > 64 * MiB
    )
      await execute(
        "DELETE FROM football_provider_cache ORDER BY expires_at LIMIT 32",
      );
    await execute(
      "INSERT INTO football_provider_cache(cache_key,payload,bytes,expires_at) VALUES(?,?,?,?) ON DUPLICATE KEY UPDATE payload=VALUES(payload),bytes=VALUES(bytes),expires_at=VALUES(expires_at)",
      [cacheKey, payload, payload.length, Date.now() + ttl],
    );
    return value;
  })();
  pending.set(url, work);
  try {
    return await work;
  } finally {
    pending.delete(url);
  }
}
const base = "https://api.sleeper.app/v1";
export const sleeper = {
  state: () => providerJSON(base + "/state/nfl", 300000),
  user: (id: string) =>
    providerJSON(
      base +
        "/user/" +
        encodeURIComponent(identifier(id, "Sleeper username or ID")),
      600000,
    ),
  leagues: (id: string, year: string) =>
    providerJSON(
      `${base}/user/${encodeURIComponent(id)}/leagues/nfl/${integer(year, "season", 2000, 2100)}`,
      180000,
    ),
  league: (id: string, resource: string, week?: number) =>
    providerJSON(
      `${base}/league/${identifier(id)}/${resource}${week === undefined ? "" : "/" + integer(week, "week", 1, 18)}`,
    ),
  players: async (): Promise<Data> => {
    const directory = await providerJSON(
      base + "/players/nfl",
      86400000,
      32 * MiB,
    );
    return directory;
  },
  feed: (
    kind: "projections" | "stats",
    year: number,
    week: number,
    positions: string[],
  ) => {
    const query = new URLSearchParams({ season_type: "regular" });
    for (const position of new Set(positions))
      if (["QB", "RB", "WR", "TE", "K", "DEF"].includes(position))
        query.append("position[]", position);
    if (!query.has("position[]")) return Promise.resolve([]);
    return providerJSON(
      `https://api.sleeper.app/${kind}/nfl/${integer(year, "season", 2000, 2100)}/${integer(week, "week", 1, 18)}?${query}`,
      kind === "projections" ? 600000 : 60000,
    );
  },
};
export const activeWeek = (state: Data) =>
  Math.max(1, Math.min(18, Number(state.leg || state.week) || 1));
