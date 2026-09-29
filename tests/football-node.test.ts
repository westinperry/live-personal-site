import { expect, it, describe } from "vitest";
import {
  normalize,
  buildSeason,
  kickoff,
} from "../src/lib/server/football/node/importer";
import { pack, unpack } from "../src/lib/server/football/node/store";
import { buildReplay } from "../src/lib/server/football/node/replay";
import {
  candidates,
  project,
  actualPoints,
} from "../src/lib/server/football/node/fantasy";
import { runIsolated } from "../src/lib/server/football/node/query";
import {
  price,
  classify,
  buildBoard,
} from "../src/lib/server/football/node/bets";
import { summarize } from "../src/lib/server/football/node/weather";
const game = {
  id: "2025_01_A_B",
  season: 2025,
  phase: "REG",
  week: 1,
  home_team: "B",
  away_team: "A",
  kickoff_at: "2025-09-01T17:00:00Z",
  details: { home_score: 99, away_score: 99 },
};
it("retains unknown source fields and identifiers through lossless compression", async () => {
  const original = {
    future_provider_field: { all: ["data", 0, null, "000123"] },
    huge_id: "999999999999999999",
    statistics: { value: 0 },
  };
  expect(await unpack(await pack(original))).toEqual(original);
  expect(
    normalize({ player_id: "000123", season: "2025", future_stat: "12.5" }),
  ).toEqual({ player_id: "000123", season: 2025, future_stat: 12.5 });
});
it("converts Eastern schedule times with the correct seasonal offset", () => {
  expect(kickoff({ gameday: "2025-09-01", gametime: "13:00" })).toBe(
    "2025-09-01T17:00:00.000Z",
  );
  expect(kickoff({ gameday: "2025-12-01", gametime: "13:00" })).toBe(
    "2025-12-01T18:00:00.000Z",
  );
});
it("links weekly stats to a unique game and preserves source fields", () => {
  const sources = {
    schedules: [
      {
        game_id: game.id,
        season: 2025,
        game_type: "REG",
        week: 1,
        home_team: "B",
        away_team: "A",
      },
    ],
    rosters: [],
    player_week: [
      {
        season: 2025,
        season_type: "REG",
        week: 1,
        team: "A",
        player_id: "p",
        player_display_name: "Player",
        future_metric: 7,
      },
    ],
  };
  const result = buildSeason(2025, sources);
  expect(result.records[0]).toMatchObject({
    game_id: game.id,
    stats: { future_metric: 7 },
    details: { opponent: "B" },
  });
  expect(() =>
    buildSeason(2025, {
      ...sources,
      schedules: [
        ...sources.schedules,
        { ...sources.schedules[0], game_id: "other" },
      ],
    }),
  ).toThrow("could not be linked");
});
it("replay preserves credited stats, does not leak final scores, and excludes nullified plays", () => {
  const base = {
    posteam: "A",
    defteam: "B",
    pass_attempt: 1,
    complete_pass: 1,
    passing_yards: 20,
    receiving_yards: 15,
    yards_gained: 25,
    passer_player_id: "qb",
    receiver_player_id: "wr",
    play_type: "pass",
  };
  const result = buildReplay(game, [
    { play_id: 1, sequence: 1, details: base },
    { play_id: 2, sequence: 2, details: { ...base, play_type: "no_play" } },
  ]);
  expect(result.plays[0].scores).toEqual({ A: null, B: null });
  expect(result.plays[0].changes["A:qb"].passing_yards).toBe(20);
  expect(result.plays[0].changes["A:wr"].receiving_yards).toBe(15);
  expect(result.plays[1].changes).toEqual({});
});
it("uses authoritative empty weekly rosters and preserves ownership for missing matchup entries", () => {
  const directory = {
    a: { full_name: "A", position: "QB", team: "A" },
    b: { full_name: "B", position: "QB", team: "B" },
    c: { full_name: "C", position: "RB", team: "C" },
  };
  const result = candidates(
    { user_id: "me" },
    [
      { roster_id: 1, owner_id: "me", players: ["a"], starters: ["a"] },
      { roster_id: 2, owner_id: "other", players: ["b"] },
    ],
    [{ roster_id: 1, players: [], starters: [] }],
    directory,
  );
  expect(result.find((p) => p.player_id === "a")?.source).toBe("available");
  expect(result.some((p) => p.player_id === "b")).toBe(false);
});
it("scores Sleeper projection components and respects explicit zero actuals", () => {
  const result = project(
    { player_id: "a" },
    { stats: { pass_yd: 250, pass_td: 2, pts_ppr: 50 } },
    { pass_yd: 0.04, pass_td: 4 },
  );
  expect(result.value).toBe(18);
  expect(
    actualPoints(
      [{ players_points: { a: 0 }, starters: ["a"], starters_points: [9] }],
      ["a", "b"],
      [
        { player_id: "a", stats: { pass_yd: 250 } },
        { player_id: "b", stats: { pass_yd: 100 } },
      ],
      { pass_yd: 0.04 },
    ),
  ).toEqual({ a: 0, b: 4 });
});
it("prices pushes separately and applies home spread direction", () => {
  const m = { kind: "spread", _samples: [3, 4, 5] };
  expect(classify(m, "home", -4)).toEqual([-1, 0, 1]);
  expect(price(m, "away", -4)).toMatchObject({
    win_probability: 1 / 3,
    push_probability: 1 / 3,
  });
  expect(price(m, "away", -4).fair_decimal).toBeCloseTo(2);
});
describe("isolated analytics", () => {
  it("supports JSON queries without exposing server databases", async () => {
    const result = await runIsolated(
      "SELECT json_extract(stats,'$.yards') AS yards FROM analytics_records",
      {
        analytics_records: [
          [
            "r",
            "player",
            "p",
            "Player",
            "QB",
            "A",
            2025,
            "REG",
            "season",
            null,
            null,
            null,
            null,
            null,
            null,
            '{"yards":42}',
          ],
        ],
      },
    );
    expect(result.columns).toEqual(["yards"]);
    expect(result.rows).toEqual([[42]]);
  });
  it.each([
    "SELECT * FROM users",
    "ATTACH '/etc/passwd' AS secret",
    "DELETE FROM analytics_records",
    "SELECT load_extension('/tmp/x')",
    "SELECT randomblob(1000000000)",
    "PRAGMA database_list",
    "SELECT 1; ATTACH '/etc/passwd' AS secret",
  ])("denies %s", async (sql) => {
    await expect(runIsolated(sql, {})).rejects.toThrow();
  });
  it("terminates recursive queries and permits subsequent queries", async () => {
    await expect(
      runIsolated(
        "WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n) SELECT sum(x) FROM n",
        {},
        50,
      ),
    ).rejects.toThrow("execution limit");
    expect((await runIsolated("SELECT 1 AS ok", {})).rows).toEqual([[1]]);
  });
});
it("weather sums only precipitation intervals overlapping the game", () => {
  const start = Date.parse("2025-09-01T17:30:00Z");
  const time = Array.from({ length: 6 }, (_, i) => `2025-09-01T${17 + i}:00`);
  const data = {
    hourly: {
      time,
      temperature_2m: [20, 21, 22, 23, 24, 25],
      apparent_temperature: [20, 21, 22, 23, 24, 25],
      precipitation: [100, 1, 1, 1, 1, 1],
      rain: [100, 1, 1, 1, 1, 1],
      snowfall: [0, 0, 0, 0, 0, 0],
      cloud_cover: [50, 50, 50, 50, 50, 50],
      wind_speed_10m: [1, 2, 3, 4, 5, 6],
      wind_gusts_10m: [2, 3, 4, 5, 6, 7],
      weather_code: [61, 61, 61, 61, 61, 61],
    },
  };
  expect(summarize(data, start)).toMatchObject({
    rain_mm: 5,
    precipitation_mm: 5,
    condition: "Rain",
  });
});
