from copy import deepcopy
import json

import pytest

from football.database import (
    app_user, catalog, connect, detail, fantasy_context, import_season, initialize,
    periods, player_histories, player_history, player_search, run_analytics_query, search, set_sleeper_user,
)
from football.nflverse import NflverseError


def sources(year=2025):
    def stat(team, phase='REG', player=None, week=None, game_id=None):
        row = {'season':str(year), 'season_type':phase, 'team':team,
               'passing_yards':'250', 'passing_cpoe':'1.2e-3', 'fg_pct':'', 'fantasy_points':'20'}
        if player:
            row.update(player_id=player, player_display_name='Example QB', position='QB')
        if week:
            row.update(week=str(week), game_id=game_id)
        else:
            row['games']='1'
        return row
    gid = f'{year}_01_NE_BUF'
    post = f'{year}_19_BUF_NE'
    schedules = [
        dict(game_id=gid,season=str(year),week='1',game_type='REG',home_team='BUF',away_team='NE',home_score='20',away_score='24',gameday=f'{year}-09-10'),
        dict(game_id=post,season=str(year),week='19',game_type='WC',home_team='NE',away_team='BUF',home_score='7',away_score='21',gameday=f'{year+1}-01-12'),
    ]
    return {
        'schedules':schedules, 'rosters':[],
        'team_stats':[stat('BUF'),stat('NE')],
        'player_stats':[stat('NE',player='00-001')],
        'team_week':[stat('BUF',week=1,game_id=gid),stat('NE',week=1,game_id=gid),stat('BUF','POST',week=19,game_id=post)],
        # Same player changed teams. Preserve the game team, not recent_team.
        'player_week':[stat('NE',player='00-001',week=1,game_id=gid),stat('BUF','POST',player='00-001',week=19,game_id=post)],
        'player_post':[stat('BUF','POST',player='00-001')],
        'team_post':[stat('BUF','POST')],
    }


def test_week_and_game_resolve_to_same_statline_and_phase_is_separate(tmp_path):
    import_season(tmp_path,2025,sources())
    week = search(tmp_path,season=2025,mode='week',week=1)
    game = search(tmp_path,season=2025,mode='game',game='2025_01_NE_BUF')
    assert week['results'] == game['results']
    record = detail(tmp_path,week['results'][0]['id'])
    assert record['stats']['passing_cpoe'] == .0012
    assert record['stats']['fg_pct'] is None
    assert record['details']['opponent'] == 'BUF'
    assert search(tmp_path,season=2025,mode='week',week=2)['total'] == 0  # bye/no fabricated zero
    assert search(tmp_path,season=2025,mode='week',week=19)['total'] == 0
    playoff = search(tmp_path,season=2025,phase='POST',mode='week',week=19)['results'][0]
    assert playoff['team'] == 'BUF'
    assert playoff['entity_id'] == record['entity_id']
    assert periods(tmp_path,2025,'POST')['weeks'] == [19]


def test_idempotent_import_corrections_and_other_years_survive(tmp_path):
    original = sources()
    count = import_season(tmp_path,2025,original)
    import_season(tmp_path,2024,sources(2024))
    original['player_week'][0]['passing_yards']='300'
    assert import_season(tmp_path,2025,original) == count
    results = search(tmp_path,season=2025,mode='week',week=1)['results']
    assert detail(tmp_path,results[0]['id'])['stats']['passing_yards'] == 300
    assert search(tmp_path,season=2024)['total'] == 1
    with connect(tmp_path) as db:
        assert db.execute('PRAGMA foreign_key_check').fetchall() == []
        assert db.execute('SELECT count(*) FROM records WHERE season=2025').fetchone()[0] == count


def test_bad_game_link_rolls_back_entire_season(tmp_path):
    import_season(tmp_path,2025,sources())
    before = catalog(tmp_path)
    bad = sources()
    bad['player_week'][0]['game_id'] = 'missing'
    with pytest.raises(NflverseError,match='unambiguously'):
        import_season(tmp_path,2025,bad)
    assert catalog(tmp_path) == before
    assert search(tmp_path,season=2025,mode='week',week=1)['total'] == 1


def test_team_selection_keeps_other_teams_and_all_metrics(tmp_path):
    import_season(tmp_path,2025,sources())
    before = search(tmp_path,season=2025,kind='team',q='BUF')['results'][0]
    changed = sources()
    changed['team_stats'][1]['passing_yards'] = '999'
    import_season(tmp_path,2025,changed,selected_team='NE')
    assert detail(tmp_path,before['id'])['stats']['passing_yards'] == 250
    record = search(tmp_path,season=2025,kind='team',q='NE')['results'][0]
    stats = detail(tmp_path,record['id'])['stats']
    assert stats['passing_yards'] == 999
    assert stats['wins'] == 1 and stats['points_for'] == 24


def test_missing_identifiers_are_audited_and_search_is_literal(tmp_path):
    data = sources()
    bad = deepcopy(data['team_stats'][0]); bad['team']=''
    data['team_stats'].append(bad)
    import_season(tmp_path,2025,data)
    assert catalog(tmp_path)['excluded_rows'] == 1
    assert search(tmp_path,season=2025,q="%' OR 1=1 --")['total'] == 0
    assert search(tmp_path,season=2025,q='Example')['total'] == 1


def test_game_without_id_links_only_when_unique(tmp_path):
    data = sources()
    data['player_week'][0].pop('game_id')
    import_season(tmp_path,2025,data)
    assert search(tmp_path,season=2025,mode='week',week=1)['total'] == 1
    duplicate = deepcopy(data['schedules'][0]); duplicate['game_id']='another'
    data['schedules'].append(duplicate)
    with pytest.raises(NflverseError,match='unambiguously'):
        import_season(tmp_path,2025,data)


def test_relocated_team_code_matches_historical_schedule(tmp_path):
    data = sources(2010)
    for rows in data.values():
        for row in rows:
            for key in ('team','home_team','away_team'):
                if row.get(key) == 'NE': row[key] = 'LV' if key == 'team' else 'OAK'
    import_season(tmp_path,2010,data)
    team = search(tmp_path,season=2010,kind='team',q='Oakland')['results'][0]
    assert team['name'] == 'Oakland Raiders'
    assert detail(tmp_path,team['id'])['stats']['wins'] == 1
    assert search(tmp_path,season=2010,mode='week',week=1)['results'][0]['team'] == 'LV'


def test_empty_or_duplicate_source_cannot_replace_valid_import(tmp_path):
    import_season(tmp_path,2025,sources())
    before = catalog(tmp_path)
    data = sources(); data['team_stats']=[]
    with pytest.raises(NflverseError,match='No team'):
        import_season(tmp_path,2025,data)
    data = sources(); data['player_week'].append(data['player_week'][0])
    with pytest.raises(NflverseError,match='Duplicate'):
        import_season(tmp_path,2025,data)
    assert catalog(tmp_path) == before


def test_deployed_dataset_does_not_seed_local_accounts(tmp_path):
    initialize(tmp_path)
    assert app_user(tmp_path, 'westin') is None


def test_fantasy_context_joins_sleeper_id_to_stats_and_schedule(tmp_path):
    data = sources()
    data['rosters'] = [{'season':'2025', 'team':'NE', 'week':'18', 'gsis_id':'00-001',
                        'sleeper_id':'9876', 'full_name':'Example QB', 'position':'QB'}]
    data['schedules'][0].update(weekday='Wednesday', gametime='20:00')
    import_season(tmp_path, 2025, data)
    context = fantasy_context(tmp_path, 2025, 1, ['9876', 'BUF', 'missing'])
    player = context['players']['9876']
    assert player['mapped'] is True
    assert player['week_stats']['passing_yards'] == 250
    assert player['game']['home'] == 'BUF'
    assert player['game']['kickoff_at'] == '2025-09-11T00:00:00Z'
    assert context['players']['BUF']['mapped'] is True
    assert context['players']['missing']['mapped'] is False
    history = player_history(tmp_path, '9876')
    assert history['entity_id'] == '00-001'
    assert history['seasons'][0]['stats']['passing_yards'] == 250
    assert history['weeks'][0]['opponent'] == 'BUF'
    assert player_history(tmp_path, 'not-mapped') is None
    histories = player_histories(tmp_path, ['9876', 'BUF', 'missing'])
    assert histories['9876']['entity_id'] == '00-001'
    assert histories['BUF']['kind'] == 'team'
    assert histories['missing'] is None


def test_player_search_is_literal_and_history_accepts_local_player_id(tmp_path):
    import_season(tmp_path, 2025, sources())
    assert player_search(tmp_path, 'Example') == [{
        'player_id': '00-001', 'name': 'Example QB', 'position': 'QB', 'team': 'NE',
        'first_season': 2025, 'latest_season': 2025,
    }]
    assert player_search(tmp_path, 'NE')[0]['player_id'] == '00-001'
    assert player_search(tmp_path, "%' OR 1=1 --") == []
    assert player_search(tmp_path, '_') == []
    assert player_search(tmp_path, 'E') == []
    assert player_history(tmp_path, '00-001')['name'] == 'Example QB'


def test_analytics_query_is_read_only_and_restricted_to_safe_views(tmp_path):
    import_season(tmp_path, 2025, sources())
    result = run_analytics_query(tmp_path, """SELECT season,name,
        json_extract(stats,'$.passing_yards') AS yards FROM analytics_records
        WHERE kind='team' AND scope='game' AND week=1 ORDER BY name""")
    assert result['columns'] == ['season', 'name', 'yards']
    assert result['rows'] == [[2025, 'Buffalo Bills', 250], [2025, 'New England Patriots', 250]]
    for sql in ('SELECT * FROM app_users', 'SELECT * FROM records',
                "UPDATE records SET name='bad'", 'PRAGMA table_info(records)',
                'SELECT * FROM sqlite_master',
                'SELECT * FROM analytics_records WHERE EXISTS (SELECT 1 FROM app_users)',
                "ATTACH DATABASE '/tmp/query-lab.db' AS outside",
                "SELECT load_extension('anything')", 'SELECT randomblob(100)',
                'SELECT * FROM analytics_records; SELECT 1'):
        with pytest.raises(ValueError):
            run_analytics_query(tmp_path, sql)
