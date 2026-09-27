from datetime import datetime, timezone
import json
import sqlite3

from football.database import SCHEMA_VERSION, connect, initialize, run_analytics_query, schedule_kickoff_at
from football.weather import FORECAST_URL, HISTORICAL_URL, OpenMeteoWeather


class FakeResponse:
    def __init__(self, payload):
        self.payload = payload

    def raise_for_status(self):
        return None

    def json(self):
        return self.payload


class FakeSession:
    def __init__(self, payload):
        self.payload = payload
        self.headers = {}
        self.calls = []

    def get(self, url, params, timeout):
        self.calls.append((url, params, timeout))
        return FakeResponse(self.payload)


def insert_game(root, *, game_id='2025_01_NE_BUF', gameday='2025-09-10',
                gametime='13:20', stadium_id='BUF00', stadium='Highmark Stadium',
                roof='outdoors'):
    initialize(root)
    details = {'gameday': gameday, 'gametime': gametime, 'stadium_id': stadium_id,
               'stadium': stadium, 'roof': roof}
    kickoff_at = schedule_kickoff_at(details)
    with connect(root) as db, db:
        db.execute('''INSERT INTO games
            (id,season,phase,week,home_team,away_team,kickoff_at,details)
            VALUES (?,?,?,?,?,?,?,?)''',
            (game_id, 2025, 'REG', 1, 'BUF', 'NE', kickoff_at, json.dumps(details)))
    return game_id


def hourly_payload():
    return {
        'elevation': 178.0,
        'hourly': {
            'time': [f'2025-09-10T{hour:02d}:00' for hour in range(17, 23)],
            'temperature_2m': [20, 19, 18, 17, 16, 15],
            'apparent_temperature': [19, 18, 17, 16, 15, 14],
            'precipitation': [0.2, 0.5, 0.0, 0.0, 0.0, 0.1],
            'rain': [0.2, 0.5, 0.0, 0.0, 0.0, 0.1],
            'snowfall': [0, 0, 0, 0, 0, 0],
            'weather_code': [61, 63, 3, 3, 2, 61],
            'cloud_cover': [90, 95, 92, 88, 70, 75],
            'wind_speed_10m': [10, 12, 14, 11, 9, 8],
            'wind_gusts_10m': [18, 22, 25, 20, 16, 14],
        },
    }


def test_schedule_kickoff_is_saved_as_utc():
    assert schedule_kickoff_at({'gameday': '2025-09-10', 'gametime': '13:20'}) == \
        '2025-09-10T17:20:00Z'
    assert schedule_kickoff_at({'gameday': '2025-09-10'}) is None


def test_historical_weather_is_fetched_once_and_saved(tmp_path):
    game_id = insert_game(tmp_path)
    session = FakeSession(hourly_payload())
    service = OpenMeteoWeather(
        tmp_path, session=session,
        now=lambda: datetime(2025, 9, 11, 12, tzinfo=timezone.utc))

    first = service.game(game_id)
    second = service.game(game_id)

    assert first['cached'] is False and second['cached'] is True
    assert len(session.calls) == 1
    assert session.calls[0][0] == HISTORICAL_URL
    assert session.calls[0][1]['timezone'] == 'UTC'
    weather = first['weather']
    assert weather['data_kind'] == 'historical'
    assert weather['condition'] == 'Rain'
    assert weather['temperature_c'] == 20
    assert weather['temperature_min_c'] == 15
    assert weather['precipitation_mm'] == 0.6
    assert weather['cloud_cover_percent'] == 85.0
    assert weather['wind_gust_kph'] == 25
    assert weather['model_elevation_m'] == 178
    assert first['attribution']['name'] == 'Open-Meteo'
    with connect(tmp_path) as db:
        stored = db.execute(
            'SELECT source,raw_json FROM game_weather WHERE game_id=?', (game_id,)).fetchone()
        assert stored['source'] == 'open-meteo'
        assert json.loads(stored['raw_json'])['response']['elevation'] == 178
    analytics = run_analytics_query(
        tmp_path, 'SELECT game_id,condition,rain_mm FROM analytics_game_weather')
    assert analytics['rows'] == [[game_id, 'Rain', 0.6]]


def test_closed_roof_is_cached_without_weather_request(tmp_path):
    game_id = insert_game(
        tmp_path, game_id='2025_01_DET_MIN', stadium_id='DET00',
        stadium='Ford Field', roof='dome')
    session = FakeSession(hourly_payload())
    service = OpenMeteoWeather(
        tmp_path, session=session,
        now=lambda: datetime(2025, 9, 1, tzinfo=timezone.utc))

    result = service.game(game_id)

    assert session.calls == []
    assert result['weather']['data_kind'] == 'indoor'
    assert result['weather']['condition'] == 'Indoor'
    assert result['weather']['precipitation_mm'] == 0


def test_upcoming_weather_uses_expiring_forecast(tmp_path):
    game_id = insert_game(tmp_path)
    session = FakeSession(hourly_payload())
    service = OpenMeteoWeather(
        tmp_path, session=session,
        now=lambda: datetime(2025, 9, 9, 12, tzinfo=timezone.utc))

    result = service.game(game_id)

    assert session.calls[0][0] == FORECAST_URL
    assert result['weather']['data_kind'] == 'forecast'
    assert result['weather']['expires_at'] == '2025-09-09T15:00:00Z'


def test_version_three_database_backfills_kickoff(tmp_path):
    path = tmp_path / 'data' / 'football.db'
    path.parent.mkdir(parents=True)
    db = sqlite3.connect(path)
    db.execute('''CREATE TABLE games (
        id TEXT PRIMARY KEY, season INTEGER, phase TEXT, week INTEGER,
        home_team TEXT, away_team TEXT, details TEXT)''')
    details = json.dumps({'gameday': '2025-12-01', 'gametime': '20:15'})
    db.execute("INSERT INTO games VALUES ('game',2025,'REG',13,'NE','NYG',?)", (details,))
    db.execute('PRAGMA user_version=3')
    db.commit()
    db.close()

    initialize(tmp_path)

    with connect(tmp_path) as migrated:
        assert migrated.execute('PRAGMA user_version').fetchone()[0] == SCHEMA_VERSION
        kickoff = migrated.execute(
            "SELECT kickoff_at FROM games WHERE id='game'").fetchone()[0]
        assert kickoff == '2025-12-02T01:15:00Z'
