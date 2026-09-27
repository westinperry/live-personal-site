import json
from types import SimpleNamespace

import pytest

from football import replay
from football.database import connect, import_season, initialize
from football.server import AppHandler
from test_play_by_play import dataset


INFO = {'id': '2025_01_NE_BUF', 'home_team': 'BUF', 'away_team': 'NE', 'season': 2025,
        'phase': 'REG', 'week': 1, 'kickoff_at': None}


def event(**fields):
    return {'posteam': 'NE', 'defteam': 'BUF', 'play_type': 'pass', 'qtr': 1, 'time': '12:00',
            'down': 2, 'ydstogo': 6, 'yardline_100': 70, 'yards_gained': 10,
            'pass_attempt': 1, 'complete_pass': 1, 'passing_yards': 10, 'receiving_yards': 10,
            'passer_player_id': 'qb', 'passer_player_name': 'Quarterback',
            'receiver_player_id': 'wr', 'receiver_player_name': 'Receiver',
            'posteam_score_post': 0, 'defteam_score_post': 0, **fields}


def build(*events):
    return replay.build_replay(INFO, [{'play_id': i*20+1, 'sequence': i+1, 'details': json.dumps(e)} for i,e in enumerate(events)])


def totals(result, through=None):
    stats = {p['key']: {m: 0 for m in replay.METRICS} for p in result['players']}
    for play in result['plays'][:through]:
        for key, changes in play['changes'].items():
            for name, amount in changes.items(): stats[key][name] += amount
    return stats


def test_credited_yards_not_play_gain_and_reversible_timeline():
    result = build(event(yards_gained=25), event(passing_yards=7, receiving_yards=7))
    assert totals(result)['NE:qb']['passing_yards'] == 17
    assert totals(result)['NE:wr']['receiving_yards'] == 17
    assert totals(result, 1)['NE:qb']['passing_yards'] == 10
    assert totals(result, 0)['NE:qb']['passing_yards'] == 0
    assert result['plays'][0]['field'] == {'start': 30, 'first_down': 36, 'end': 55}


def test_sacks_no_plays_penalties_and_two_point_tries():
    result = build(event(play_type='no_play', penalty=1), event(two_point_attempt=1),
                   event(sack=1, complete_pass=0, passing_yards=None, receiving_yards=None),
                   event(penalty=1, penalty_type='Defensive Offside'))
    stats = totals(result)
    assert stats['NE:qb']['attempts'] == 1
    assert stats['NE:qb']['sacks'] == 1
    assert stats['NE:qb']['passing_yards'] == 10
    assert not result['plays'][0]['changes'] and not result['plays'][1]['changes']
    assert result['plays'][-1]['field']['end'] is None


def test_spikes_interceptions_scrambles_and_kneels():
    result = build(event(play_type='qb_spike', complete_pass=0, receiver_player_id=None),
                   event(interception=1, complete_pass=0, passing_yards=None),
                   event(play_type='run', pass_attempt=0, rush_attempt=1, rusher_player_id='qb', rushing_yards=12),
                   event(play_type='qb_kneel', pass_attempt=0, rush_attempt=1, rusher_player_id='qb', rushing_yards=-1))
    stats = totals(result)
    assert stats['NE:qb']['attempts'] == 2
    assert stats['NE:qb']['completions'] == 0
    assert stats['NE:qb']['interceptions'] == 1
    assert stats['NE:qb']['carries'] == 2
    assert stats['NE:qb']['rushing_yards'] == 11
    assert stats['NE:wr']['targets'] == 1
    assert result['plays'][1]['field']['end'] is None


def test_lateral_yards_and_touchdown_credit_do_not_add_reception_or_carry():
    result = build(event(lateral_reception=1, receiving_yards=4, passing_yards=10,
                         lateral_receiver_player_id='rb', lateral_receiving_yards=6,
                         pass_touchdown=1, touchdown=1, td_player_id='rb'),
                   event(play_type='run', pass_attempt=0, rush_attempt=1, rushing_yards=3,
                         rusher_player_id='rb', lateral_rush=1, lateral_rusher_player_id='wr',
                         lateral_rushing_yards=7, rush_touchdown=1, td_player_id='wr'))
    stats = totals(result)
    assert stats['NE:qb']['passing_yards'] == 10
    assert stats['NE:qb']['passing_tds'] == 1
    assert stats['NE:wr']['receptions'] == 1 and stats['NE:wr']['receiving_yards'] == 4
    assert stats['NE:wr']['receiving_tds'] == 0
    assert stats['NE:rb']['receptions'] == 0 and stats['NE:rb']['receiving_yards'] == 6
    assert stats['NE:rb']['receiving_tds'] == 1
    assert stats['NE:wr']['carries'] == 0 and stats['NE:wr']['rushing_yards'] == 7
    assert stats['NE:wr']['rushing_tds'] == 1


def test_scores_use_post_play_values_for_correct_team_without_future_leakage():
    result = build(event(total_home_score=0, total_away_score=0, posteam_score_post=6),
                   event(posteam='BUF', defteam='NE', posteam_score_post=3, defteam_score_post=6),
                   event(posteam=None, defteam=None, total_home_score=3, total_away_score=6,
                         posteam_score_post=None, defteam_score_post=None, pass_attempt=0))
    assert result['plays'][0]['scores'] == {'BUF': 0, 'NE': 6}
    assert result['plays'][-1]['scores'] == {'BUF': 3, 'NE': 6}
    assert result['plays'][0]['scores'] == build(event(total_home_score=0, total_away_score=0, posteam_score_post=6))['plays'][0]['scores']


def test_missing_credits_and_positions_are_not_fabricated():
    result = build(event(passing_yards=None, receiving_yards=None, yardline_100=None))
    assert totals(result)['NE:qb']['passing_yards'] == 0
    assert result['plays'][0]['notes']
    assert result['plays'][0]['field']['start'] is None
    assert not result['players'][0]['position']


def test_catalog_only_lists_games_with_imported_plays_and_parameter_validation(tmp_path):
    initialize(tmp_path)
    assert replay.catalog(tmp_path) == {'periods': []}
    data = dataset()
    data['play_by_play'] = data['play_by_play'][:2]
    import_season(tmp_path, 2025, data)
    assert replay.catalog(tmp_path)['periods'] == [{'season': 2025, 'phase': 'REG', 'week': 1, 'games': 1}]
    assert replay.games(tmp_path, 2025, 'POST', 19)['games'] == []
    games = replay.games(tmp_path, 2025, 'REG', 1)['games']
    assert games[0]['plays'] == 2
    assert 'home_score' not in games[0]
    result = replay.game(tmp_path, games[0]['id'])
    assert len(result['plays']) == 2
    assert result['plays'][0]['play_id'] == 36
    assert replay.game(tmp_path, '2025_19_BUF_NE') is None
    assert replay.game(tmp_path, 'missing') is None
    for args in [(2025, 'bad', 1), (2025, 'REG', 0), (1998, 'REG', 1)]:
        with pytest.raises(ValueError): replay.games(tmp_path, *args)
    with pytest.raises(ValueError): replay.game(tmp_path, "' OR 1=1")


@pytest.mark.parametrize('path', ['/api/replay/catalog', '/api/replay/games', '/api/replay/game'])
def test_replay_routes_require_authentication(path):
    handler = SimpleNamespace(path=path, _require_user=lambda: None)
    assert AppHandler.do_GET(handler) is None


def test_schedule_final_score_does_not_enter_replay(tmp_path):
    data = dataset()
    import_season(tmp_path, 2025, data)
    before = replay.game(tmp_path, INFO['id'])
    with connect(tmp_path) as db, db:
        db.execute("UPDATE games SET details=json_set(details,'$.home_score',99) WHERE id=?", (INFO['id'],))
    assert replay.game(tmp_path, INFO['id']) == before
