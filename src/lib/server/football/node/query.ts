import { FootballError } from "./types";
import { spawn } from "node:child_process";
import { dataset, seasons } from "./store";
import { integer, MiB, type Data, type SeasonData } from "./types";
export const VIEWS: Record<string, string[]> = {
  analytics_records: [
    "id",
    "kind",
    "entity_id",
    "name",
    "position",
    "team",
    "season",
    "phase",
    "scope",
    "week",
    "game_id",
    "opponent",
    "gameday",
    "weekday",
    "gametime",
    "stats",
  ],
  analytics_games: [
    "game_id",
    "season",
    "phase",
    "week",
    "home_team",
    "away_team",
    "kickoff_at",
    "gameday",
    "weekday",
    "gametime",
    "home_score",
    "away_score",
  ],
  analytics_entities: ["kind", "entity_id", "name"],
  analytics_plays: [
    "game_id",
    "play_id",
    "sequence",
    "season",
    "phase",
    "week",
    "drive",
    "quarter",
    "down",
    "yards_to_go",
    "yards_gained",
    "possession_team",
    "defense_team",
    "play_type",
    "description",
    "details",
  ],
  analytics_game_weather: [
    "game_id",
    "stadium_id",
    "stadium_name",
    "kickoff_at",
    "roof",
    "data_kind",
    "source",
    "weather_code",
    "condition",
    "temperature_c",
    "apparent_temperature_c",
    "temperature_min_c",
    "temperature_max_c",
    "precipitation_mm",
    "rain_mm",
    "snowfall_cm",
    "cloud_cover_percent",
    "wind_speed_kph",
    "wind_gust_kph",
    "model_elevation_m",
    "venue_altitude_m",
    "fetched_at",
    "expires_at",
  ],
};
export async function querySchema() {
  return {
    views: VIEWS,
    seasons: (await seasons()).map((s) => s.season),
    notes: [
      "All source fields are retained. JSON statistics are in stats; full play fields are in details.",
      "Queries read the selected season. Play queries also require a week to bound memory.",
      "Temperatures are Celsius; precipitation is millimeters; wind is kilometers per hour.",
    ],
  };
}
const workerCode = `
class FootballError extends Error {}
const send=message=>process.stdout.write(JSON.stringify(message)+'\\n');
let input='';process.stdin.setEncoding('utf8');process.stdin.on('data',chunk=>input+=chunk);process.stdin.on('end',()=>{
const workerData=JSON.parse(input);
const {DatabaseSync,constants:C}=require('node:sqlite');
const db=new DatabaseSync(':memory:',{allowExtension:false});
try {
  db.exec('PRAGMA temp_store=MEMORY; PRAGMA hard_heap_limit=201326592; PRAGMA trusted_schema=OFF;');
  for(const [name,columns] of Object.entries(workerData.views)) {
    db.exec('CREATE TABLE '+name+' ('+columns.map(c=>'"'+c+'"').join(',')+')');
    const insert=db.prepare('INSERT INTO '+name+' VALUES ('+columns.map(()=>'?').join(',')+')');
    db.exec('BEGIN');for(const row of workerData.tables[name]||[])insert.run(...row);db.exec('COMMIT');
  }
  db.exec('PRAGMA query_only=ON');
  if(typeof db.setAuthorizer!=='function')throw new FootballError('Query Lab requires Node.js 24.10 or later. Select Node 24 in Hostinger deployment settings.');
  const functions=new Set('abs avg count min max sum total round coalesce ifnull nullif iif lower upper length substr substring replace trim ltrim rtrim printf typeof like glob date time datetime julianday strftime unixepoch json_extract json_type json_array_length json_valid group_concat row_number rank dense_rank percent_rank cume_dist ntile lag lead first_value last_value nth_value'.split(' '));
  db.setAuthorizer((action,first,second)=>{
    if(action===C.SQLITE_SELECT||action===C.SQLITE_RECURSIVE)return C.SQLITE_OK;
    if(action===C.SQLITE_READ)return Object.hasOwn(workerData.views,first)||['json_each','json_tree'].includes(first)?C.SQLITE_OK:C.SQLITE_DENY;
    if(action===C.SQLITE_FUNCTION)return functions.has(String(second).toLowerCase())?C.SQLITE_OK:C.SQLITE_DENY;
    return C.SQLITE_DENY;
  });
  send({ready:true});
  const started=performance.now(),statement=db.prepare(workerData.sql);
  const remaining=workerData.sql.slice(statement.sourceSQL.length).replace(/--[^\\n]*(?:\\n|$)|\\/\\*[\\s\\S]*?\\*\\//g,'').trim();
  if(remaining)throw new Error('Only one SQL statement is allowed.');
  const columns=statement.columns().map(c=>c.name);
  if(!columns.length||columns.length>100)throw new FootballError('Return between 1 and 100 columns.');
  statement.setReturnArrays(true);
  const rows=[];let bytes=0,truncated=false;
  for(const row of statement.iterate()){
    if(rows.length===5000){truncated=true;break;}
    const values=row.map(v=>typeof v==='bigint'?String(v):v instanceof Uint8Array?'<BLOB '+v.length+' bytes>':v);
    bytes+=Buffer.byteLength(JSON.stringify(values));if(bytes>4*1024*1024)throw new FootballError('Query exceeded the 4 MiB result limit');rows.push(values);
  }
  send({result:{columns,rows,truncated,row_limit:5000,elapsed_ms:Math.round(performance.now()-started)}});
} catch(e) { send({error:String(e.message)}); } finally {db.close();}
});
`;
let running = false;
export async function runIsolated(
  sql: string,
  tables: Record<string, unknown[][]>,
  timeout = 2000,
): Promise<Data> {
  if (running)
    throw new FootballError(
      "Another query is running. Please try again shortly.",
    );
  if (!sql.trim() || sql.length > 20000)
    throw new FootballError("Enter a query no longer than 20,000 characters.");
  running = true;
  try {
    return await new Promise((resolve, reject) => {
      const child = spawn(
        process.execPath,
        [
          "--max-old-space-size=192",
          "--input-type=commonjs",
          "--eval",
          workerCode,
        ],
        { env: {}, stdio: ["pipe", "pipe", "pipe"] },
      );
      let timer = setTimeout(
          () =>
            finish(
              new FootballError(
                "Query initialization exceeded its time limit.",
              ),
            ),
          15000,
        ),
        done = false,
        output = "";
      function finish(cause?: Error, result?: Data) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        child.kill("SIGKILL");
        if (cause) reject(cause);
        else resolve(result!);
      }
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (chunk) => {
        output += chunk;
        if (Buffer.byteLength(output) > 6 * MiB)
          return finish(
            new FootballError("Query exceeded its response limit."),
          );
        let newline: number;
        while ((newline = output.indexOf("\n")) >= 0) {
          const line = output.slice(0, newline);
          output = output.slice(newline + 1);
          try {
            const message = JSON.parse(line);
            if (message.ready) {
              clearTimeout(timer);
              timer = setTimeout(
                () =>
                  finish(
                    new FootballError(
                      "Query exceeded the 2-second execution limit.",
                    ),
                  ),
                timeout,
              );
            } else if (message.error)
              finish(new FootballError("SQL query failed: " + message.error));
            else finish(undefined, message.result);
          } catch {
            finish(new FootballError("Invalid query process response."));
          }
        }
      });
      child.stderr.resume();
      child.on("error", () =>
        finish(new FootballError("Query process could not start.")),
      );
      child.on("exit", () => {
        if (!done)
          finish(
            new FootballError(
              "Query exceeded its memory limit or stopped before completion.",
            ),
          );
      });
      child.stdin.on("error", () => {});
      child.stdin.end(JSON.stringify({ views: VIEWS, tables, sql }));
    });
  } finally {
    running = false;
  }
}
export async function query(body: Data) {
  const available = await seasons(),
    season = integer(
      body.season ?? available.at(-1)?.season,
      "season",
      1999,
      2100,
    );
  const data: SeasonData = await dataset(season),
    byGame = new Map(data.games.map((g) => [g.id, g])),
    tables: Record<string, unknown[][]> = {};
  const select = (name: string, items: Data[]) => {
    tables[name] = items.map((r) => VIEWS[name].map((k) => r[k] ?? null));
  };
  select(
    "analytics_games",
    data.games.map((g) => ({ ...g, game_id: g.id, ...g.details })),
  );
  select(
    "analytics_records",
    data.records.map((r) => ({
      ...r,
      ...Object.fromEntries(
        Object.entries(byGame.get(r.game_id)?.details || {}).filter(([k]) =>
          ["gameday", "weekday", "gametime"].includes(k),
        ),
      ),
      opponent: r.details.opponent,
      stats: JSON.stringify(r.stats),
    })),
  );
  select("analytics_entities", [
    ...new Map(
      data.records.map((r) => [
        `${r.kind}:${r.entity_id}`,
        { kind: r.kind, entity_id: r.entity_id, name: r.name },
      ]),
    ).values(),
  ]);
  if (/analytics_plays/i.test(String(body.sql))) {
    const week = integer(body.week, "week for play queries", 1, 25),
      plays: Data[] = [];
    let bytes = 0;
    for (const g of data.games.filter(
      (g) => g.week === week && (!body.game_id || g.id === body.game_id),
    ))
      for (const p of await dataset(season, `plays_${g.id}`)) {
        bytes += Buffer.byteLength(JSON.stringify(p.details));
        if (bytes > 64 * MiB)
          throw new FootballError(
            "Play query exceeds its memory budget. Choose a game ID to narrow it.",
          );
        plays.push({
          ...p,
          season,
          phase: g.phase,
          week,
          drive: p.details.drive,
          quarter: p.details.qtr,
          down: p.details.down,
          yards_to_go: p.details.ydstogo,
          yards_gained: p.details.yards_gained,
          possession_team: p.details.posteam,
          defense_team: p.details.defteam,
          play_type: p.details.play_type,
          description: p.details.desc,
          details: JSON.stringify(p.details),
        });
      }
    select("analytics_plays", plays);
  }
  if (/analytics_game_weather/i.test(String(body.sql))) {
    const weather: Data[] = [];
    for (const g of data.games) {
      const cached = await dataset(season, `weather_${g.id}`);
      if (cached?.weather) weather.push(cached.weather);
    }
    select("analytics_game_weather", weather);
  }
  return runIsolated(String(body.sql || ""), tables);
}
