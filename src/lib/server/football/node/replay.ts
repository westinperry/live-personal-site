import { FootballError } from "./types";
import { allData, dataset } from "./store";
import { canonical, identifier, integer, number, type Data } from "./types";
export const METRICS = [
  "completions",
  "attempts",
  "passing_yards",
  "passing_tds",
  "interceptions",
  "sacks",
  "carries",
  "rushing_yards",
  "rushing_tds",
  "targets",
  "receptions",
  "receiving_yards",
  "receiving_tds",
];
export function buildReplay(info: Data, rows: Data[], identities: Data[] = []) {
  const home = canonical(info.home_team),
    away = canonical(info.away_team),
    scores: Data = { [home]: null, [away]: null },
    players = new Map<string, Data>();
  function player(team: string, id: string, name?: string, position?: string) {
    team = canonical(team);
    if (!id || ![home, away].includes(team)) return null;
    const key = `${team}:${id}`;
    if (!players.has(key))
      players.set(key, {
        key,
        id,
        team,
        name: name || id,
        position: position || null,
      });
    return key;
  }
  for (const r of identities) player(r.team, r.entity_id, r.name, r.position);
  const plays = rows.map((row) => {
    const p = row.details,
      offense = canonical(p.posteam),
      defense = canonical(p.defteam),
      changes: Data = {},
      notes: string[] = [];
    const flag = (key: string) => Number(p[key]) === 1;
    function add(role: string, stats: Data) {
      const key = player(
        offense,
        p[role + "_player_id"],
        p[role + "_player_name"],
      );
      if (key) {
        changes[key] ||= {};
        for (const [metric, value] of Object.entries(stats))
          if (value) changes[key][metric] = (changes[key][metric] || 0) + value;
      }
    }
    function credit(key: string) {
      if (number(p[key]) === null)
        notes.push(
          `Missing ${key.replaceAll("_", " ")} credit; not estimated from play gain.`,
        );
      return number(p[key]) || 0;
    }
    const counts = p.play_type !== "no_play" && !flag("two_point_attempt");
    if (counts) {
      if (flag("sack")) add("passer", { sacks: 1 });
      else if (flag("pass_attempt")) {
        add("passer", {
          attempts: 1,
          completions: +flag("complete_pass"),
          passing_yards: flag("complete_pass") ? credit("passing_yards") : 0,
          passing_tds: +flag("pass_touchdown"),
          interceptions: +flag("interception"),
        });
        add("receiver", {
          targets: 1,
          receptions: +flag("complete_pass"),
          receiving_yards: flag("complete_pass")
            ? credit("receiving_yards")
            : 0,
        });
        if (flag("lateral_reception"))
          add("lateral_receiver", {
            receiving_yards: credit("lateral_receiving_yards"),
          });
        if (flag("pass_touchdown"))
          add(
            p.td_player_id
              ? "td"
              : flag("lateral_reception")
                ? "lateral_receiver"
                : "receiver",
            { receiving_tds: 1 },
          );
      }
      if (flag("rush_attempt") && !flag("sack")) {
        add("rusher", { carries: 1, rushing_yards: credit("rushing_yards") });
        if (flag("lateral_rush"))
          add("lateral_rusher", {
            rushing_yards: credit("lateral_rushing_yards"),
          });
        if (flag("rush_touchdown"))
          add(
            p.td_player_id
              ? "td"
              : flag("lateral_rush")
                ? "lateral_rusher"
                : "rusher",
            { rushing_tds: 1 },
          );
      }
    } else
      notes.push(
        "No standard offensive stats added (no-play event or two-point try).",
      );
    if (flag("lateral_reception") || flag("lateral_rush"))
      notes.push(
        "Uses published lateral credits; multi-lateral plays may lack intermediate player credits.",
      );
    for (const [team, key] of [
      [home, "total_home_score"],
      [away, "total_away_score"],
      [offense, "posteam_score_post"],
      [defense, "defteam_score_post"],
    ])
      if (team in scores && number(p[key]) !== null) scores[team] = p[key];
    const yard = number(p.yardline_100),
      start =
        yard !== null &&
        yard >= 0 &&
        yard <= 100 &&
        [home, away].includes(offense)
          ? 100 - yard
          : null;
    const distance = number(p.ydstogo),
      gain = number(p.yards_gained);
    const simple =
      counts &&
      ["pass", "run", "qb_kneel", "qb_spike"].includes(p.play_type) &&
      !["penalty", "interception", "fumble"].some(flag);
    return {
      play_id: row.play_id,
      sequence: row.sequence,
      description: p.desc || "No description available",
      type: p.play_type || "event",
      quarter: p.qtr,
      clock: p.time,
      offense,
      defense,
      down: p.down,
      distance,
      scores: { ...scores },
      gain,
      air_yards: number(p.air_yards),
      yards_after_catch: number(p.yards_after_catch),
      penalty: flag("penalty") ? p.penalty_type : null,
      penalty_yards: flag("penalty") ? number(p.penalty_yards) : null,
      turnover: flag("interception") || flag("fumble_lost"),
      touchdown: flag("touchdown"),
      changes,
      notes,
      field: {
        start,
        first_down:
          start !== null && distance !== null
            ? Math.min(100, start + distance)
            : null,
        end:
          start !== null && gain !== null && simple
            ? Math.max(0, Math.min(100, start + gain))
            : null,
      },
    };
  });
  const { details, ...game } = info;
  return {
    game,
    players: [...players.values()].sort(
      (a, b) => a.team.localeCompare(b.team) || a.name.localeCompare(b.name),
    ),
    metrics: METRICS,
    plays,
    notes: [
      "Offensive totals are reconstructed from source events, not the final box score.",
      "The field is a schematic, not player tracking. No-play events are included.",
    ],
  };
}
export async function replay(path: string, q: URLSearchParams) {
  const yearHint =
    Number((q.get("game_id") || "").slice(0, 4)) || Number(q.get("season"));
  const data =
    path === "replay/catalog"
      ? { games: [], records: [] }
      : {
          games: (await dataset(yearHint, "games")) as Data[],
          records: [] as Data[],
        };
  if (path === "replay/game") {
    const id = identifier(q.get("game_id"), "game ID"),
      game = data.games.find((g) => g.id === id);
    if (!game) return null;
    const plays = (await dataset(game.season, `plays_${id}`)) as Data[];
    if (!plays.length) return null;
    if (plays.length > 2000)
      throw new FootballError("Game exceeds the 2,000-event replay limit.");
    return buildReplay(
      game,
      plays,
      data.records.filter(
        (r) =>
          r.game_id === id &&
          r.kind === "player" &&
          ["QB", "RB", "FB", "WR", "TE"].includes(r.position),
      ),
    );
  }
  if (path === "replay/catalog") {
    const periods = new Map<string, Data>();
    // Read just the small dataset index; avoid inflating every week's replay.
    const { rows } = await import("../../db");
    const available = await rows<any>(
      `SELECT d.season,d.name FROM football_datasets d JOIN football_seasons s ON s.season=d.season AND s.replay_generation=d.generation WHERE d.name REGEXP '^plays_(REG|POST)_[0-9]+$'`,
    );
    for (const item of available) {
      const [, phase, w] = item.name.split("_"),
        week = Number(w);
      periods.set(`${item.season}:${phase}:${week}`, {
        season: item.season,
        phase,
        week,
        games: (await dataset(item.season, item.name)).length,
      });
    }
    return {
      periods: [...periods.values()].sort(
        (a, b) => b.season - a.season || a.week - b.week,
      ),
    };
  }
  const year = integer(q.get("season"), "season", 1999, 2100),
    week = integer(q.get("week"), "week", 1, 25),
    phase = q.get("phase") || "REG";
  if (!["REG", "POST"].includes(phase))
    throw new FootballError("Invalid phase");
  const plays: Data[] = await dataset(year, `plays_${phase}_${week}`),
    counts = new Map<string, number>();
  for (const p of plays) counts.set(p.game_id, p.plays);
  return {
    games: data.games
      .filter(
        (g) =>
          g.season === year &&
          g.phase === phase &&
          g.week === week &&
          counts.has(g.id),
      )
      .map((g) => ({
        id: g.id,
        home_team: g.home_team,
        away_team: g.away_team,
        kickoff_at: g.kickoff_at,
        gameday: g.details.gameday,
        plays: counts.get(g.id),
      })),
  };
}
