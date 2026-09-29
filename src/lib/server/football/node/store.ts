import { FootballError } from "./types";
import { gzip, gunzip } from "node:zlib";
import { promisify } from "node:util";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { getPool, rows } from "../../db";
import { integer, MiB, type Data, type SeasonData } from "./types";
const zip = promisify(gzip),
  unzip = promisify(gunzip);
export const EMPTY: SeasonData = { games: [], records: [], excluded_rows: 0 };
export async function pack(data: unknown, limit = 128 * MiB) {
  const json = JSON.stringify(data);
  if (Buffer.byteLength(json) > limit)
    throw new FootballError(
      "This import step exceeds the memory budget. Existing information was preserved; split the dataset before retrying.",
    );
  const buffer = await zip(json);
  if (buffer.length > 8 * MiB)
    throw new FootballError(
      "This compressed dataset exceeds the per-row limit. Existing information was preserved.",
    );
  return buffer;
}
export async function unpack(payload: Buffer) {
  return JSON.parse(
    (await unzip(payload, { maxOutputLength: 128 * MiB })).toString("utf8"),
  );
}
export async function seasons(): Promise<Data[]> {
  return rows(
    "SELECT season,generation,replay_generation,updated_at FROM football_seasons ORDER BY season",
  );
}
export async function dataset(season: number, name = "core"): Promise<any> {
  const result = await rows<RowDataPacket>(
    `SELECT d.payload FROM football_datasets d JOIN football_seasons s
    ON s.season=d.season AND d.generation=CASE WHEN d.name LIKE 'plays_%' THEN s.replay_generation ELSE s.generation END
    WHERE d.season=? AND d.name=?`,
    [season, name],
  );
  return result[0] ? unpack(result[0].payload) : name === "core" ? EMPTY : [];
}
export async function allData(
  minSeason = 1920,
  maxSeason = 2100,
): Promise<SeasonData> {
  const result: SeasonData = { games: [], records: [], excluded_rows: 0 };
  let bytes = 0;
  for (const { season } of (await seasons()).filter(
    (s) => s.season >= minSeason && s.season <= maxSeason,
  )) {
    const data = (await dataset(season)) as SeasonData;
    bytes += Buffer.byteLength(JSON.stringify(data));
    if (bytes > 128 * MiB)
      throw new FootballError(
        "This request spans too much history. Select a smaller season range; all imported seasons remain stored.",
      );
    result.games.push(...data.games);
    result.records.push(...data.records);
    result.excluded_rows += data.excluded_rows;
  }
  return result;
}
export async function part(
  db: PoolConnection,
  year: number,
  generation: string,
  name: string,
): Promise<any> {
  const [result] = await db.execute<RowDataPacket[]>(
    "SELECT payload FROM football_datasets WHERE season=? AND generation=? AND name=?",
    [year, generation, name],
  );
  return result[0] ? unpack(result[0].payload) : [];
}
export async function storageUsage(db: PoolConnection) {
  const [result] = await db.query<RowDataPacket[]>(
    `SELECT (SELECT COALESCE(SUM(bytes),0) FROM football_datasets)+(SELECT COALESCE(SUM(bytes),0) FROM football_sources) AS bytes`,
  );
  return Number(result[0].bytes);
}
export async function storageBudget(db: PoolConnection, extra: number) {
  const budget =
    integer(
      process.env.FOOTBALL_STORAGE_MB || 2048,
      "football storage budget",
      128,
      2560,
    ) * MiB;
  if ((await storageUsage(db)) + extra > budget)
    throw new FootballError(
      "Football reached its database storage budget. Import paused without deleting history. Increase the configured budget only within your database allowance.",
    );
}
export async function savePart(
  db: PoolConnection,
  year: number,
  generation: string,
  name: string,
  data: unknown,
) {
  const payload = await pack(data);
  await storageBudget(db, payload.length);
  await db.execute(
    `INSERT INTO football_datasets(season,generation,name,payload,bytes) VALUES (?,?,?,?,?)
    ON DUPLICATE KEY UPDATE payload=VALUES(payload),bytes=VALUES(bytes)`,
    [year, generation, name, payload, payload.length],
  );
}
export async function saveRawChunk(
  db: PoolConnection,
  year: number,
  generation: string,
  name: string,
  chunk: number,
  payload: Buffer,
) {
  await storageBudget(db, payload.length);
  await db.execute(
    `INSERT INTO football_sources(season,generation,name,chunk,payload,bytes) VALUES (?,?,?,?,?,?)
    ON DUPLICATE KEY UPDATE payload=VALUES(payload),bytes=VALUES(bytes)`,
    [year, generation, name, chunk, payload, payload.length],
  );
}
export async function cleanup(db: PoolConnection, keep: string) {
  // Replace obsolete revisions, never delete a season. Both active stats and replay remain pinned.
  for (const table of ["football_datasets", "football_sources"])
    await db.execute(
      `DELETE d FROM ${table} d LEFT JOIN football_seasons s
    ON s.season=d.season AND (s.generation=d.generation OR s.replay_generation=d.generation)
    WHERE s.season IS NULL AND d.generation<>?`,
      [keep],
    );
}
export async function importState(db?: PoolConnection): Promise<Data> {
  const [result] = await (db ?? getPool()).query<RowDataPacket[]>(
    "SELECT state FROM football_import WHERE id=1",
  );
  return result[0]
    ? typeof result[0].state === "string"
      ? JSON.parse(result[0].state)
      : result[0].state
    : { status: "idle" };
}
export async function saveState(db: PoolConnection, state: Data) {
  await db.execute(
    "INSERT INTO football_import(id,state) VALUES (1,?) ON DUPLICATE KEY UPDATE state=VALUES(state)",
    [JSON.stringify(state)],
  );
}
