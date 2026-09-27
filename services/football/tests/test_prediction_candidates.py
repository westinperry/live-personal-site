from types import SimpleNamespace

from football.server import AppHandler


class FakeSleeper:
    def players(self):
        return {
            '1': {'full_name': 'Starting QB', 'position': 'QB', 'team': 'BUF', 'active': True},
            '2': {'full_name': 'Bench WR', 'position': 'WR', 'team': 'NE', 'active': True},
            '3': {'full_name': 'Other Roster RB', 'position': 'RB', 'team': 'NYJ', 'active': True},
            '4': {'full_name': 'Free Agent TE', 'position': 'TE', 'team': 'MIA', 'active': True},
            '5': {'full_name': 'Retired QB', 'position': 'QB', 'team': None, 'active': False},
            '6': {'full_name': 'Individual Defender', 'position': 'LB', 'team': 'BUF', 'active': True},
        }

    def users(self, league_id):
        return [{'user_id': 'me'}]

    def rosters(self, league_id):
        return [{'owner_id': 'me', 'players': ['1', '2'], 'starters': ['1']}]

    def matchups(self, league_id, week):
        return []


def test_prediction_candidates_are_my_roster_and_available_pool_only():
    handler = SimpleNamespace(sleeper=FakeSleeper())
    rosters = [
        {'owner_id': 'me', 'players': ['1', '2'], 'starters': ['1']},
        {'owner_id': 'them', 'players': ['3'], 'starters': ['3']},
    ]
    candidates = AppHandler._prediction_candidates(handler, {'user_id': 'me'}, rosters)
    assert [(item['player_id'], item['source']) for item in candidates] == [
        ('1', 'starter'), ('2', 'bench'), ('4', 'available'),
    ]
    assert candidates[0]['lineup_slot'] == 'QB'
    assert candidates[1]['lineup_slot'] == 'BN'


def test_prediction_candidates_include_the_selected_week_opponent():
    handler = SimpleNamespace(sleeper=FakeSleeper())
    rosters = [
        {'roster_id': 10, 'owner_id': 'me', 'players': ['1', '2'], 'starters': ['1']},
        {'roster_id': 20, 'owner_id': 'them', 'players': ['3'], 'starters': ['3']},
    ]
    matchups = [
        {'roster_id': 10, 'matchup_id': 7},
        {'roster_id': 20, 'matchup_id': 7},
    ]
    candidates = AppHandler._prediction_candidates(
        handler, {'user_id': 'me'}, rosters, matchups)
    assert [(item['player_id'], item['source']) for item in candidates] == [
        ('1', 'starter'), ('2', 'bench'), ('3', 'opponent'), ('4', 'available'),
    ]


def test_partial_matchup_response_does_not_free_another_managers_players():
    handler = SimpleNamespace(sleeper=FakeSleeper())
    rosters = [
        {'roster_id': 10, 'owner_id': 'me', 'players': ['1', '2'], 'starters': ['1']},
        {'roster_id': 20, 'owner_id': 'them', 'players': ['3'], 'starters': ['3']},
    ]
    candidates = AppHandler._prediction_candidates(handler, {'user_id': 'me'}, rosters,
        [{'roster_id': 10, 'players': ['1', '2'], 'starters': ['1']}])
    assert '3' not in [p['player_id'] for p in candidates]


def test_prediction_candidates_use_the_selected_weeks_roster_snapshot():
    handler = SimpleNamespace(sleeper=FakeSleeper())
    rosters = [
        {'roster_id': 10, 'owner_id': 'me', 'players': ['1', '2'], 'starters': ['1']},
        {'roster_id': 20, 'owner_id': 'them', 'players': ['3'], 'starters': ['3']},
    ]
    matchups = [
        {'roster_id': 10, 'matchup_id': 7, 'players': ['2', '4'], 'starters': ['4']},
        {'roster_id': 20, 'matchup_id': 7, 'players': ['1', '3'], 'starters': ['1']},
    ]
    candidates = AppHandler._prediction_candidates(
        handler, {'user_id': 'me'}, rosters, matchups)
    assert [(item['player_id'], item['source']) for item in candidates] == [
        ('4', 'starter'), ('2', 'bench'), ('1', 'opponent'), ('3', 'opponent'),
    ]


def test_prediction_candidates_follow_repeated_lineup_slot_order():
    handler = SimpleNamespace(sleeper=FakeSleeper())
    rosters = [
        {'roster_id': 10, 'owner_id': 'me', 'players': ['1', '2', '4'], 'starters': ['1', '2']},
        {'roster_id': 20, 'owner_id': 'them', 'players': ['3'], 'starters': ['3']},
    ]
    candidates = AppHandler._prediction_candidates(
        handler, {'user_id': 'me'}, rosters, None, ['RB', 'RB', 'BN'])
    mine = [item for item in candidates if item['source'] in {'starter', 'bench'}]
    assert [(item['player_id'], item['lineup_slot'], item['lineup_slot_index']) for item in mine] == [
        ('1', 'RB', 1), ('2', 'RB', 2), ('4', 'BN', 1),
    ]
    assert mine[0]['lineup_slot_count'] == 2


def test_league_bundle_carries_prediction_setup_without_a_second_request():
    sleeper = FakeSleeper()
    handler = SimpleNamespace(sleeper=sleeper)
    handler._allowed_league = lambda user, league_id: (
        {'week': 3}, {'user_id': 'me'}, {'league_id': league_id, 'season': '2026'})
    handler._player_payload = lambda rosters, season, week: ({}, {'players': {}, 'games': []})
    handler._prediction_candidates = lambda profile, rosters, matchups, roster_positions: [
        {'player_id': '1', 'name': 'Starting QB', 'position': 'QB', 'team': 'BUF',
         'source': 'starter', 'injury_status': None},
    ]
    bundle = AppHandler._league_bundle(handler, {'username': 'Westin'}, '123')
    assert bundle['prediction_setup']['week'] == 3
    assert bundle['prediction_setup']['algorithms']
    assert bundle['prediction_setup']['candidates'][0]['player_id'] == '1'
