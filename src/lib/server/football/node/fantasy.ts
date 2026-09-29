import { FootballError } from "./types";
import { sleeper, activeWeek } from "./providers";
import { fantasyContext, playerHistory, playerSearch } from "./research";
import { integer, identifier, number, round, type Data } from "./types";
export const ALGORITHM = {
  id: "sleeper_weekly",
  name: "Sleeper weekly projection",
  description:
    "Sleeper's weekly projected stats scored with this league's scoring settings.",
  positions: [],
  source: "sleeper",
};
const LINEUP = [
  "QB",
  "RB",
  "RB",
  "WR",
  "WR",
  "TE",
  "FLEX",
  "FLEX",
  "K",
  "DEF",
  "BN",
  "BN",
  "BN",
  "BN",
  "BN",
];
function player(id: string, directory: Data): Data {
  const p = directory[id] || {},
    position = p.position || (/^[A-Z]+$/.test(id) ? "DEF" : null);
  return {
    player_id: id,
    name:
      p.full_name ||
      [p.first_name, p.last_name].filter(Boolean).join(" ") ||
      id,
    position,
    team: p.team || (position === "DEF" ? id : null),
    status: p.status || null,
    injury_status: p.injury_status || null,
  };
}
export function candidates(
  profile: Data,
  rosters: Data[],
  matchups: Data[],
  directory: Data,
  lineup: string[] = LINEUP,
) {
  const mine = rosters.find(
    (r) =>
      String(r.owner_id) === String(profile.user_id) ||
      (r.co_owners || []).map(String).includes(String(profile.user_id)),
  );
  const myMatchup = matchups.find(
    (m) => String(m.roster_id) === String(mine?.roster_id),
  );
  const opponentMatchup = matchups.find(
    (m) =>
      myMatchup?.matchup_id != null &&
      m.matchup_id === myMatchup.matchup_id &&
      m.roster_id !== myMatchup.roster_id,
  );
  const opponent = rosters.find(
    (r) => r.roster_id === opponentMatchup?.roster_id,
  );
  const values = (
    entry: Data | undefined,
    roster: Data | undefined,
    field: string,
  ): string[] => (entry?.[field] ?? roster?.[field] ?? []).map(String);
  const result: Data[] = [];
  function addRoster(
    roster: Data | undefined,
    entry: Data | undefined,
    other: boolean,
  ) {
    const ids = values(entry, roster, "players"),
      starters = values(entry, roster, "starters"),
      slots = lineup.filter((s) => s !== "BN"),
      counts: Data = {};
    const bench = ids.filter((id) => !starters.includes(id));
    for (const id of ids) {
      if (id === "0") continue;
      const index = starters.indexOf(id),
        slot =
          index >= 0 ? slots[index] || directory[id]?.position || "FLEX" : "BN";
      const slotIndex =
        index >= 0
          ? slots.slice(0, index + 1).filter((s) => s === slot).length
          : bench.indexOf(id) + 1;
      counts[slot] = (counts[slot] || 0) + 1;
      result.push({
        ...player(id, directory),
        source: other ? "opponent" : index >= 0 ? "starter" : "bench",
        lineup_slot: slot,
        lineup_slot_index: slotIndex,
        lineup_slot_count:
          slot === "BN"
            ? Math.max(lineup.filter((s) => s === "BN").length, bench.length)
            : slots.filter((s) => s === slot).length,
        lineup_order: index >= 0 ? index : slots.length + bench.indexOf(id),
      });
    }
  }
  addRoster(mine, myMatchup, false);
  addRoster(opponent, opponentMatchup, true);
  const rostered = new Set(
    rosters.flatMap((r) =>
      values(
        matchups.find((m) => m.roster_id === r.roster_id),
        r,
        "players",
      ),
    ),
  );
  for (const [id, p] of Object.entries(directory) as [string, Data][]) {
    const candidate = player(id, directory);
    if (
      rostered.has(id) ||
      p.active === false ||
      !["QB", "RB", "WR", "TE", "K", "DEF"].includes(candidate.position) ||
      !candidate.team
    )
      continue;
    result.push({ ...candidate, source: "available" });
  }
  const order: Data = { starter: 0, bench: 1, opponent: 2, available: 3 };
  return result.sort(
    (a, b) =>
      order[a.source] - order[b.source] ||
      (a.lineup_order ?? 999) - (b.lineup_order ?? 999) ||
      a.name.localeCompare(b.name),
  );
}
export function project(
  player: Data,
  projection: Data | undefined,
  settings: Data,
): Data {
  const result: Data = {
    ...player,
    opponent: projection?.opponent || null,
    sample_size: projection ? 1 : 0,
    eligible: false,
    value: null,
    components: [],
    source: "sleeper",
  };
  const stats = projection?.stats || {};
  if (!Object.keys(stats).length)
    return {
      ...result,
      reason:
        "Sleeper has not published a projection for this player and week.",
    };
  const components: Data[] = [];
  for (const [key, weight] of Object.entries(settings)) {
    const stat = number(stats[key]),
      multiplier = number(weight);
    if (stat == null || multiplier == null || !stat || !multiplier) continue;
    components.push({
      key,
      label: key.replaceAll("_", " "),
      average: round(stat, 3),
      multiplier,
      contribution: round(stat * multiplier, 3),
    });
  }
  if (!components.length) {
    const rec = Number(settings.rec) || 0,
      key = rec >= 0.75 ? "pts_ppr" : rec >= 0.25 ? "pts_half_ppr" : "pts_std";
    const value = number(stats[key]);
    if (value === null)
      return {
        ...result,
        reason:
          "Sleeper returned projected stats but no compatible fantasy score.",
      };
    components.push({
      key,
      label: "Sleeper fantasy projection",
      average: value,
      multiplier: 1,
      contribution: value,
    });
  }
  components.sort(
    (a, b) => Math.abs(b.contribution) - Math.abs(a.contribution),
  );
  return {
    ...result,
    eligible: true,
    value: round(components.reduce((s, c) => s + c.contribution, 0)),
    components,
    reason: null,
    updated_at: projection?.updated_at || projection?.last_modified || null,
  };
}
export function actualPoints(
  matchups: Data[],
  ids: string[],
  stats: Data[] = [],
  scoring: Data = {},
) {
  const result: Data = {},
    wanted = new Set(ids);
  for (const matchup of matchups) {
    for (const [id, value] of Object.entries(matchup.players_points || {}))
      if (wanted.has(id) && number(value) !== null)
        result[id] = round(value as number);
    for (const [index, id] of (matchup.starters || []).entries())
      if (
        wanted.has(String(id)) &&
        result[id] === undefined &&
        number(matchup.starters_points?.[index]) !== null
      )
        result[id] = round(matchup.starters_points[index]);
  }
  for (const row of stats) {
    const id = String(row.player_id),
      values = row.stats || {};
    if (
      !wanted.has(id) ||
      result[id] !== undefined ||
      !Object.keys(scoring).length
    )
      continue;
    if (
      !(Number(values.gms_active) > 0) &&
      ![...Object.keys(scoring), "pts_ppr", "pts_half_ppr", "pts_std"].some(
        (k) => number(values[k]) !== null,
      )
    )
      continue;
    result[id] = round(
      Object.entries(scoring).reduce(
        (sum, [key, weight]) =>
          sum + (number(weight) || 0) * (number(values[key]) || 0),
        0,
      ),
    );
  }
  return result;
}
async function allowedLeague(user: Data, id: string) {
  if (!/^\d{1,32}$/.test(id)) throw new FootballError("Invalid league ID");
  if (!user.sleeper_user_id)
    throw new FootballError("Connect a Sleeper account first");
  const state = await sleeper.state();
  const leagues: Data[] = await sleeper.leagues(
    user.sleeper_user_id,
    String(state.league_season),
  );
  const league = leagues.find((l) => String(l.league_id) === id);
  if (!league)
    throw new FootballError("That league is not in your active Sleeper season");
  return { state, league, profile: await sleeper.user(user.sleeper_user_id) };
}
async function playerPayload(
  rosters: Data[],
  matchups: Data[],
  directory: Data,
  season: number,
  week: number,
) {
  const ids = [
    ...new Set<string>(
      [
        ...rosters.flatMap((r) => r.players || []),
        ...matchups.flatMap((m) => m.players || m.starters || []),
      ].map(String),
    ),
  ];
  const nflverse = await fantasyContext(season, week, ids),
    players: Data = {};
  for (const id of ids) {
    const p = player(id, directory),
      local = nflverse.players[id];
    local.game ||=
      nflverse.games.find((g) => [g.home, g.away].includes(p.team)) || null;
    players[id] = { ...p, nflverse: local };
  }
  return { players, nflverse };
}
export async function fantasy(
  path: string,
  q: URLSearchParams,
  body: Data,
  user: Data,
) {
  if (path === "fantasy/connect") {
    const profile = await sleeper.user(String(body.identity || "").trim());
    if (!profile.user_id)
      throw new FootballError("Sleeper user was not found.");
    return {
      sleeper_user_id: String(profile.user_id),
      sleeper_display_name: profile.display_name || profile.username || "",
    };
  }
  if (path === "fantasy/player")
    return playerHistory(identifier(q.get("player_id"), "player ID"));
  if (path === "fantasy/player-search")
    return playerSearch((q.get("q") || "").trim());
  if (path === "fantasy/bootstrap") {
    const state = await sleeper.state(),
      account = {
        ...user,
        username: user.displayName || user.email || "Member",
      };
    if (!user.sleeper_user_id)
      return { connected: false, account, nfl_state: state, leagues: [] };
    const profile = await sleeper.user(user.sleeper_user_id),
      leagues = await sleeper.leagues(
        String(profile.user_id),
        String(state.league_season),
      );
    return {
      connected: true,
      account,
      nfl_state: state,
      sleeper_user: profile,
      leagues,
    };
  }
  const id = String(body.league_id || q.get("league_id") || ""),
    { state, league, profile } = await allowedLeague(user, id);
  const week = integer(
    body.week ?? q.get("week") ?? activeWeek(state),
    "week",
    1,
    18,
  );
  const directory = await sleeper.players();
  if (path === "fantasy/activity") {
    const transactions: Data[] = [];
    // Bounded provider concurrency on shared hosting.
    for (let start = 1; start <= activeWeek(state); start += 3) {
      const batch = await Promise.all(
        Array.from(
          { length: Math.min(3, activeWeek(state) - start + 1) },
          async (_, i) =>
            (await sleeper.league(id, "transactions", start + i)).map(
              (t: Data) => ({ ...t, _week: start + i }),
            ),
        ),
      );
      transactions.push(...batch.flat());
    }
    transactions.sort((a, b) => (b.created || 0) - (a.created || 0));
    const ids = new Set(
      transactions.flatMap((t) => [
        ...Object.keys(t.adds || {}),
        ...Object.keys(t.drops || {}),
      ]),
    );
    return {
      transactions,
      players: Object.fromEntries(
        [...ids].map((id) => [id, { ...player(id, directory), nflverse: {} }]),
      ),
    };
  }
  const [rosters, matchups] = await Promise.all([
    sleeper.league(id, "rosters"),
    sleeper.league(id, "matchups", week),
  ]);
  const lineup = league.roster_positions || LINEUP;
  const pool = candidates(profile, rosters, matchups, directory, lineup);
  if (path === "fantasy/prediction-setup")
    return { algorithms: [ALGORITHM], candidates: pool, lineup, week };
  if (path === "fantasy/predictions") {
    if (body.algorithm_id !== ALGORITHM.id || body.recommend_lineup)
      throw new FootballError("Only Sleeper weekly projections are available");
    if (
      !Array.isArray(body.player_ids) ||
      body.player_ids.length < 1 ||
      body.player_ids.length > 100
    )
      throw new FootballError("Choose between 1 and 100 players");
    const ids: string[] = body.player_ids.map((id: unknown) =>
      identifier(id, "player ID"),
    );
    if (new Set(ids).size !== ids.length)
      throw new FootballError("Duplicate prediction player");
    const byId = new Map(pool.map((p) => [p.player_id, p]));
    if (ids.some((id) => !byId.has(id)))
      throw new FootballError(
        "A selected player is not in this week’s comparison pool",
      );
    const players = ids.map((id) => byId.get(id)!),
      positions = [
        ...new Set<string>(players.map((p) => p.position).filter(Boolean)),
      ];
    const projections: Data[] = await sleeper.feed(
      "projections",
      Number(league.season),
      week,
      positions,
    );
    let actuals = actualPoints(matchups, ids),
      actuals_warning = null;
    if (ids.some((id) => actuals[id] === undefined))
      try {
        const stats = await sleeper.feed(
          "stats",
          Number(league.season),
          week,
          positions,
        );
        actuals = actualPoints(
          matchups,
          ids,
          stats,
          league.scoring_settings || {},
        );
      } catch {
        actuals_warning =
          "Some actual points could not be loaded from Sleeper. Try again shortly.";
      }
    return {
      algorithm: ALGORITHM,
      season: Number(league.season),
      week,
      completed_week:
        week < activeWeek(state) || ["post", "off"].includes(state.season_type),
      actuals_available: Object.keys(actuals).length > 0,
      actuals_warning,
      results: players.map((p) => ({
        ...project(
          p,
          projections.find((r) => String(r.player_id) === p.player_id),
          league.scoring_settings || {},
        ),
        actual_points: actuals[p.player_id] ?? null,
      })),
    };
  }
  const payload = await playerPayload(
    rosters,
    matchups,
    directory,
    Number(league.season),
    week,
  );
  if (path === "fantasy/matchups") return { week, matchups, ...payload };
  return {
    league,
    nfl_state: state,
    week,
    sleeper_user: profile,
    users: await sleeper.league(id, "users"),
    rosters,
    matchups,
    ...payload,
    prediction_setup: {
      algorithms: [ALGORITHM],
      candidates: pool,
      lineup,
      week,
    },
  };
}
