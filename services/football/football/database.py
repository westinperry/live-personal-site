"""Indexed comparison records, with source metrics preserved losslessly as JSON.

Identity, season, phase, team and game are relational columns. Variable nflverse
metrics live in JSON so new source columns survive without a schema migration.
"""
from __future__ import annotations

from contextlib import contextmanager
from datetime import datetime, timezone
import json
import sqlite3
import time
from pathlib import Path
from zoneinfo import ZoneInfo

SCHEMA_VERSION = 5
TEAM_ALIASES = {'OAK':'LV','SD':'LAC','STL':'LA','JAC':'JAX','WSH':'WAS'}


def canonical_team(team):
    return TEAM_ALIASES.get(team, team)


def historical_name(team, year, default):
    if team == 'LV' and year < 2020: return 'Oakland Raiders'
    if team == 'LAC' and year < 2017: return 'San Diego Chargers'
    if team == 'LA' and year < 2016: return 'St. Louis Rams'
    if team == 'WAS' and year < 2020: return 'Washington Redskins'
    if team == 'WAS' and year < 2022: return 'Washington Football Team'
    return default


SCHEMA = """
CREATE TABLE IF NOT EXISTS entities (
    kind TEXT NOT NULL CHECK(kind IN ('player','team')),
    id TEXT NOT NULL,
    name TEXT NOT NULL,
    PRIMARY KEY(kind,id)
);
CREATE TABLE IF NOT EXISTS games (
    id TEXT PRIMARY KEY,
    season INTEGER NOT NULL,
    phase TEXT NOT NULL CHECK(phase IN ('REG','POST')),
    week INTEGER NOT NULL,
    home_team TEXT NOT NULL,
    away_team TEXT NOT NULL,
    kickoff_at TEXT,
    details TEXT NOT NULL CHECK(json_valid(details))
);
CREATE TABLE IF NOT EXISTS records (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    name TEXT NOT NULL,
    position TEXT,
    team TEXT NOT NULL,
    season INTEGER NOT NULL,
    phase TEXT NOT NULL CHECK(phase IN ('REG','POST')),
    scope TEXT NOT NULL CHECK(scope IN ('season','game')),
    week INTEGER,
    game_id TEXT REFERENCES games(id),
    stats TEXT NOT NULL CHECK(json_valid(stats)),
    details TEXT NOT NULL CHECK(json_valid(details)),
    FOREIGN KEY(kind,entity_id) REFERENCES entities(kind,id),
    CHECK((scope='season' AND game_id IS NULL AND week IS NULL)
       OR (scope='game' AND game_id IS NOT NULL AND week IS NOT NULL)),
    UNIQUE(kind,entity_id,game_id)
);
CREATE TABLE IF NOT EXISTS game_plays (
    game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    play_id INTEGER NOT NULL,
    sequence INTEGER NOT NULL,
    drive INTEGER,
    quarter INTEGER,
    down INTEGER,
    yards_to_go REAL,
    yards_gained REAL,
    possession_team TEXT,
    defense_team TEXT,
    play_type TEXT,
    description TEXT,
    details TEXT NOT NULL CHECK(json_valid(details)),
    PRIMARY KEY(game_id,play_id),
    UNIQUE(game_id,sequence)
);
CREATE INDEX IF NOT EXISTS record_search ON records(season,phase,kind,scope,week,name);
CREATE INDEX IF NOT EXISTS record_game ON records(game_id,kind);
CREATE INDEX IF NOT EXISTS record_history ON records(kind,entity_id,season);
CREATE TABLE IF NOT EXISTS imports (
    season INTEGER NOT NULL,
    filename TEXT NOT NULL,
    sha256 TEXT NOT NULL,
    source_url TEXT NOT NULL,
    imported_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY(season,filename)
);
CREATE TABLE IF NOT EXISTS import_issues (
    season INTEGER NOT NULL, source TEXT NOT NULL, reason TEXT NOT NULL,
    row_data TEXT NOT NULL CHECK(json_valid(row_data))
);
CREATE TABLE IF NOT EXISTS app_users (
    username TEXT PRIMARY KEY COLLATE NOCASE,
    sleeper_user_id TEXT,
    sleeper_display_name TEXT
);
CREATE TABLE IF NOT EXISTS stadiums (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    latitude REAL NOT NULL CHECK(latitude BETWEEN -90 AND 90),
    longitude REAL NOT NULL CHECK(longitude BETWEEN -180 AND 180),
    timezone TEXT NOT NULL,
    altitude_m REAL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS game_weather (
    game_id TEXT PRIMARY KEY REFERENCES games(id) ON DELETE CASCADE,
    stadium_id TEXT REFERENCES stadiums(id),
    stadium_name TEXT,
    kickoff_at TEXT NOT NULL,
    roof TEXT,
    data_kind TEXT NOT NULL CHECK(data_kind IN ('forecast','historical','indoor')),
    source TEXT NOT NULL,
    weather_code INTEGER,
    condition TEXT NOT NULL,
    temperature_c REAL,
    apparent_temperature_c REAL,
    temperature_min_c REAL,
    temperature_max_c REAL,
    precipitation_mm REAL,
    rain_mm REAL,
    snowfall_cm REAL,
    cloud_cover_percent REAL,
    wind_speed_kph REAL,
    wind_gust_kph REAL,
    model_elevation_m REAL,
    venue_altitude_m REAL,
    fetched_at TEXT NOT NULL,
    expires_at TEXT,
    raw_json TEXT NOT NULL CHECK(json_valid(raw_json))
);
CREATE VIEW IF NOT EXISTS analytics_records AS
SELECT r.id, r.kind, r.entity_id, r.name, r.position, r.team, r.season, r.phase,
       r.scope, r.week, r.game_id, json_extract(r.details,'$.opponent') AS opponent,
       json_extract(g.details,'$.gameday') AS gameday,
       json_extract(g.details,'$.weekday') AS weekday,
       json_extract(g.details,'$.gametime') AS gametime,
       r.stats
FROM records r LEFT JOIN games g ON g.id=r.game_id;
CREATE VIEW IF NOT EXISTS analytics_games AS
SELECT id AS game_id, season, phase, week, home_team, away_team, kickoff_at,
       json_extract(details,'$.gameday') AS gameday,
       json_extract(details,'$.weekday') AS weekday,
       json_extract(details,'$.gametime') AS gametime,
       json_extract(details,'$.home_score') AS home_score,
       json_extract(details,'$.away_score') AS away_score
FROM games;
CREATE VIEW IF NOT EXISTS analytics_game_weather AS
SELECT game_id, stadium_id, stadium_name, kickoff_at, roof, data_kind, source,
       weather_code, condition, temperature_c, apparent_temperature_c,
       temperature_min_c, temperature_max_c, precipitation_mm, rain_mm,
       snowfall_cm, cloud_cover_percent, wind_speed_kph, wind_gust_kph,
       model_elevation_m, venue_altitude_m, fetched_at, expires_at
FROM game_weather;
CREATE VIEW IF NOT EXISTS analytics_entities AS
SELECT kind, id AS entity_id, name FROM entities;
CREATE VIEW IF NOT EXISTS analytics_plays AS
SELECT p.game_id,p.play_id,p.sequence,g.season,g.phase,g.week,
       p.drive,p.quarter,p.down,p.yards_to_go,p.yards_gained,
       p.possession_team,p.defense_team,p.play_type,p.description,p.details
FROM game_plays p JOIN games g ON g.id=p.game_id;
"""


@contextmanager
def connect(root: Path):
    path = root / 'data' / 'football.db'
    path.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(path, timeout=30)
    db.row_factory = sqlite3.Row
    db.execute('PRAGMA foreign_keys=ON')
    try:
        yield db
    finally:
        db.close()


def initialize(root: Path):
    with connect(root) as db:
        version = db.execute('PRAGMA user_version').fetchone()[0]
        if version not in (0, 1, 2, 3, 4, SCHEMA_VERSION):
            raise ValueError(f'Unsupported database schema {version}')
        db.execute('PRAGMA journal_mode=WAL')
        if version < 4:
            db.execute('DROP VIEW IF EXISTS analytics_games')
            games_exists = db.execute(
                "SELECT 1 FROM sqlite_master WHERE type='table' AND name='games'").fetchone()
            if games_exists:
                columns = {row['name'] for row in db.execute('PRAGMA table_info(games)')}
                if 'kickoff_at' not in columns:
                    db.execute('ALTER TABLE games ADD COLUMN kickoff_at TEXT')
        db.executescript(SCHEMA)
        if version < 4:
            rows = db.execute(
                'SELECT id,details FROM games WHERE kickoff_at IS NULL').fetchall()
            for row in rows:
                kickoff_at = schedule_kickoff_at(json.loads(row['details']))
                if kickoff_at:
                    db.execute('UPDATE games SET kickoff_at=? WHERE id=?', (kickoff_at, row['id']))
        db.execute(f'PRAGMA user_version={SCHEMA_VERSION}')
        db.commit()


ANALYTICS_VIEWS = {
    'analytics_records', 'analytics_games', 'analytics_game_weather', 'analytics_entities',
    'analytics_plays',
}
ANALYTICS_VIRTUAL_TABLES = {'json_each', 'json_tree'}
ANALYTICS_FUNCTIONS = {
    'abs', 'avg', 'count', 'min', 'max', 'sum', 'total', 'round',
    'coalesce', 'ifnull', 'nullif', 'iif', 'lower', 'upper', 'length',
    'substr', 'substring', 'replace', 'trim', 'ltrim', 'rtrim', 'printf',
    'typeof', 'like', 'glob', 'date', 'time', 'datetime', 'julianday',
    'strftime', 'unixepoch', 'json_extract', 'json_type', 'json_array_length',
    'json_valid', 'group_concat', 'row_number', 'rank', 'dense_rank',
    'percent_rank', 'cume_dist', 'ntile', 'lag', 'lead', 'first_value',
    'last_value', 'nth_value',
}


def analytics_schema() -> dict:
    return {
        'views': {
            'analytics_plays': ['game_id', 'play_id', 'sequence', 'season', 'phase', 'week',
                'drive', 'quarter', 'down', 'yards_to_go', 'yards_gained',
                'possession_team', 'defense_team', 'play_type', 'description', 'details'],
            'analytics_records': ['id', 'kind', 'entity_id', 'name', 'position', 'team',
                'season', 'phase', 'scope', 'week', 'game_id', 'opponent', 'gameday',
                'weekday', 'gametime', 'stats'],
            'analytics_games': ['game_id', 'season', 'phase', 'week', 'home_team',
                'away_team', 'kickoff_at', 'gameday', 'weekday', 'gametime',
                'home_score', 'away_score'],
            'analytics_game_weather': ['game_id', 'stadium_id', 'stadium_name',
                'kickoff_at', 'roof', 'data_kind', 'source', 'weather_code', 'condition',
                'temperature_c', 'apparent_temperature_c', 'temperature_min_c',
                'temperature_max_c', 'precipitation_mm', 'rain_mm', 'snowfall_cm',
                'cloud_cover_percent', 'wind_speed_kph', 'wind_gust_kph',
                'model_elevation_m', 'venue_altitude_m', 'fetched_at', 'expires_at'],
            'analytics_entities': ['kind', 'entity_id', 'name'],
        },
        'notes': [
            "Statistics are JSON fields in analytics_records.stats.",
            "Use json_extract(stats, '$.passing_yards') to select a statistic.",
            "kind is player or team; scope is season or game; phase is REG or POST.",
            "Weather temperatures are Celsius, precipitation millimeters, snowfall centimeters, and wind kilometers per hour.",
            "analytics_plays contains all source rows (including no-play events); sequence is source order within a game, not the number of official snaps. Full play fields are in details JSON.",
        ],
    }


def run_analytics_query(root: Path, sql: str, *, row_limit: int = 5000, timeout: float = 2.0) -> dict:
    """Execute one bounded, read-only query against analytics views only."""
    query = sql.strip()
    if not query or len(query) > 20000:
        raise ValueError('Enter a SQL query no longer than 20,000 characters')
    database_path = (root / 'data' / 'football.db').resolve()
    started = time.monotonic()
    db = sqlite3.connect(f'file:{database_path}?mode=ro', uri=True, timeout=timeout)
    db.row_factory = sqlite3.Row
    db.enable_load_extension(False)
    db.setlimit(sqlite3.SQLITE_LIMIT_LENGTH, 4 * 1024 * 1024)
    db.execute('PRAGMA query_only=ON')
    db.execute('PRAGMA trusted_schema=OFF')

    def authorize(action, first, second, database_name, source):
        if action == sqlite3.SQLITE_SELECT or action == getattr(sqlite3, 'SQLITE_RECURSIVE', -1):
            return sqlite3.SQLITE_OK
        if action == sqlite3.SQLITE_READ:
            table = (first or '').lower()
            view = (source or '').lower()
            allowed = table in ANALYTICS_VIEWS or table in ANALYTICS_VIRTUAL_TABLES or view in ANALYTICS_VIEWS
            return sqlite3.SQLITE_OK if allowed else sqlite3.SQLITE_DENY
        if action == sqlite3.SQLITE_FUNCTION:
            function = (second or first or '').lower()
            return sqlite3.SQLITE_OK if function in ANALYTICS_FUNCTIONS else sqlite3.SQLITE_DENY
        return sqlite3.SQLITE_DENY

    def progress():
        return 1 if time.monotonic() - started > timeout else 0

    try:
        db.set_authorizer(authorize)
        db.set_progress_handler(progress, 1000)
        cursor = db.execute(query)
        if cursor.description is None:
            raise ValueError('Only SELECT and WITH queries are allowed')
        if len(cursor.description) > 100:
            raise ValueError('Queries may return at most 100 columns')
        raw_rows = []
        byte_count = 0
        for row in cursor:
            byte_count += sum(len(str(value).encode('utf-8')) for value in row)
            if byte_count > 4 * 1024 * 1024:
                raise ValueError('Query exceeded the 4 MiB result limit')
            raw_rows.append(row)
            if len(raw_rows) > row_limit:
                break
        truncated = len(raw_rows) > row_limit
        raw_rows = raw_rows[:row_limit]
        columns = [item[0] for item in cursor.description]
        rows = []
        for row in raw_rows:
            values = []
            for value in row:
                if isinstance(value, bytes):
                    value = f'<BLOB {len(value)} bytes>'
                elif isinstance(value, float) and (value != value or value in (float('inf'), float('-inf'))):
                    value = None
                values.append(value)
            rows.append(values)
        return {'columns': columns, 'rows': rows, 'truncated': truncated,
                'row_limit': row_limit, 'elapsed_ms': round((time.monotonic() - started) * 1000, 1)}
    except sqlite3.DatabaseError as exc:
        message = str(exc)
        if 'not authorized' in message.lower() or 'authorization denied' in message.lower():
            raise ValueError('Query denied: use one SELECT or WITH statement and only the documented analytics views') from exc
        if 'interrupted' in message.lower():
            raise ValueError(f'Query exceeded the {timeout:g}-second execution limit') from exc
        raise ValueError(f'SQL error: {message}') from exc
    finally:
        db.close()


def app_user(root: Path, username: str):
    with connect(root) as db:
        row = db.execute('SELECT * FROM app_users WHERE username=? COLLATE NOCASE', (username,)).fetchone()
    return dict(row) if row else None


def set_sleeper_user(root: Path, username: str, user_id: str, display_name: str):
    with connect(root) as db, db:
        db.execute('''UPDATE app_users SET sleeper_user_id=?, sleeper_display_name=?
            WHERE username=? COLLATE NOCASE''', (user_id, display_name, username))


FANTASY_METRICS = {
    'completions', 'attempts', 'passing_yards', 'passing_tds', 'passing_interceptions',
    'carries', 'rushing_yards', 'rushing_tds', 'receptions', 'targets', 'receiving_yards',
    'receiving_tds', 'fumbles_lost', 'fumbles_lost_total', 'fantasy_points',
    'fantasy_points_ppr', 'fg_made', 'fg_attempts', 'pat_made', 'def_sacks',
    'def_interceptions', 'def_fumbles', 'def_tds', 'special_teams_tds',
}


def _fantasy_stats(payload: str) -> dict:
    stats = json.loads(payload)
    return {key: value for key, value in stats.items() if key in FANTASY_METRICS and value is not None}


def fantasy_context(root: Path, season: int, week: int, sleeper_ids: list[str]) -> dict:
    """Join Sleeper IDs to locally imported nflverse stats and schedule rows."""
    wanted = set(sleeper_ids)
    result = {player_id: {'season_stats': {}, 'week_stats': {}, 'game': None, 'mapped': False}
              for player_id in wanted}
    entity_to_sleeper = {}
    with connect(root) as db:
        season_rows = db.execute('''SELECT entity_id,name,position,team,stats,details FROM records
            WHERE season=? AND phase='REG' AND kind='player' AND scope='season' ''', (season,)).fetchall()
        team_rows = db.execute('''SELECT entity_id,name,team,stats FROM records
            WHERE season=? AND phase='REG' AND kind='team' AND scope='season' ''', (season,)).fetchall()
        for row in season_rows:
            roster = json.loads(row['details']).get('roster', {})
            sleeper_id = str(roster.get('sleeper_id') or '')
            if sleeper_id and sleeper_id in wanted:
                entity_to_sleeper[row['entity_id']] = sleeper_id
                result[sleeper_id].update({'name': row['name'], 'position': row['position'],
                    'team': row['team'], 'season_stats': _fantasy_stats(row['stats']), 'mapped': True})
        for row in team_rows:
            sleeper_id = row['entity_id']
            if sleeper_id in wanted:
                entity_to_sleeper[row['entity_id']] = sleeper_id
                result[sleeper_id].update({'name': row['name'], 'position': 'DEF',
                    'team': row['team'], 'season_stats': _fantasy_stats(row['stats']), 'mapped': True})
        if entity_to_sleeper:
            placeholders = ','.join('?' for _ in entity_to_sleeper)
            rows = db.execute(f'''SELECT entity_id,stats FROM records WHERE season=? AND phase='REG'
                AND scope='game' AND week=? AND entity_id IN ({placeholders})''',
                [season, week, *entity_to_sleeper]).fetchall()
            for row in rows:
                result[entity_to_sleeper[row['entity_id']]]['week_stats'] = _fantasy_stats(row['stats'])
        games = db.execute('SELECT * FROM games WHERE season=? AND phase=\'REG\' AND week=?',
                           (season, week)).fetchall()
    games_by_team = {}
    for row in games:
        details = json.loads(row['details'])
        game = {'id': row['id'], 'week': row['week'], 'home': row['home_team'], 'away': row['away_team'],
                'kickoff_at': row['kickoff_at'],
                'gameday': details.get('gameday'), 'weekday': details.get('weekday'),
                'gametime': details.get('gametime'), 'home_score': details.get('home_score'),
                'away_score': details.get('away_score')}
        games_by_team[canonical_team(row['home_team'])] = game
        games_by_team[canonical_team(row['away_team'])] = game
    for player in result.values():
        if player.get('team'):
            player['game'] = games_by_team.get(canonical_team(player['team']))
    return {'players': result, 'games': list({game['id']: game for game in games_by_team.values()}.values())}


PLAYER_HISTORY_EXCLUDED = {
    'season', 'week', 'player_id', 'player_name', 'player_display_name', 'position',
    'position_group', 'headshot_url', 'season_type', 'recent_team', 'team',
    'opponent_team', 'game_id',
}


def _numeric_stats(payload: str) -> dict:
    stats = json.loads(payload)
    return {key: value for key, value in stats.items()
            if key not in PLAYER_HISTORY_EXCLUDED and isinstance(value, (int, float))
            and not isinstance(value, bool)}


def _player_history_payload(sleeper_id: str, kind: str, entity_id: str, rows) -> dict | None:
    seasons, weeks = [], []
    for row in rows:
        item = {'season': row['season'], 'phase': row['phase'], 'team': row['team'],
                'stats': _numeric_stats(row['stats'])}
        if row['scope'] == 'season':
            seasons.append(item)
            continue
        details = json.loads(row['details'])
        game = json.loads(row['game_details']) if row['game_details'] else {}
        item.update({'week': row['week'], 'game_id': row['game_id'],
                     'opponent': details.get('opponent'), 'gameday': game.get('gameday'),
                     'weekday': game.get('weekday'), 'gametime': game.get('gametime')})
        weeks.append(item)
    if not rows:
        return None
    latest = rows[-1]
    return {'sleeper_id': sleeper_id, 'entity_id': entity_id, 'kind': kind,
            'name': latest['name'], 'position': latest['position'] or ('DEF' if kind == 'team' else None),
            'current_team': latest['team'], 'seasons': seasons, 'weeks': weeks}


def player_histories(root: Path, sleeper_ids: list[str]) -> dict[str, dict | None]:
    """Resolve and load many Sleeper histories with one mapping scan and row query."""
    wanted = list(dict.fromkeys(map(str, sleeper_ids)))
    result = {sleeper_id: None for sleeper_id in wanted}
    if not wanted:
        return result
    placeholders = ','.join('?' for _ in wanted)
    identities: dict[str, tuple[str, str]] = {}
    with connect(root) as db:
        mapped = db.execute(f'''WITH matches AS (
            SELECT entity_id,CAST(json_extract(details,'$.roster.sleeper_id') AS TEXT) AS sleeper_id,
                   ROW_NUMBER() OVER (
                       PARTITION BY CAST(json_extract(details,'$.roster.sleeper_id') AS TEXT)
                       ORDER BY season DESC,id DESC
                   ) AS mapping_rank
            FROM records
            WHERE kind='player' AND scope='season'
              AND CAST(json_extract(details,'$.roster.sleeper_id') AS TEXT) IN ({placeholders})
        ) SELECT entity_id,sleeper_id FROM matches WHERE mapping_rank=1''', wanted).fetchall()
        for row in mapped:
            identities[row['sleeper_id']] = ('player', row['entity_id'])
        unresolved = [sleeper_id for sleeper_id in wanted if sleeper_id not in identities]
        if unresolved:
            unresolved_placeholders = ','.join('?' for _ in unresolved)
            direct = db.execute(f'''SELECT kind,id FROM entities
                WHERE id IN ({unresolved_placeholders}) AND kind IN ('player','team')''', unresolved).fetchall()
            for row in direct:
                identities[row['id']] = (row['kind'], row['id'])
        entity_keys = list(dict.fromkeys(identities.values()))
        conditions, parameters = [], []
        for kind in ('player', 'team'):
            ids = [entity_id for entity_kind, entity_id in entity_keys if entity_kind == kind]
            if ids:
                conditions.append(f"(r.kind=? AND r.entity_id IN ({','.join('?' for _ in ids)}))")
                parameters.extend([kind, *ids])
        rows = db.execute(f'''SELECT r.*,g.details AS game_details FROM records r
            LEFT JOIN games g ON g.id=r.game_id
            WHERE {' OR '.join(conditions)} ORDER BY r.season,r.week''', parameters).fetchall() if conditions else []
    grouped: dict[tuple[str, str], list] = {identity: [] for identity in entity_keys}
    for row in rows:
        grouped[(row['kind'], row['entity_id'])].append(row)
    for sleeper_id, (kind, entity_id) in identities.items():
        result[sleeper_id] = _player_history_payload(
            sleeper_id, kind, entity_id, grouped[(kind, entity_id)])
    return result


def player_history(root: Path, sleeper_id: str):
    """Return nflverse season and game history for a Sleeper player or team ID."""
    return player_histories(root, [sleeper_id])[str(sleeper_id)]


def player_search(root: Path, query: str, limit: int = 12) -> list[dict]:
    """Search the locally imported player directory using literal, parameterized text."""
    query = query.strip()
    if len(query) < 2:
        return []
    if len(query) > 60 or not 1 <= limit <= 30:
        raise ValueError('Invalid player search')
    escaped = query.replace('\\', '\\\\').replace('%', '\\%').replace('_', '\\_')
    contains, prefix = f'%{escaped}%', f'{escaped}%'
    with connect(root) as db:
        rows = db.execute('''WITH ranked AS (
            SELECT entity_id AS player_id,name,position,team,season AS latest_season,
                   MIN(season) OVER (PARTITION BY entity_id) AS first_season,
                   ROW_NUMBER() OVER (
                       PARTITION BY entity_id ORDER BY season DESC,id DESC
                   ) AS player_rank
            FROM records
            WHERE kind='player' AND scope='season' AND phase='REG'
        )
        SELECT player_id,name,position,team,first_season,latest_season
        FROM ranked
        WHERE player_rank=1
          AND (name LIKE ? ESCAPE '\\' OR team LIKE ? ESCAPE '\\')
        ORDER BY CASE WHEN name LIKE ? ESCAPE '\\' THEN 0 ELSE 1 END,name,player_id
        LIMIT ?''', (contains, contains, prefix, limit)).fetchall()
    return [dict(row) for row in rows]


def phase_for_game(row):
    return 'REG' if row['game_type'] == 'REG' else 'POST'


def schedule_kickoff_at(schedule: dict) -> str | None:
    """Convert nflverse's Eastern schedule date/time into an ISO UTC timestamp."""
    gameday, gametime = schedule.get('gameday'), schedule.get('gametime')
    if not gameday or not gametime:
        return None
    try:
        local = datetime.fromisoformat(f'{gameday}T{gametime}').replace(
            tzinfo=ZoneInfo('America/New_York'))
    except (TypeError, ValueError):
        return None
    return local.astimezone(timezone.utc).isoformat().replace('+00:00', 'Z')


def import_season(root, year, sources, selected_team='all', *, report=None):
    """Replace one season (or team slice) in one transaction; never sum rates."""
    from football.nflverse import normalize_row, TEAM_NAMES, NflverseError, _latest_rosters
    import hashlib

    games = {
        row['game_id']: row for row in sources['schedules']
        if str(row['season']) == str(year) and row['game_type'] in {'REG','WC','DIV','CON','SB'}
    }
    game_lookup = {}
    for game in games.values():
        for team in (game['home_team'], game['away_team']):
            key = (phase_for_game(game), int(game['week']), canonical_team(team))
            game_lookup.setdefault(key, []).append(game)
    roster = _latest_rosters(sources['rosters'])
    allowed = {r['team'] for r in sources['team_stats'] if r.get('team')}
    if not allowed:
        raise NflverseError(f'No team season statistics available for {year}; existing data preserved')
    selection = canonical_team(selected_team.upper())
    if selection != 'ALL' and selection not in allowed:
        raise NflverseError(f'Unknown team {selected_team!r}. Available: {", ".join(sorted(allowed))}')
    initialize(root)
    count = 0
    seen = set()
    with connect(root) as db, db:
        if selection == 'ALL':
            db.execute('DELETE FROM import_issues WHERE season=?',(year,))
        if selection == 'ALL':
            db.execute('DELETE FROM records WHERE season=?', (year,))
        else:
            db.execute('DELETE FROM records WHERE season=? AND team=?', (year, selection))
        for gid, g in games.items():
            db.execute('''INSERT INTO games
                (id,season,phase,week,home_team,away_team,kickoff_at,details)
                VALUES (?,?,?,?,?,?,?,?)
                ON CONFLICT(id) DO UPDATE SET details=excluded.details,
                week=excluded.week, home_team=excluded.home_team, away_team=excluded.away_team,
                kickoff_at=excluded.kickoff_at''',
                (gid, year, phase_for_game(g), int(g['week']), g['home_team'], g['away_team'],
                 schedule_kickoff_at(g), json.dumps(normalize_row(g))))
        for source, kind, scope, phase in (
            ('team_stats', 'team', 'season', 'REG'),
            ('player_stats', 'player', 'season', 'REG'),
            ('team_post', 'team', 'season', 'POST'),
            ('player_post', 'player', 'season', 'POST'),
            ('team_week', 'team', 'game', None),
            ('player_week', 'player', 'game', None),
        ):
            for row in sources.get(source, []):
                if int(row['season']) != year:
                    raise NflverseError(f'{source} contains a different season')
                team = row.get('team') or row.get('recent_team')
                if not team:
                    db.execute('INSERT INTO import_issues VALUES (?,?,?,?)',
                        (year,source,'Missing team; excluded from comparisons',json.dumps(row)))
                    continue
                if selection != 'ALL' and team != selection:
                    continue
                entity = row.get('player_id') if kind == 'player' else team
                if not entity:
                    db.execute('INSERT INTO import_issues VALUES (?,?,?,?)',
                        (year,source,'Missing player ID; excluded from comparisons',json.dumps(row)))
                    continue
                current_phase = phase or row['season_type']
                if row.get('season_type') != current_phase or current_phase not in {'REG','POST'}:
                    raise NflverseError(f'Unexpected phase in {source}')
                name = (row.get('player_display_name') or row.get('player_name') or entity) if kind == 'player' else historical_name(team,year,TEAM_NAMES.get(team, team))
                details = {'roster': normalize_row(roster.get(entity, {}))} if kind == 'player' and scope == 'season' else {}
                # Published player season totals may span trades: team is only
                # the source's most recent team, never a fabricated team split.
                if kind == 'player' and scope == 'season':
                    details['note'] = 'Full player season total; team is the most recent team in this period.'
                gid, week = None, None
                metrics = normalize_row(row)
                if scope == 'game':
                    week = int(row['week'])
                    candidates = game_lookup.get((current_phase, week, team), [])
                    gid = row.get('game_id')
                    if not gid and len(candidates) == 1:
                        gid = candidates[0]['game_id']
                    game = games.get(gid)
                    if not game or game not in candidates:
                        raise NflverseError(f'Cannot unambiguously link {entity}, {year} {current_phase} week {week} to a game')
                    opponent = game['away_team'] if team == canonical_team(game['home_team']) else game['home_team']
                    if row.get('opponent_team') and canonical_team(row['opponent_team']) != canonical_team(opponent):
                        raise NflverseError(f'Opponent mismatch for {entity} in {gid}')
                    details['opponent'] = opponent
                    if kind == 'team':
                        home = team == canonical_team(game['home_team'])
                        metrics['points_for'] = normalize_row(game).get('home_score' if home else 'away_score')
                        metrics['points_against'] = normalize_row(game).get('away_score' if home else 'home_score')
                elif kind == 'team':
                    summary = dict(wins=0, losses=0, ties=0, points_for=0, points_against=0)
                    for game in games.values():
                        if phase_for_game(game) != current_phase or team not in (canonical_team(game['home_team']),canonical_team(game['away_team'])):
                            continue
                        if game.get('home_score') in (None,'') or game.get('away_score') in (None,''):
                            continue
                        home = team == canonical_team(game['home_team'])
                        pf = int(float(game['home_score' if home else 'away_score']))
                        pa = int(float(game['away_score' if home else 'home_score']))
                        summary['wins' if pf > pa else 'losses' if pf < pa else 'ties'] += 1
                        summary['points_for'] += pf
                        summary['points_against'] += pa
                    metrics.update(summary)
                record_id = f'{kind}:{entity}:{year}:{current_phase}:{gid or "season"}'
                if record_id in seen:
                    raise NflverseError(f'Duplicate source stat line: {record_id}')
                seen.add(record_id)
                db.execute('INSERT INTO entities VALUES (?,?,?) ON CONFLICT(kind,id) DO UPDATE SET name=excluded.name', (kind, entity, name))
                db.execute('''INSERT INTO records VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
                    ON CONFLICT(id) DO UPDATE SET name=excluded.name,position=excluded.position,
                    team=excluded.team,week=excluded.week,stats=excluded.stats,details=excluded.details''',
                    (record_id, kind, entity, name, row.get('position'), team, year, current_phase, scope, week, gid, json.dumps(metrics, allow_nan=False), json.dumps(details, allow_nan=False)))
                count += 1
        play_report = {}
        if 'play_by_play' in sources:
            play_report = _import_game_plays(db, year, games, sources['play_by_play'], selection)
        for path in sources.get('_paths', []):
            metadata_path = path.with_name(path.name + '.metadata.json')
            metadata = json.loads(metadata_path.read_text()) if metadata_path.exists() else {}
            with path.open('rb') as source_file:
                checksum = hashlib.file_digest(source_file, 'sha256').hexdigest()
            db.execute('''INSERT INTO imports(season,filename,sha256,source_url) VALUES (?,?,?,?)
                ON CONFLICT(season,filename) DO UPDATE SET sha256=excluded.sha256,
                source_url=excluded.source_url,imported_at=CURRENT_TIMESTAMP''',
                (year,path.name,checksum,metadata.get('requested_url',metadata.get('source_url',''))))
    if report is not None:
        report.update(play_report)
    return count


def _import_game_plays(db, year, games, rows, selection):
    """Replace each represented game's source snapshot within the season transaction.

    Only one row is materialized at a time. Missing games are retained (a partial
    release must not erase unrelated history); represented games include source
    corrections and removals. The original file and all fields remain available.
    """
    from football.nflverse import NflverseError, normalize_row
    import math

    def number(row, field, integer=False, required=False):
        value = row.get(field)
        if value in (None, '') and not required:
            return None
        try:
            result = float(value)
            if not math.isfinite(result) or (integer and not result.is_integer()):
                raise ValueError()
            return int(result) if integer else result
        except (TypeError, ValueError, OverflowError) as exc:
            raise NflverseError(f'Invalid play-by-play {field}: {value!r}') from exc

    sequences, total, valid_rows = {}, 0, 0
    for row in rows:
        if number(row, 'season', integer=True, required=True) != year:
            raise NflverseError('Play-by-play contains a different season')
        phase = row.get('season_type')
        if phase == 'PRE':
            continue
        gid = row.get('game_id')
        game = games.get(gid)
        if not game or phase not in {'REG', 'POST'} or phase != phase_for_game(game):
            raise NflverseError(f'Cannot link play-by-play game {gid!r} to its schedule')
        if number(row, 'week', integer=True, required=True) != int(game['week']):
            raise NflverseError(f'Play-by-play week mismatch for {gid}')
        for field in ('home_team', 'away_team'):
            if row.get(field) and canonical_team(row[field]) != canonical_team(game[field]):
                raise NflverseError(f'Play-by-play team mismatch for {gid}')
        valid_rows += 1
        if selection != 'ALL' and selection not in {canonical_team(game['home_team']), canonical_team(game['away_team'])}:
            continue
        play_id = number(row, 'play_id', integer=True, required=True)
        if gid not in sequences:
            db.execute('DELETE FROM game_plays WHERE game_id=?', (gid,))
            sequences[gid] = 0
        sequences[gid] += 1
        try:
            db.execute('''INSERT INTO game_plays VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)''',
                (gid, play_id, sequences[gid], number(row, 'drive', integer=True),
                 number(row, 'qtr', integer=True), number(row, 'down', integer=True),
                 number(row, 'ydstogo'), number(row, 'yards_gained'),
                 canonical_team(row.get('posteam')) or None,
                 canonical_team(row.get('defteam')) or None, row.get('play_type') or None,
                 row.get('desc') or None, json.dumps(normalize_row(row), allow_nan=False)))
        except sqlite3.IntegrityError as exc:
            raise NflverseError(f'Duplicate or invalid play {play_id} in {gid}') from exc
        total += 1
    if not valid_rows:
        raise NflverseError('No regular/postseason play-by-play rows; existing data preserved')
    return {'plays': total, 'play_games': len(sequences)}


def weather_game(root: Path, game_id: str) -> dict | None:
    """Return the schedule fields needed to resolve weather for one game."""
    with connect(root) as db:
        row = db.execute('SELECT * FROM games WHERE id=?', (game_id,)).fetchone()
    if not row:
        return None
    result = dict(row)
    result['details'] = json.loads(result['details'])
    return result


def cached_game_weather(root: Path, game_id: str) -> dict | None:
    with connect(root) as db:
        row = db.execute('SELECT * FROM game_weather WHERE game_id=?', (game_id,)).fetchone()
    if not row:
        return None
    result = dict(row)
    result['raw'] = json.loads(result.pop('raw_json'))
    return result


def save_game_weather(root: Path, payload: dict, venue: dict | None = None) -> dict:
    """Atomically upsert a venue and its latest canonical game-weather record."""
    columns = [
        'game_id', 'stadium_id', 'stadium_name', 'kickoff_at', 'roof', 'data_kind',
        'source', 'weather_code', 'condition', 'temperature_c',
        'apparent_temperature_c', 'temperature_min_c', 'temperature_max_c',
        'precipitation_mm', 'rain_mm', 'snowfall_cm', 'cloud_cover_percent',
        'wind_speed_kph', 'wind_gust_kph', 'model_elevation_m', 'venue_altitude_m',
        'fetched_at', 'expires_at', 'raw_json',
    ]
    values = dict(payload)
    values['raw_json'] = json.dumps(values.pop('raw', {}), allow_nan=False)
    with connect(root) as db, db:
        if venue:
            db.execute('''INSERT INTO stadiums
                (id,name,latitude,longitude,timezone,altitude_m)
                VALUES (?,?,?,?,?,?)
                ON CONFLICT(id) DO UPDATE SET name=excluded.name,
                latitude=excluded.latitude,longitude=excluded.longitude,
                timezone=excluded.timezone,altitude_m=COALESCE(excluded.altitude_m,stadiums.altitude_m),
                updated_at=CURRENT_TIMESTAMP''',
                (venue['id'], venue['name'], venue['latitude'], venue['longitude'],
                 venue['timezone'], venue.get('altitude_m')))
        placeholders = ','.join('?' for _ in columns)
        updates = ','.join(f'{column}=excluded.{column}' for column in columns if column != 'game_id')
        db.execute(f'''INSERT INTO game_weather ({','.join(columns)}) VALUES ({placeholders})
            ON CONFLICT(game_id) DO UPDATE SET {updates}''',
            [values.get(column) for column in columns])
    return cached_game_weather(root, payload['game_id'])


def catalog(root):
    with connect(root) as db:
        rows = db.execute('''SELECT season,phase,scope,COUNT(*) AS records,
            MAX(week) AS latest_week FROM records GROUP BY season,phase,scope
            ORDER BY season DESC,phase DESC''').fetchall()
        updated = db.execute('SELECT MAX(imported_at) FROM imports').fetchone()[0]
        issues = db.execute('SELECT COUNT(*) FROM import_issues').fetchone()[0]
    return {'coverage': [dict(r) for r in rows], 'updated_at': updated, 'excluded_rows':issues}


def periods(root, season, phase):
    with connect(root) as db:
        rows = db.execute('''SELECT DISTINCT g.* FROM games g JOIN records r ON r.game_id=g.id
            WHERE r.season=? AND r.phase=? ORDER BY g.week,g.id''', (season,phase)).fetchall()
    games = []
    for row in rows:
        g = json.loads(row['details'])
        games.append({'id': row['id'], 'week': row['week'], 'home':row['home_team'],
            'away':row['away_team'], 'date':g.get('gameday'),
            'home_score':g.get('home_score'), 'away_score':g.get('away_score')})
    return {'weeks':sorted({g['week'] for g in games}), 'games': games}


def search(root, *, season, phase='REG', kind='player', mode='season', week=None, game=None, q='', offset=0):
    if kind not in {'team','player'} or phase not in {'REG','POST'} or mode not in {'season','week','game'}:
        raise ValueError('Invalid comparison type or period')
    clauses = ['season=?','phase=?','kind=?','scope=?']
    args = [season,phase,kind,'season' if mode == 'season' else 'game']
    if mode == 'week':
        if week is None: raise ValueError('Select a week')
        clauses.append('week=?'); args.append(week)
    if mode == 'game':
        if not game: raise ValueError('Select a game')
        clauses.append('game_id=?'); args.append(game)
    if q:
        clauses.append("(name LIKE ? ESCAPE '\\' OR team LIKE ? ESCAPE '\\')")
        pattern = '%' + q.replace('\\','\\\\').replace('%','\\%').replace('_','\\_') + '%'
        args.extend([pattern,pattern])
    where = ' AND '.join(clauses)
    with connect(root) as db:
        total = db.execute('SELECT COUNT(*) FROM records WHERE '+where,args).fetchone()[0]
        rows = db.execute('''SELECT id,kind,entity_id,name,position,team,season,phase,scope,week,game_id
            FROM records WHERE '''+where+' ORDER BY name,team,id LIMIT 30 OFFSET ?',[*args,offset]).fetchall()
    return {'results':[dict(r) for r in rows], 'total':total, 'offset':offset}


def detail(root, record_id):
    with connect(root) as db:
        row = db.execute('SELECT * FROM records WHERE id=?',(record_id,)).fetchone()
        game = db.execute('SELECT details FROM games WHERE id=?',(row['game_id'],)).fetchone() if row and row['game_id'] else None
    if not row: return None
    result = dict(row)
    result['stats'] = json.loads(result['stats'])
    result['details'] = json.loads(result['details'])
    if game:
        result['details']['game'] = json.loads(game['details'])
    return result
