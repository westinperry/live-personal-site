import { FootballError } from "./types";
import { randomUUID } from "node:crypto";
import { Readable, Transform } from "node:stream";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";
import { parse } from "csv-parse";
import type { RowDataPacket } from "mysql2/promise";
import { getPool } from "../../db";
import { sleeper } from "./providers";
import {
  canonical,
  integer,
  historyShard,
  MiB,
  type Data,
  type SeasonData,
} from "./types";
import { teamNames } from "./teams";
import {
  importState,
  part,
  savePart,
  saveState,
  saveRawChunk,
  cleanup,
  dataset,
} from "./store";
const ROOT = "https://github.com/nflverse/nflverse-data/releases/download";
export const SOURCES = [
  ["schedules", "schedules", "games.csv.gz"],
  ["rosters", "rosters", "roster_YEAR.csv"],
  ["team_stats", "stats_team", "stats_team_reg_YEAR.csv.gz"],
  ["player_stats", "stats_player", "stats_player_reg_YEAR.csv.gz"],
  ["team_week", "stats_team", "stats_team_week_YEAR.csv.gz"],
  ["player_week", "stats_player", "stats_player_week_YEAR.csv.gz"],
  ["team_post", "stats_team", "stats_team_post_YEAR.csv.gz"],
  ["player_post", "stats_player", "stats_player_post_YEAR.csv.gz"],
];
export const STEPS = [...SOURCES.map((s) => s[0]), "publish", "play_by_play"];
export function normalize(row: Data): Data {
  return Object.fromEntries(
    Object.entries(row).map(([key, value]) => [
      key,
      value === "" || value === "NA" || value === "NaN"
        ? null
        : !/(?:_id|^id$|^gsis$|^espn$|^time$)/.test(key) &&
            /^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(value) &&
            Number.isFinite(Number(value))
          ? Number(value)
          : value,
    ]),
  );
}
export async function readCSV(
  tag: string,
  filename: string,
  consume: (row: Data) => void | Promise<void>,
  optional = false,
  archive?: (chunk: Buffer, index: number) => Promise<void>,
) {
  const signal = AbortSignal.timeout(45000);
  const response = await fetch(`${ROOT}/${tag}/${filename}`, { signal });
  if (optional && response.status === 404) {
    await response.body?.cancel();
    return false;
  }
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new FootballError(
      `nflverse has not made ${filename} available (HTTP ${response.status}). Existing data was preserved.`,
    );
  }
  function limit(max: number) {
    let bytes = 0;
    return new Transform({
      transform(chunk, _encoding, callback) {
        bytes += chunk.length;
        callback(
          bytes > max
            ? new FootballError(
                "nflverse download exceeded its per-file safety limit. No existing information was deleted.",
              )
            : null,
          chunk,
        );
      },
    });
  }
  const temporary = await mkdtemp(join(tmpdir(), "football-import-"));
  let input: Readable;
  try {
    const file = join(temporary, filename);
    await pipeline(
      Readable.fromWeb(response.body as never),
      limit(512 * MiB),
      createWriteStream(file, { mode: 0o600 }),
      { signal },
    );
    if (archive) {
      let index = 0;
      for await (const chunk of createReadStream(file, { highWaterMark: MiB }))
        await archive(chunk as Buffer, index++);
    }
    input = createReadStream(file);
    const parser = parse({
      bom: true,
      columns: (headers: string[]) => {
        if (
          !headers.includes("season") ||
          new Set(headers).size !== headers.length
        )
          throw new FootballError("Invalid nflverse CSV header");
        return headers;
      },
      max_record_size: 128 * 1024,
    });
    const streams = [
      input,
      limit(512 * MiB),
      ...(filename.endsWith(".gz") ? [createGunzip()] : []),
      limit(2048 * MiB),
      parser,
    ];
    const transfer = pipeline(streams, { signal: AbortSignal.timeout(90000) });
    void transfer.catch(() => {});
    try {
      for await (const row of parser) await consume(normalize(row));
      await transfer;
    } catch (cause) {
      parser.destroy();
      await transfer.catch(() => {});
      throw cause;
    }
    return true;
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}
export function kickoff(row: Data): string | null {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(row.gameday || "") ||
    !/^\d{2}:\d{2}$/.test(row.gametime || "")
  )
    return null;
  // Schedule timestamps are Eastern local time; Intl supplies the date's DST offset.
  const naive = Date.parse(`${row.gameday}T${row.gametime}:00Z`);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    timeZoneName: "longOffset",
  }).formatToParts(naive);
  const zone =
    parts.find((p) => p.type === "timeZoneName")?.value.replace("GMT", "") ||
    "+00:00";
  return new Date(`${row.gameday}T${row.gametime}:00${zone}`).toISOString();
}
export function historicalTeamName(team: string, year: number) {
  if (team === "LV" && year < 2020) return "Oakland Raiders";
  if (team === "LAC" && year < 2017) return "San Diego Chargers";
  if (team === "LA" && year < 2016) return "St. Louis Rams";
  if (team === "WAS" && year < 2020) return "Washington Redskins";
  if (team === "WAS" && year < 2022) return "Washington Football Team";
  return teamNames[team] || team;
}
export function buildSeason(
  year: number,
  sources: Record<string, Data[]>,
): SeasonData {
  const games = sources.schedules
    .filter(
      (g) =>
        g.season === year &&
        ["REG", "WC", "DIV", "CON", "SB"].includes(g.game_type),
    )
    .map((g) => ({
      id: g.game_id,
      season: year,
      phase: g.game_type === "REG" ? "REG" : "POST",
      week: g.week,
      home_team: canonical(g.home_team),
      away_team: canonical(g.away_team),
      kickoff_at: kickoff(g),
      details: g,
    }));
  if (!games.length)
    throw new FootballError(
      "No schedule available for this season. Existing data was preserved.",
    );
  const byGame = new Map(games.map((g) => [g.id, g]));
  if (byGame.size !== games.length)
    throw new FootballError("Duplicate game in the source schedule.");
  const roster = new Map<string, Data>();
  for (const r of sources.rosters)
    if ((r.week || 0) >= (roster.get(r.gsis_id || r.player_id)?.week || 0))
      roster.set(r.gsis_id || r.player_id, r);
  const records: Data[] = [],
    seen = new Set<string>();
  let excluded_rows = 0;
  for (const [source, kind, scope, fixedPhase] of [
    ["team_stats", "team", "season", "REG"],
    ["player_stats", "player", "season", "REG"],
    ["team_post", "team", "season", "POST"],
    ["player_post", "player", "season", "POST"],
    ["team_week", "team", "game", ""],
    ["player_week", "player", "game", ""],
  ])
    for (const stats of sources[source] || []) {
      if (Number(stats.season) !== year)
        throw new FootballError("nflverse returned a different season.");
      const team = canonical(stats.team || stats.recent_team),
        entity = kind === "team" ? team : stats.player_id;
      if (!team || !entity) {
        excluded_rows++;
        continue;
      }
      const phase = fixedPhase || stats.season_type;
      if (!["REG", "POST"].includes(phase) || stats.season_type !== phase)
        throw new FootballError("Invalid nflverse season phase.");
      let game: Data | undefined;
      const details: Data = {};
      if (scope === "game") {
        const candidates = games.filter(
          (g) =>
            g.phase === phase &&
            g.week === stats.week &&
            [g.home_team, g.away_team].includes(team),
        );
        game = stats.game_id
          ? byGame.get(stats.game_id)
          : candidates.length === 1
            ? candidates[0]
            : undefined;
        if (!game || !candidates.includes(game as any))
          throw new FootballError(
            "A statistical record could not be linked to its game.",
          );
        details.opponent =
          game.home_team === team ? game.away_team : game.home_team;
        if (
          stats.opponent_team &&
          canonical(stats.opponent_team) !== details.opponent
        )
          throw new FootballError(
            "nflverse opponent does not match the schedule.",
          );
        if (kind === "team") {
          stats.points_for =
            game.details[game.home_team === team ? "home_score" : "away_score"];
          stats.points_against =
            game.details[game.home_team === team ? "away_score" : "home_score"];
        }
      } else if (kind === "player") {
        details.roster = roster.get(entity) || {};
        details.note =
          "Full player season total; team is the most recent team in this period.";
      } else {
        Object.assign(stats, {
          wins: 0,
          losses: 0,
          ties: 0,
          points_for: 0,
          points_against: 0,
        });
        for (const g of games.filter(
          (g) => g.phase === phase && [g.home_team, g.away_team].includes(team),
        )) {
          if (g.details.home_score == null || g.details.away_score == null)
            continue;
          const pf = Number(
              g.details[g.home_team === team ? "home_score" : "away_score"],
            ),
            pa = Number(
              g.details[g.home_team === team ? "away_score" : "home_score"],
            );
          stats[pf > pa ? "wins" : pf < pa ? "losses" : "ties"]++;
          stats.points_for += pf;
          stats.points_against += pa;
        }
      }
      const id = `${kind}:${entity}:${year}:${phase}:${game?.id || "season"}`;
      if (seen.has(id))
        throw new FootballError("Duplicate nflverse stat record.");
      seen.add(id);
      records.push({
        id,
        kind,
        entity_id: entity,
        name:
          kind === "team"
            ? historicalTeamName(team, year)
            : stats.player_display_name || stats.player_name || entity,
        position: stats.position || null,
        team,
        season: year,
        phase,
        scope,
        week: game?.week || null,
        game_id: game?.id || null,
        stats,
        details,
      });
    }
  return { games, records, excluded_rows };
}
export async function syncStep(body: Data): Promise<Data> {
  const db = await getPool().getConnection();
  let locked = false;
  try {
    const [lock] = await db.query<RowDataPacket[]>(
      "SELECT GET_LOCK(CONCAT('football:',LEFT(SHA2(DATABASE(),256),32)),0) AS acquired",
    );
    locked = Number(lock[0].acquired) === 1;
    if (!locked) return { ...(await importState(db)), busy: true };
    let state = await importState(db);
    if (!body.job_id) {
      if (["paused", "failed"].includes(state.status) && body.reset !== true) return state;
      // A bulk setup can resume across page closes without browser storage.
      if (body.mode === "all" && state.mode === "all" &&
          (state.remaining?.length || ["paused", "failed"].includes(state.status))) return state;

      const nfl = await sleeper.state();
      const current = integer(
        nfl.season || nfl.league_season,
        "NFL season",
        2000,
        2100,
      );
      let queue: number[] = [];
      if (body.mode === "all") {
        const [stored] = await db.query<RowDataPacket[]>(
          "SELECT season FROM football_seasons WHERE replay_generation IS NOT NULL AND replay_generation=generation",
        );
        const complete = new Set(stored.map((row) => Number(row.season)));
        queue = Array.from({ length: current - 1999 + 1 }, (_, i) => current - i)
          .filter((season) => !complete.has(season));
      }
      const year = body.mode === "all" ? (queue[0] ?? current)
        : integer(body.mode === "latest" ? current : body.year ?? current, "season", 1999, current);
      const generation = randomUUID();
      await cleanup(db, generation);
      state = {
        job_id: generation,
        year,
        current,
        step: 0,
        status: body.mode === "all" && !queue.length ? "completed" : "paused",
        mode: body.mode === "all" ? "all" : "single",
        remaining: queue.slice(1),
        total: body.mode === "all" ? queue.length : 1,
        position: 1,
        include_plays: body.mode === "all" || body.mode === "latest" || body.include_plays === true,
        records: 0,
        plays: 0,
        warnings: [],
      };
      await saveState(db, state);
      return state;
    }
    if (body.job_id !== state.job_id || body.step !== state.step) return state; // Idempotent retries after a lost response.
    if (state.status === "completed" && state.mode === "all" && state.remaining?.length) {
      const generation = randomUUID();
      await cleanup(db, generation);
      state = {
        ...state, job_id: generation, year: state.remaining[0],
        remaining: state.remaining.slice(1), position: state.position + 1,
        step: 0, status: "paused", records: 0, plays: 0, warnings: [],
      };
      delete state.error;
      await saveState(db, state);
      return state;
    }
    if (!["paused", "failed"].includes(state.status)) return state;
    const year = state.year,
      generation = state.job_id;
    const step = Number(state.step);
    try {
      if (step < SOURCES.length) {
        const [name, tag, pattern] = SOURCES[step];
        const data: Data[] = [];
        let size = 0;
        await db.execute(
          "DELETE FROM football_sources WHERE season=? AND generation=? AND name=?",
          [year, generation, name],
        );
        const exists = await readCSV(
          tag,
          pattern.replace("YEAR", String(year)),
          (row) => {
            if (Number(row.season) !== year) return;
            size += Buffer.byteLength(JSON.stringify(row));
            if (size > 96 * MiB)
              throw new FootballError(
                "Source exceeds the per-step memory budget. The complete raw source has been preserved.",
              );
            data.push(row);
          },
          name.endsWith("_post"),
          (chunk, index) =>
            saveRawChunk(db, year, generation, name, index, chunk),
        );
        if (!exists) {
          const prior: Data[] = await dataset(year, name);
          data.push(...prior);
          await db.execute(
            `INSERT INTO football_sources(season,generation,name,chunk,payload,bytes)
            SELECT r.season,?,r.name,r.chunk,r.payload,r.bytes FROM football_sources r JOIN football_seasons s ON s.season=r.season AND s.generation=r.generation WHERE r.season=? AND r.name=?`,
            [generation, year, name],
          );
          state.warnings = [
            ...new Set([
              ...state.warnings,
              "Postseason source is not available; any previously imported postseason data was retained.",
            ]),
          ];
        }
        if (exists && !data.length && !name.endsWith("_post"))
          throw new FootballError(
            "The source contains no records for this season. Previously published data was preserved.",
          );
        await savePart(db, year, generation, name, data);
      } else if (step === SOURCES.length) {
        const sources: Record<string, Data[]> = {};
        for (const [name] of SOURCES)
          sources[name] = await part(db, year, generation, name);
        const core = buildSeason(year, sources);
        await db.beginTransaction();
        await savePart(db, year, generation, "core", core);
        await savePart(db, year, generation, "games", core.games);
        const coverage = new Map<string, Data>(),
          directory = new Map<string, Data>(),
          histories = new Map<string, Data[]>();
        for (const r of core.records) {
          const key = `${r.phase}:${r.scope}`,
            group = coverage.get(key) || {
              season: year,
              phase: r.phase,
              scope: r.scope,
              records: 0,
              latest_week: null,
            };
          group.records++;
          if (r.week)
            group.latest_week = Math.max(group.latest_week || 0, r.week);
          coverage.set(key, group);
          const name = historyShard(r.entity_id),
            bucket = histories.get(name) || [];
          bucket.push(r);
          histories.set(name, bucket);
          if (r.scope === "season")
            directory.set(r.entity_id, {
              entity_id: r.entity_id,
              kind: r.kind,
              name: r.name,
              team: r.team,
              position: r.position,
              sleeper_id: r.details.roster?.sleeper_id || null,
            });
        }
        await savePart(db, year, generation, "catalog", {
          coverage: [...coverage.values()],
          excluded_rows: core.excluded_rows,
        });
        await savePart(db, year, generation, "directory", [
          ...directory.values(),
        ]);
        for (const [name, records] of histories)
          await savePart(db, year, generation, name, records);
        await db.execute(
          "INSERT INTO football_seasons(season,generation) VALUES (?,?) ON DUPLICATE KEY UPDATE generation=VALUES(generation),updated_at=CURRENT_TIMESTAMP",
          [year, generation],
        );
        state.records = core.records.length;
      } else {
        const core = (await part(
          db,
          year,
          generation,
          "core",
        )) as unknown as SeasonData;
        const games = new Map(core.games.map((g) => [g.id, g]));
        const buckets = new Map<string, Data[]>(),
          completedGames = new Set<string>();
        let currentGame = "",
          plays: Data[] = [],
          count = 0;
        async function flush() {
          if (!currentGame) return;
          await savePart(db, year, generation, `plays_${currentGame}`, plays);
          const game = games.get(currentGame)!;
          const name = `plays_${game.phase}_${game.week}`;
          const bucket = buckets.get(name) || [];
          buckets.set(name, bucket);
          bucket.push({ game_id: currentGame, plays: plays.length });
          completedGames.add(currentGame);
          plays = [];
        }
        await db.execute(
          "DELETE FROM football_sources WHERE season=? AND generation=? AND name=?",
          [year, generation, "play_by_play"],
        );
        await readCSV(
          "pbp",
          `play_by_play_${year}.csv.gz`,
          async (row) => {
            if (row.season_type === "PRE") return;
            const game = games.get(row.game_id);
            if (
              !game ||
              row.season !== year ||
              row.week !== game.week ||
              row.season_type !== game.phase
            )
              throw new FootballError(
                "Play-by-play does not match the imported schedule. Refresh statistics first.",
              );
            if (row.game_id !== currentGame) {
              await flush();
              if (completedGames.has(row.game_id))
                throw new FootballError(
                  "Source events are not grouped by game. The complete raw source was saved, but indexing needs adjustment.",
                );
              currentGame = row.game_id;
            }
            const playId = integer(row.play_id, "play ID", 0, 1000000);
            if (plays.some((p) => p.play_id === playId))
              throw new FootballError("Duplicate play-by-play event.");
            if (plays.length >= 2000)
              throw new FootballError(
                "Game exceeds the replay event limit. Raw information was preserved.",
              );
            plays.push({
              game_id: row.game_id,
              play_id: playId,
              sequence: plays.length + 1,
              details: row,
            });
            count++;
          },
          false,
          (chunk, index) =>
            saveRawChunk(db, year, generation, "play_by_play", index, chunk),
        );
        await flush();
        if (!count)
          throw new FootballError(
            "No published play-by-play available yet. Statistics remain available.",
          );
        for (const [name, data] of buckets)
          await savePart(db, year, generation, name, data);
        await db.beginTransaction();
        await db.execute(
          "UPDATE football_seasons SET replay_generation=? WHERE season=?",
          [generation, year],
        );
        state.plays = count;
      }
      state.step++;
      state.error = null;
      state.status =
        state.step >= (state.include_plays ? STEPS.length : STEPS.length - 1)
          ? "completed"
          : "paused";
      state.next = STEPS[state.step] || null;
      await saveState(db, state);
      await db.commit();
    } catch (cause) {
      await db.rollback();
      // A COMMIT response can be lost after MySQL accepted it. Read the durable
      // checkpoint before marking the step failed or attempting it again.
      const persisted = await importState(db);
      if (persisted.job_id === generation && Number(persisted.step) > step) {
        state = persisted;
      } else {
        state.step = step;
        state.next = STEPS[step];
        state.status = "failed";
        state.error =
          cause instanceof FootballError
            ? cause.message
            : "Import could not finish. Retry this step; previously published data is preserved.";
        if (
          cause instanceof Error &&
          /abort|timeout/i.test(cause.name + cause.message)
        )
          state.error =
            "The source download timed out. Retry this step; previously published data is preserved.";
        await saveState(db, state);
      }
    }
    if (state.status === "completed") {
      // Cleanup is optional after publication. A cleanup failure must not turn a
      // committed import into a failed step that overwrites its active snapshot.
      await cleanup(db, generation).catch(() =>
        console.warn("Football revision cleanup deferred"),
      );
    }
    return state;
  } finally {
    if (locked)
      await db
        .query(
          "SELECT RELEASE_LOCK(CONCAT('football:',LEFT(SHA2(DATABASE(),256),32)))",
        )
        .catch(() => {});
    db.release();
  }
}
