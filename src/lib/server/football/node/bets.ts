import { FootballError } from "./types";
import { createHash } from "node:crypto";
import { setImmediate } from "node:timers/promises";
import { allData, dataset, seasons } from "./store";
import { integer, round, type Data, type SeasonData } from "./types";
const SAMPLES = 12000,
  VERSION = "nfl-sandbox-node-v1";
const PROPS: Data = {
  passing_yards: "Passing yards",
  passing_tds: "Passing TDs",
  attempts: "Passing attempts",
};
const NOTICE =
  "Our odds are estimated from imported NFL statistics, not sportsbook prices. This statistical model is not calibrated. Check starting QBs and injuries. Same-game dependence is assumed, not fitted.";
const avg = (a: number[], d = 0) =>
  a.length ? a.reduce((s, v) => s + v, 0) / a.length : d;
const recent = (a: number[], d = 0) => {
  a = a.slice(-12);
  return a.length
    ? a.reduce((s, v, i) => s + v * (i + 1), 0) /
        ((a.length * (a.length + 1)) / 2)
    : d;
};
const clamp = (n: number, l: number, h: number) => Math.min(h, Math.max(l, n));
function numeric(v: unknown, label: string, l: number, h: number) {
  if (
    v === null ||
    v === "" ||
    typeof v === "boolean" ||
    !Number.isFinite(Number(v)) ||
    Number(v) < l ||
    Number(v) > h
  )
    throw new FootballError(`Invalid ${label}`);
  return Number(v);
}
const american = (d: number | null) =>
  d && d > 1 && Number.isFinite(d)
    ? Math.round(d >= 2 ? (d - 1) * 100 : -100 / (d - 1))
    : null;
function decimal(v: unknown) {
  const n = numeric(v, "American odds", -100000, 100000);
  if (Math.abs(n) < 100)
    throw new FootballError(
      "American odds must be at least +100 or at most -100",
    );
  return 1 + (n > 0 ? n / 100 : 100 / -n);
}
export function classify(m: Data, side: string, line: number | null): number[] {
  return m._samples.map(
    (v: number) =>
      Math.sign(
        m.kind === "moneyline"
          ? v
          : m.kind === "spread"
            ? v + (line || 0)
            : v - (line || 0),
      ) * (["home", "over"].includes(side) ? 1 : -1),
  );
}
export function price(m: Data, side: string, line: number | null): Data {
  const outcomes = classify(m, side, line),
    win = outcomes.filter((v) => v === 1).length / outcomes.length,
    push = outcomes.filter((v) => v === 0).length / outcomes.length;
  const conditional = push < 1 ? win / (1 - push) : null,
    d = conditional && conditional < 1 ? 1 / conditional : null;
  return {
    win_probability: win,
    push_probability: push,
    loss_probability: 1 - win - push,
    conditional_win_probability: conditional,
    fair_american: american(d),
    fair_decimal: d,
    sample_count: outcomes.length,
  };
}
function generator(seed: string) {
  let state = createHash("sha256").update(seed).digest().readUInt32LE();
  const uniform = () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    uniform,
    normal: () =>
      Math.sqrt(-2 * Math.log(Math.max(1e-12, uniform()))) *
      Math.cos(2 * Math.PI * uniform()),
    poisson: (mean: number) => {
      const threshold = Math.exp(-mean);
      let p = 1,
        n = 0;
      do {
        p *= uniform();
        n++;
      } while (p > threshold && n < 1000);
      return n - 1;
    },
  };
}
export async function betsCatalog() {
  const weeks: Data[] = [];
  for (const s of await seasons()) {
    const games: Data[] = await dataset(s.season, "games"),
      groups = new Map<number, string[]>();
    for (const g of games.filter((g) => g.phase === "REG")) {
      const dates = groups.get(g.week) || [];
      if (g.kickoff_at) dates.push(g.kickoff_at);
      groups.set(g.week, dates);
    }
    for (const [week, dates] of groups) {
      dates.sort();
      weeks.push({
        season: s.season,
        week,
        first: dates[0] || null,
        last: dates.at(-1) || null,
      });
    }
  }
  weeks.sort((a, b) => a.season - b.season || a.week - b.week);
  return {
    weeks,
    default:
      weeks.find((w) => w.last && Date.parse(w.last) > Date.now()) ||
      weeks.at(-1) ||
      null,
    notice: NOTICE,
  };
}
export async function buildBoard(
  season: number,
  week: number,
  data: SeasonData,
) {
  const games = data.games
    .filter((g) => g.season === season && g.week === week && g.phase === "REG")
    .sort((a, b) => String(a.kickoff_at).localeCompare(String(b.kickoff_at)));
  if (!games.length)
    throw new FootballError(
      "No imported games for this week. Import the season in Settings.",
    );
  if (games.some((g) => !g.kickoff_at))
    throw new FootballError(
      "A game is missing its kickoff time. Refresh the schedule first.",
    );
  const cutoff = Math.min(...games.map((g) => Date.parse(g.kickoff_at)));
  const past = data.games
    .filter(
      (g) =>
        g.phase === "REG" &&
        g.season >= season - 2 &&
        g.kickoff_at &&
        Date.parse(g.kickoff_at) < cutoff - 8 * 3600000 &&
        (g.season < season || g.week < week) &&
        g.details.home_score != null &&
        g.details.away_score != null,
    )
    .sort((a, b) => a.kickoff_at.localeCompare(b.kickoff_at));
  if (past.length < 32)
    throw new FootballError(
      "Import at least one prior NFL season in Settings before using the Bets model.",
    );
  const pastById = new Map(past.map((g) => [g.id, g])),
    scored: Data = {},
    allowed: Data = {},
    history: Data = {},
    defensiveGames: Data = {},
    defense: Data = {};
  for (const g of past)
    for (const home of [true, false]) {
      const team = home ? g.home_team : g.away_team;
      (scored[team] ||= []).push(
        Number(g.details[home ? "home_score" : "away_score"]),
      );
      (allowed[team] ||= []).push(
        Number(g.details[home ? "away_score" : "home_score"]),
      );
    }
  const qbs = data.records
    .filter(
      (r) =>
        r.kind === "player" &&
        r.scope === "game" &&
        r.position === "QB" &&
        r.phase === "REG" &&
        pastById.has(r.game_id),
    )
    .sort(
      (a, b) =>
        pastById
          .get(a.game_id)!
          .kickoff_at.localeCompare(pastById.get(b.game_id)!.kickoff_at) ||
        a.entity_id.localeCompare(b.entity_id),
    );
  for (const r of qbs) {
    const g = pastById.get(r.game_id)!,
      opponent = g.home_team === r.team ? g.away_team : g.home_team;
    const row: Data = {
      ...r,
      kickoff_at: g.kickoff_at,
      opponent,
      ...Object.fromEntries(
        Object.keys(PROPS).map((k) => [k, Number(r.stats[k]) || 0]),
      ),
    };
    if (row.attempts >= 10) (history[r.entity_id] ||= []).push(row);
    const key = `${opponent}:${g.id}`;
    defensiveGames[key] ||= {
      opponent,
      passing_yards: 0,
      attempts: 0,
      passing_tds: 0,
    };
    for (const metric of Object.keys(PROPS))
      defensiveGames[key][metric] += row[metric];
  }
  for (const row of Object.values(defensiveGames) as Data[])
    for (const metric of Object.keys(PROPS))
      (defense[`${row.opponent}:${metric}`] ||= []).push(row[metric]);
  const leagueScore = avg(Object.values(scored).flat() as number[], 22),
    defAvg: Data = {};
  for (const [metric, defaultValue] of Object.entries({
    passing_yards: 225,
    attempts: 33,
    passing_tds: 1.5,
  }))
    defAvg[metric] = avg(
      (Object.values(defensiveGames) as Data[]).map((r) => r[metric]),
      defaultValue,
    );
  const markets = new Map<string, Data>(),
    output: Data[] = [];
  for (const game of games) {
    const home = game.home_team,
      away = game.away_team;
    const mean = (source: Data, team: string) =>
      (recent(source[team] || [], leagueScore) *
        Math.min(12, (source[team] || []).length) +
        4 * leagueScore) /
      (Math.min(12, (source[team] || []).length) + 4);
    const homeMean = clamp(
        0.55 * mean(scored, home) + 0.45 * mean(allowed, away) + 1.2,
        7,
        42,
      ),
      awayMean = clamp(
        0.55 * mean(scored, away) + 0.45 * mean(allowed, home) - 1.2,
        7,
        42,
      );
    const scale: Data = {};
    for (const team of [home, away]) {
      const values = (scored[team] || []).slice(-16),
        average = avg(values);
      scale[team] = clamp(
        values.length > 3
          ? Math.sqrt(avg(values.map((v: number) => (v - average) ** 2)))
          : 10,
        8,
        14,
      );
    }
    const selected: Data[] = [];
    for (const [team, opponent] of [
      [home, away],
      [away, home],
    ]) {
      const options = (Object.entries(history) as [string, Data[]][])
        .filter(([, rows]) => rows.at(-1)!.team === team)
        .sort(
          ([, a], [, b]) =>
            b.at(-1)!.kickoff_at.localeCompare(a.at(-1)!.kickoff_at) ||
            recent(b.map((r) => r.attempts)) - recent(a.map((r) => r.attempts)),
        );
      for (const [rank, [id, rows]] of options.slice(0, 3).entries()) {
        const matchup = rows.filter((r) => r.opponent === opponent).slice(-6),
          means: Data = {};
        for (const metric of Object.keys(PROPS)) {
          const normal = recent(rows.map((r) => r[metric])),
            individual =
              (matchup.reduce((s, r) => s + r[metric], 0) + 5 * normal) /
              (matchup.length + 5),
            factor = clamp(
              recent(defense[`${opponent}:${metric}`] || [], defAvg[metric]) /
                Math.max(0.1, defAvg[metric]),
              0.75,
              1.25,
            );
          means[metric] =
            (0.8 * normal + 0.2 * individual) * (0.6 + 0.4 * factor);
        }
        selected.push({
          id,
          name: rows.at(-1)!.name,
          team,
          assumed_starter: rank === 0,
          prior_starts: Math.min(12, rows.length),
          matchup_games: matchup.length,
          means,
          last_seen: rows.at(-1)!.kickoff_at,
        });
      }
    }
    const rng = generator(`${VERSION}:${game.id}`),
      margins: number[] = [],
      totals: number[] = [],
      samples: Data = {};
    for (const qb of selected)
      samples[qb.id] = Object.fromEntries(
        Object.keys(PROPS).map((k) => [k, []]),
      );
    for (let i = 0; i < SAMPLES; i++) {
      const pace = rng.normal();
      let hs = Math.max(
          0,
          Math.round(
            homeMean +
              scale[home] * (0.3 * pace + Math.sqrt(0.91) * rng.normal()),
          ),
        ),
        aws = Math.max(
          0,
          Math.round(
            awayMean +
              scale[away] * (0.3 * pace + Math.sqrt(0.91) * rng.normal()),
          ),
        );
      if (hs === aws && rng.uniform() < 0.95) {
        if (rng.uniform() < 0.5) hs += 3;
        else aws += 3;
      }
      margins.push(hs - aws);
      totals.push(hs + aws);
      for (const qb of selected) {
        const means = qb.means,
          trailing =
            qb.team === home
              ? aws - hs - (awayMean - homeMean)
              : hs - aws - (homeMean - awayMean),
          attempts = Math.max(
            0,
            Math.round(
              means.attempts + 2 * pace + 0.12 * trailing + 6 * rng.normal(),
            ),
          ),
          efficiency = Math.max(
            0,
            means.passing_yards / Math.max(1, means.attempts) +
              1.5 * rng.normal(),
          );
        samples[qb.id].attempts.push(attempts);
        samples[qb.id].passing_yards.push(Math.round(attempts * efficiency));
        samples[qb.id].passing_tds.push(
          Math.min(
            attempts,
            rng.poisson(
              Math.max(
                0.01,
                (means.passing_tds * attempts) / Math.max(1, means.attempts),
              ),
            ),
          ),
        );
      }
    }
    const gameMarkets: Data[] = [];
    function add(
      kind: string,
      label: string,
      values: number[],
      line: number | null = null,
      qb: Data | null = null,
    ) {
      const id = `${game.id}:${kind}${qb ? ":" + qb.id : ""}`,
        sides = ["moneyline", "spread"].includes(kind)
          ? ["home", "away"]
          : ["over", "under"],
        ordered = [...values].sort((a, b) => a - b);
      const market: Data = {
        id,
        game_id: game.id,
        kind,
        label,
        home,
        away,
        sides,
        line,
        qb_id: qb?.id || null,
        qb_name: qb?.name || null,
        team: qb?.team || null,
        mean: round(avg(values)),
        _samples: values,
        interval80: [
          ordered[Math.floor(SAMPLES * 0.1)],
          ordered[Math.floor(SAMPLES * 0.9)],
        ],
        quote_source: "model",
        assumed_starter: qb?.assumed_starter ?? null,
      };
      market.prices = Object.fromEntries(
        sides.map((s) => [s, price(market, s, line)]),
      );
      market.odds = Object.fromEntries(
        sides.map((s) => [s, market.prices[s].fair_american]),
      );
      markets.set(id, market);
      const { _samples, ...publicMarket } = market;
      gameMarkets.push(publicMarket);
    }
    const half = (v: number) => Math.floor(v) + 0.5;
    add("moneyline", "Moneyline", margins);
    add("spread", "Spread", margins, half(-avg(margins)));
    add("total", "Game total", totals, half(avg(totals)));
    for (const qb of selected)
      for (const [metric, label] of Object.entries(PROPS))
        add(
          metric,
          label,
          samples[qb.id][metric],
          half(avg(samples[qb.id][metric])),
          qb,
        );
    output.push({
      id: game.id,
      home,
      away,
      kickoff_at: game.kickoff_at,
      home_mean: round(avg(totals.map((t, i) => (t + margins[i]) / 2)), 1),
      away_mean: round(avg(totals.map((t, i) => (t - margins[i]) / 2)), 1),
      sample_games: {
        [home]: Math.min(12, (scored[home] || []).length),
        [away]: Math.min(12, (scored[away] || []).length),
      },
      qbs: selected,
      markets: gameMarkets,
    });
    await setImmediate();
  }
  return {
    public: {
      season,
      week,
      games: output,
      notice: NOTICE,
      model: VERSION,
      samples: SAMPLES,
      cutoff: new Date(cutoff).toISOString(),
      latest_history: past.at(-1)!.kickoff_at,
      quote_source: "Our model odds · real imported NFL statistics",
      generated_at: new Date().toISOString(),
    },
    markets,
  };
}
let cache:
  | {
      key: string;
      until: number;
      value: Awaited<ReturnType<typeof buildBoard>>;
    }
  | undefined;
let pending: Promise<Awaited<ReturnType<typeof buildBoard>>> | undefined;
async function board(year: unknown, period: unknown) {
  const season = integer(year, "season", 2000, 2100),
    week = integer(period, "week", 1, 18);
  const revisions = (await seasons())
    .filter((s) => s.season >= season - 2 && s.season <= season)
    .map((s) => s.generation)
    .join(",");
  const key = `${season}:${week}:${revisions}`;
  if (cache?.key === key && cache.until > Date.now()) return cache.value;
  if (pending) {
    await pending;
    return board(year, period);
  }
  pending = (async () => {
    const history: SeasonData = { games: [], records: [], excluded_rows: 0 };
    for (const s of (await seasons()).filter(
      (s) => s.season >= season - 2 && s.season <= season,
    )) {
      const data: SeasonData = await dataset(s.season);
      history.games.push(...data.games);
      for (const r of data.records)
        if (r.kind === "player" && r.scope === "game" && r.position === "QB")
          history.records.push({
            ...r,
            stats: Object.fromEntries(
              Object.keys(PROPS).map((k) => [k, r.stats[k]]),
            ),
            details: {},
          });
    }
    return buildBoard(season, week, history);
  })();
  try {
    const value = await pending;
    cache = { key, until: Date.now() + 300000, value };
    return value;
  } finally {
    pending = undefined;
  }
}
export async function bets(path: string, q: URLSearchParams, body: Data) {
  if (path === "bets/catalog") return betsCatalog();
  const { public: pub, markets } = await board(
    body.season ?? q.get("season"),
    body.week ?? q.get("week"),
  );
  if (path === "bets/board")
    return {
      ...pub,
      games: pub.games.map((g) => ({
        ...g,
        started: Date.parse(g.kickoff_at) <= Date.now(),
      })),
    };
  if (
    !Array.isArray(body.legs) ||
    body.legs.length < 1 ||
    body.legs.length > 16
  )
    throw new FootballError("Choose between 1 and 16 selections");
  const stake = numeric(body.stake ?? 10, "stake", 0, 100000),
    pricing =
      body.pricing ||
      (body.legs.every((q: Data) => q && typeof q === "object" && "odds" in q)
        ? "comparison"
        : "model");
  if (!["model", "comparison"].includes(pricing))
    throw new FootballError("Unknown pricing mode");
  const modelOnly = pricing === "model",
    decimals: (number | null)[] = [];
  const seen = new Set(),
    selected: Data = {},
    legs: Data[] = [],
    scenarios: number[][] = [];
  for (const quote of body.legs) {
    const market = markets.get(quote?.market_id);
    if (!market || !market.sides.includes(quote.side))
      throw new FootballError("Selection is not on this NFL board");
    if (seen.has(market.id))
      throw new FootballError("Only one selection per market is allowed");
    seen.add(market.id);
    if (market.qb_id) {
      const key = `${market.game_id}:${market.team}`;
      if (selected[key] && selected[key] !== market.qb_id)
        throw new FootballError("Choose only one assumed starting QB per team");
      selected[key] = market.qb_id;
    }
    const line =
      market.kind === "moneyline"
        ? null
        : numeric(
            quote.line,
            "line",
            market.kind === "spread" ? -100 : 0,
            1000,
          );
    if (line !== null && !Number.isInteger(line * 2))
      throw new FootballError("Lines must use whole or half points");
    const result = price(market, quote.side, line);
    scenarios.push(classify(market, quote.side, line));
    const odds = modelOnly
      ? result.fair_american
      : numeric(quote.odds, "American odds", -100000, 100000);
    const d = modelOnly ? result.fair_decimal : decimal(odds);
    decimals.push(d);
    legs.push({
      market_id: market.id,
      game_id: market.game_id,
      side: quote.side,
      line,
      odds,
      ...result,
      ...(!modelOnly
        ? {
            book_probability: 1 / d,
            edge_pp:
              result.conditional_win_probability === null
                ? null
                : (result.conditional_win_probability - 1 / d) * 100,
            ev_per_100:
              100 *
              (result.win_probability * (d - 1) - result.loss_probability),
          }
        : {}),
    });
  }
  let wins = 0,
    survives = 0,
    clean = 0,
    gross = 0;
  for (let i = 0; i < SAMPLES; i++) {
    const values = scenarios.map((s) => s[i]);
    if (values.every((v) => v === 1)) wins++;
    if (values.every((v) => v >= 0)) survives++;
    if (values.every((v) => v !== 0)) clean++;
    if (!modelOnly && values.every((v) => v >= 0))
      gross += values.reduce(
        (product, outcome, j) => product * (outcome === 1 ? decimals[j]! : 1),
        1,
      );
  }
  const fair = wins > 0 && wins < clean ? clean / wins : null;
  if (!modelOnly) {
    const sameGame = new Set(legs.map((l) => l.game_id)).size < legs.length,
      product = decimals.reduce<number>((p, d) => p * d!, 1);
    const combined =
      body.combined_odds === undefined ||
      body.combined_odds === null ||
      body.combined_odds === ""
        ? null
        : decimal(body.combined_odds);
    return {
      legs,
      model: pub.model,
      notice: NOTICE,
      pricing,
      parlay: {
        same_game: sameGame,
        win_probability: wins / SAMPLES,
        no_loss_probability: survives / SAMPLES,
        push_survival_probability: (survives - wins) / SAMPLES,
        independent_win_probability: legs.reduce(
          (p, l) => p * l.win_probability,
          1,
        ),
        mock_product_american: american(product),
        mock_product_return: stake * product,
        mock_ev: sameGame ? null : stake * (gross / SAMPLES - 1),
        quoted_return: combined ? stake * combined : null,
        quoted_profit: combined ? stake * (combined - 1) : null,
        quoted_ev_no_push:
          combined && clean ? stake * ((wins / clean) * combined - 1) : null,
        no_push_probability: clean / SAMPLES,
        stake,
        note: "Same-game legs share simulations. Product odds are illustrative. Quoted EV conditions on no pushes or voids.",
      },
    };
  }
  return {
    legs,
    pricing: "model",
    model: pub.model,
    notice: NOTICE,
    parlay: {
      same_game: new Set(legs.map((l) => l.game_id)).size < legs.length,
      win_probability: wins / SAMPLES,
      conditional_win_probability: clean ? wins / clean : null,
      no_loss_probability: survives / SAMPLES,
      push_survival_probability: (survives - wins) / SAMPLES,
      independent_win_probability: legs.reduce(
        (p, l) => p * l.win_probability,
        1,
      ),
      no_push_probability: clean / SAMPLES,
      stake,
      fair_decimal: fair,
      fair_american: american(fair),
      model_return: fair ? stake * fair : null,
      model_profit: fair ? stake * (fair - 1) : null,
      note: "Fair odds condition on no pushed or voided legs. Same-game dependence is assumed, not calibrated. Illustrative returns are not an offered payout.",
    },
  };
}
