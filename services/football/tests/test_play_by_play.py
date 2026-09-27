import csv
import gzip
import io
import json
from copy import deepcopy

import pytest
import requests

from football.database import connect, import_season, initialize, run_analytics_query
from football.nflverse import DATASETS, NflverseClient, NflverseError, iter_csv_file, sync_year
from test_database import sources


def play(gid='2025_01_NE_BUF', play_id='36', **fields):
    return dict(season='2025', season_type='REG', week='1', game_id=gid,
                play_id=play_id, drive='1', qtr='1', down='2', ydstogo='6',
                yards_gained='10', posteam='NE', defteam='BUF', play_type='pass',
                desc='Example completed pass for 10 yards', passer_player_id='00-001',
                old_game_id='0012345678', air_yards='7', **fields)


def dataset():
    data = sources()
    first = play()
    timeout = {**play(play_id='51'), 'play_type': 'no_play', 'down': '', 'drive': '',
               'yards_gained': '0', 'desc': 'Timeout'}
    post = {**play(gid='2025_19_BUF_NE'), 'season_type': 'POST', 'week': '19'}
    data['play_by_play'] = [first, timeout, post]
    return data


def stored(root):
    with connect(root) as db:
        return [dict(row) for row in db.execute('SELECT * FROM game_plays ORDER BY game_id,sequence')]


def test_game_storage_corrections_source_fields_and_analytics(tmp_path):
    data, report = dataset(), {}
    import_season(tmp_path, 2025, data, report=report)
    assert report == {'plays': 3, 'play_games': 2}
    before = stored(tmp_path)
    assert before[0]['yards_gained'] == 10
    assert before[1]['down'] is None
    details = json.loads(before[0]['details'])
    assert details['old_game_id'] == '0012345678'
    assert details['passer_player_id'] == '00-001'
    assert details['air_yards'] == 7
    import_season(tmp_path, 2025, dataset())
    assert stored(tmp_path) == before
    data['play_by_play'][0]['yards_gained'] = '11'
    data['play_by_play'].pop(1)  # Source removed an event.
    import_season(tmp_path, 2025, data)
    assert len(stored(tmp_path)) == 2
    assert stored(tmp_path)[0]['yards_gained'] == 11
    result = run_analytics_query(tmp_path, """SELECT sequence,yards_gained,
        json_extract(details,'$.air_yards') FROM analytics_plays
        WHERE game_id='2025_01_NE_BUF' ORDER BY sequence""")
    assert result['rows'] == [[1, 11, 7]]
    with connect(tmp_path) as db:
        assert not db.execute('PRAGMA foreign_key_check').fetchall()


@pytest.mark.parametrize('mutation', ['duplicate', 'game', 'season', 'week', 'phase', 'team', 'id', 'nan', 'empty', 'broken_stream'])
def test_invalid_play_import_rolls_back_stats_and_plays(tmp_path, mutation):
    import_season(tmp_path, 2025, dataset())
    before = stored(tmp_path)
    data = dataset()
    data['team_stats'][0]['passing_yards'] = '999'
    row = data['play_by_play'][-1]
    if mutation == 'duplicate': data['play_by_play'].append(deepcopy(row))
    if mutation == 'game': row['game_id'] = 'missing'
    if mutation == 'season': row['season'] = '2024'
    if mutation == 'week': row['week'] = '2'
    if mutation == 'phase': row['season_type'] = 'REG'
    if mutation == 'team': row['home_team'] = 'KC'
    if mutation == 'id': row['play_id'] = '1.5'
    if mutation == 'nan': row['yards_gained'] = 'NaN'
    if mutation == 'empty': data['play_by_play'] = []
    if mutation == 'broken_stream':
        def broken():
            yield play()
            raise NflverseError('Truncated input')
        data['play_by_play'] = broken()
    with pytest.raises(NflverseError):
        import_season(tmp_path, 2025, data)
    assert stored(tmp_path) == before
    with connect(tmp_path) as db:
        stats = db.execute("SELECT stats FROM records WHERE kind='team' AND team='BUF' AND scope='season' AND phase='REG'").fetchone()[0]
        assert json.loads(stats)['passing_yards'] == 250


def test_missing_play_source_and_unrepresented_games_preserve_history(tmp_path):
    import_season(tmp_path, 2025, dataset())
    before = stored(tmp_path)
    import_season(tmp_path, 2025, sources())
    assert stored(tmp_path) == before
    data = dataset()
    data['play_by_play'] = data['play_by_play'][:2]
    import_season(tmp_path, 2025, data)
    assert stored(tmp_path) == before
    import_season(tmp_path, 2024, sources(2024))
    assert stored(tmp_path) == before


def test_team_slice_preserves_other_games_and_supports_interleaved_rows(tmp_path):
    data = dataset()
    unrelated = {**data['schedules'][0], 'game_id': '2025_01_KC_DEN', 'home_team': 'DEN', 'away_team': 'KC'}
    data['schedules'].append(unrelated)
    data['play_by_play'].insert(1, {**play(gid=unrelated['game_id']), 'posteam': 'KC', 'defteam': 'DEN'})
    import_season(tmp_path, 2025, data)
    data['play_by_play'][1]['yards_gained'] = '99'
    report = {}
    import_season(tmp_path, 2025, data, 'NE', report=report)
    assert report == {'plays': 3, 'play_games': 2}
    assert next(row for row in stored(tmp_path) if row['game_id'] == unrelated['game_id'])['yards_gained'] == 10


def test_schema_four_upgrade_retains_existing_data(tmp_path):
    import_season(tmp_path, 2025, sources())
    with connect(tmp_path) as db, db:
        db.execute('DROP VIEW analytics_plays')
        db.execute('DROP TABLE game_plays')
        db.execute('PRAGMA user_version=4')
    initialize(tmp_path)
    with connect(tmp_path) as db:
        assert db.execute('PRAGMA user_version').fetchone()[0] == 5
        assert db.execute('SELECT count(*) FROM records').fetchone()[0] > 0
        assert db.execute('SELECT count(*) FROM game_plays').fetchone()[0] == 0


def csv_bytes(rows):
    buffer = io.StringIO()
    writer = csv.DictWriter(buffer, fieldnames=list(rows[0]))
    writer.writeheader()
    writer.writerows(rows)
    return buffer.getvalue().encode()


class Response:
    url = 'https://example.test/source'
    headers = {'content-type': 'application/octet-stream'}

    def __init__(self, payload): self.payload = payload
    def __enter__(self): return self
    def __exit__(self, *args): pass
    def raise_for_status(self): pass
    def iter_content(self, size):
        for offset in range(0, len(self.payload), 7):
            yield self.payload[offset:offset + 7]


def test_streamed_download_validation_preserves_cache_on_bad_refresh(tmp_path, monkeypatch):
    client = NflverseClient(tmp_path)
    payload = gzip.compress(csv_bytes([play()]))
    monkeypatch.setattr(client.session, 'get', lambda *args, **kwargs: Response(payload))
    path = client.fetch('pbp', 'play_by_play_2025.csv.gz', 2025)
    assert list(iter_csv_file(path))[0]['yards_gained'] == '10'
    metadata = path.with_name(path.name + '.metadata.json').read_bytes()
    for invalid in (b'<html>error</html>', gzip.compress(b'season,play_id\n2025,36\n'),
                    gzip.compress(csv_bytes([play()]))[:-8]):
        monkeypatch.setattr(client.session, 'get', lambda *args, **kwargs: Response(invalid))
        with pytest.raises(NflverseError):
            client.fetch('pbp', path.name, 2025, refresh=True)
        assert path.read_bytes() == payload
        assert path.with_name(path.name + '.metadata.json').read_bytes() == metadata
    assert sorted(p.name for p in path.parent.iterdir()) == [path.name, path.name + '.metadata.json']


def cache_sources(root):
    data = dataset()
    data['schedules'] = data['schedules'][:1]  # No postseason fetch in this fixture.
    data['team_week'] = data['team_week'][:2]
    data['player_week'] = data['player_week'][:1]
    data['play_by_play'] = data['play_by_play'][:2]
    data['rosters'] = [{'season': '2025', 'team': 'NE', 'gsis_id': '00-001'}]
    base = root / 'raw' / 'nflverse' / '2025'
    base.mkdir(parents=True)
    for key, (_, filename) in DATASETS.items():
        path = base / filename.format(year=2025)
        content = csv_bytes(data[key])
        path.write_bytes(gzip.compress(content) if path.suffix == '.gz' else content)
    return base


def test_sync_offline_pbp_optional_and_online_fetch_wired(tmp_path, monkeypatch):
    base = cache_sources(tmp_path)
    report = sync_year(tmp_path, 2025, offline=True)
    assert report['plays'] == 2 and report['play_games'] == 1
    assert not report['warnings']
    calls = []

    def fetch(self, tag, filename, year, refresh=False):
        calls.append((tag, filename, year, refresh))
        return base / filename

    monkeypatch.setattr(NflverseClient, 'fetch', fetch)
    report = sync_year(tmp_path, 2025, refresh=True)
    assert ('pbp', 'play_by_play_2025.csv.gz', 2025, True) in calls
    before = stored(tmp_path)
    (base / 'play_by_play_2025.csv.gz').unlink()
    report = sync_year(tmp_path, 2025, offline=True)
    assert report['warnings'] and report['plays'] == 0
    assert stored(tmp_path) == before


@pytest.mark.parametrize('status', [404, 500])
def test_missing_release_warns_but_server_errors_fail(tmp_path, monkeypatch, status):
    base = cache_sources(tmp_path)

    def fetch(self, tag, filename, year, refresh=False):
        if tag == 'pbp':
            response = requests.Response()
            response.status_code = status
            try:
                raise requests.HTTPError(response=response)
            except requests.HTTPError as exc:
                raise NflverseError('Download failed') from exc
        return base / filename

    monkeypatch.setattr(NflverseClient, 'fetch', fetch)
    if status == 404:
        report = sync_year(tmp_path, 2025, refresh=True)
        assert report['records'] > 0 and report['warnings'] and report['plays'] == 0
    else:
        with pytest.raises(NflverseError):
            sync_year(tmp_path, 2025, refresh=True)


