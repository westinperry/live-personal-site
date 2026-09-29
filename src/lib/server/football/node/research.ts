import { FootballError } from "./types";
import { allData, dataset, seasons } from "./store";
import {
  integer,
  canonical,
  historyShard,
  type Data,
  type SeasonData,
} from "./types";
export async function catalog() {
  const coverage: Data[] = [];
  let excluded_rows = 0;
  const available = await seasons();
  for (const { season } of available) {
    const summary = await dataset(season, "catalog");
    coverage.push(...(summary.coverage || []));
    excluded_rows += summary.excluded_rows || 0;
  }
  return {
    coverage: coverage.sort((a, b) => b.season - a.season),
    updated_at:
      available
        .map((s) => new Date(s.updated_at).toISOString())
        .sort()
        .at(-1) || null,
    excluded_rows,
  };
}

export function publicGame(g: Data) {
  return {
    id: g.id,
    week: g.week,
    home: g.home_team,
    away: g.away_team,
    kickoff_at: g.kickoff_at,
    date: g.details.gameday,
    gameday: g.details.gameday,
    weekday: g.details.weekday,
    gametime: g.details.gametime,
    home_score: g.details.home_score,
    away_score: g.details.away_score,
  };
}
export async function research(path: string, q: URLSearchParams) {
  if (path === "catalog") return catalog();
  if (path === "record") {
    const id = q.get("id") || "";
    if (id.length > 200) throw new FootballError("Invalid record ID");
    const match = id.match(/:(\d{4}):(REG|POST):/);
    const entity = match ? id.slice(id.indexOf(":") + 1, match.index) : "";
    const data = match
      ? {
          games: await dataset(Number(match[1]), "games"),
          records: await dataset(Number(match[1]), historyShard(entity)),
        }
      : { games: [], records: [] };
    const record = data.records.find((r: Data) => r.id === id);
    return record
      ? {
          ...record,
          details: {
            ...record.details,
            game: data.games.find((g: Data) => g.id === record.game_id)
              ?.details,
          },
        }
      : null;
  }
  const year = integer(q.get("year"), "season", 1920, 2100),
    phase = q.get("phase") || "REG";
  if (!["REG", "POST"].includes(phase))
    throw new FootballError("Invalid phase");
  const data: SeasonData = await dataset(year);
  if (path === "periods") {
    const gameIds = new Set(data.records.map((r) => r.game_id));
    const games = data.games
      .filter((g) => g.phase === phase && gameIds.has(g.id))
      .map(publicGame);
    return {
      weeks: [...new Set(games.map((g) => g.week))].sort((a, b) => a - b),
      games,
    };
  }
  const kind = q.get("kind") || "player",
    mode = q.get("mode") || "season",
    query = (q.get("q") || "").toLowerCase();
  if (
    !["team", "player"].includes(kind) ||
    !["season", "week", "game"].includes(mode) ||
    query.length > 100
  )
    throw new FootballError("Invalid search");
  const offset = integer(q.get("offset") || 0, "offset", 0, 100000);
  const week = mode === "week" ? integer(q.get("week"), "week", 1, 25) : null;
  if (mode === "game" && !q.get("game"))
    throw new FootballError("Select a game");
  const results = data.records
    .filter(
      (r) =>
        r.phase === phase &&
        r.kind === kind &&
        r.scope === (mode === "season" ? "season" : "game") &&
        (mode !== "week" || r.week === week) &&
        (mode !== "game" || r.game_id === q.get("game")) &&
        `${r.name} ${r.team}`.toLowerCase().includes(query),
    )
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return {
    total: results.length,
    offset,
    results: results
      .slice(offset, offset + 30)
      .map(({ stats, details, ...r }) => r),
  };
}
export async function playerHistory(id: string) {
  const records: Data[] = [],
    gameMap = new Map<string, Data>();
  let entity = id;
  for (const { season } of (await seasons()).reverse()) {
    const directory: Data[] = await dataset(season, "directory");
    const mapped = directory.find((r) => String(r.sleeper_id) === id);
    if (mapped) entity = mapped.entity_id;
    const history: Data[] = await dataset(season, historyShard(entity));
    records.push(...history.filter((r) => r.entity_id === entity));
    for (const g of await dataset(season, "games")) gameMap.set(g.id, g);
  }
  records.sort((a, b) => a.season - b.season || (a.week || 0) - (b.week || 0));
  if (!records.length) return null;
  const latest = records.at(-1)!;
  const excluded = new Set(["season", "week"]);
  const entries = records.map((r) => ({
    scope: r.scope,
    season: r.season,
    phase: r.phase,
    team: r.team,
    stats: Object.fromEntries(
      Object.entries(r.stats).filter(
        ([k, v]) => typeof v === "number" && !excluded.has(k),
      ),
    ),
    ...(r.scope === "game"
      ? {
          week: r.week,
          game_id: r.game_id,
          opponent: r.details.opponent,
          ...Object.fromEntries(
            Object.entries(gameMap.get(r.game_id)?.details || {}).filter(
              ([k]) => ["gameday", "weekday", "gametime"].includes(k),
            ),
          ),
        }
      : {}),
  }));
  return {
    sleeper_id: id,
    entity_id: latest.entity_id,
    kind: latest.kind,
    name: latest.name,
    position: latest.position || (latest.kind === "team" ? "DEF" : null),
    current_team: latest.team,
    seasons: entries.filter((r) => r.scope === "season"),
    weeks: entries.filter((r) => r.scope === "game"),
  };
}
export async function playerSearch(query: string) {
  if (query.length > 60) throw new FootballError("Invalid player search");
  if (query.trim().length < 2) return { results: [] };
  const players = new Map<string, Data>();
  for (const { season } of await seasons()) {
    const directory: Data[] = await dataset(season, "directory");
    for (const r of directory.filter((r) => r.kind === "player")) {
      players.set(r.entity_id, {
        player_id: r.entity_id,
        name: r.name,
        position: r.position,
        team: r.team,
        first_season: players.get(r.entity_id)?.first_season || season,
        latest_season: season,
      });
    }
  }
  return {
    results: [...players.values()]
      .filter((r) =>
        `${r.name} ${r.team}`.toLowerCase().includes(query.toLowerCase()),
      )
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, 12),
  };
}
export async function fantasyContext(
  season: number,
  week: number,
  ids: string[],
) {
  const data: SeasonData = await dataset(season),
    wanted = new Set(ids),
    players: Data = {};
  for (const id of ids)
    players[id] = {
      season_stats: {},
      week_stats: {},
      game: null,
      mapped: false,
    };
  const entityIds = new Map<string, string>();
  for (const r of data.records.filter(
    (r) => r.phase === "REG" && r.scope === "season",
  )) {
    const id =
      r.kind === "team"
        ? r.entity_id
        : String(r.details.roster?.sleeper_id || "");
    if (!wanted.has(id)) continue;
    entityIds.set(r.entity_id, id);
    Object.assign(players[id], {
      name: r.name,
      position: r.position || "DEF",
      team: r.team,
      season_stats: r.stats,
      mapped: true,
    });
  }
  for (const r of data.records.filter(
    (r) => r.phase === "REG" && r.scope === "game" && r.week === week,
  )) {
    const id = entityIds.get(r.entity_id);
    if (id) players[id].week_stats = r.stats;
  }
  const games = data.games
    .filter((g) => g.phase === "REG" && g.week === week)
    .map(publicGame);
  for (const player of Object.values(players) as Data[])
    player.game =
      games.find((g) => [g.home, g.away].includes(canonical(player.team))) ||
      null;
  return { players, games };
}
