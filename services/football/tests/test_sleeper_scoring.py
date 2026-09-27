import pytest
from football.projections import project_sleeper, sleeper_actual_points

def player(player_id='1', position='QB'):
    return {'player_id': player_id, 'name': f'Player {player_id}',
            'position': position, 'team': 'BUF'}

def test_sleeper_projection_uses_league_scoring_and_exposes_opponent():
    row = {'player_id': '1', 'opponent': 'MIA', 'updated_at': 123,
           'stats': {'pass_yd': 250, 'pass_td': 2, 'pass_int': 1,
                     'rush_yd': 30, 'pts_ppr': 99}}
    result = project_sleeper(player(), row, {
        'pass_yd': .04, 'pass_td': 4, 'pass_int': -2, 'rush_yd': .1,
    })
    assert result['value'] == 19
    assert result['opponent'] == 'MIA'
    assert result['source'] == 'sleeper'
    assert sum(component['contribution'] for component in result['components']) == 19

def test_sleeper_projection_falls_back_to_matching_standard_format():
    row = {'player_id': '1', 'stats': {'pts_ppr': 18, 'pts_half_ppr': 16, 'pts_std': 14}}
    assert project_sleeper(player(), row, {'rec': .5})['value'] == 16
    missing = project_sleeper(player(), None, {'rec': 1})
    assert missing['eligible'] is False
    assert 'not published' in missing['reason']

def test_sleeper_actual_points_preserve_zero_and_fallback_to_starters():
    matchups = [
        {'players_points': {'1': 24.126, '2': 0, 'other': 50}},
        {'starters': ['3', '4'], 'starters_points': [17.5, None]},
    ]
    assert sleeper_actual_points(matchups, ['1', '2', '3', '4', 'missing']) == {
        '1': 24.13, '2': 0.0, '3': 17.5,
    }

def test_actuals_score_unrostered_players_with_league_weights():
    rows = [
        {'player_id': 'rostered', 'stats': {'pass_yd': 400}},
        {'player_id': 'free', 'stats': {'pass_yd': 250, 'pass_td': 2, 'pass_int': 1,
                                      'rush_yd': 30, 'pts_ppr': 99}},
        {'player_id': 'zero', 'stats': {'gms_active': 1}},
        {'player_id': 'negative', 'stats': {'fum_lost': 1}},
        {'player_id': 'waiting', 'stats': {}},
        {'player_id': 'inactive', 'stats': {'gms_active': 0}},
        {'player_id': 'not-requested', 'stats': {'pass_td': 5}},
    ]
    actuals = sleeper_actual_points(
        [{'players_points': {'rostered': 0}}],
        ['rostered', 'free', 'zero', 'negative', 'waiting', 'inactive', 'missing'],
        stats_rows=rows,
        scoring_settings={'pass_yd': .04, 'pass_td': 6, 'pass_int': -2,
                          'rush_yd': .1, 'fum_lost': -2})
    assert actuals == {'rostered': 0, 'free': 23, 'zero': 0, 'negative': -2}

def test_actual_breakdown_preserves_quantities_zeroes_and_mixed_rates():
    from football.projections.actuals import attach_actual_components
    components = [
        {'scoring_terms': [{'key': 'pass_yd', 'weight': .04}], 'scoring_weight': .04},
        {'scoring_terms': [{'key': 'pass_int', 'weight': -1}], 'scoring_weight': -1},
        {'scoring_terms': [{'key': 'fgm_50_59', 'weight': 5}, {'key': 'fgm_60p', 'weight': 6}],
         'scoring_weight': None},
        {'key': 'calibration'},
    ]
    result = {'player_id': '1', 'components': components}
    attach_actual_components([result], [{'player_id': '1', 'stats': {
        'gms_active': 1, 'pass_yd': 225, 'fgm_50_59': 1, 'fgm_60p': 2}}])
    assert components[0]['actual_amount'] == 225
    assert components[0]['actual_contribution'] == 9
    assert components[1]['actual_amount'] == 0
    assert components[1]['actual_contribution'] == 0
    assert components[2]['actual_amount'] is None
    assert components[2]['actual_contribution'] == 17
    assert components[3]['actual_contribution'] is None
    attach_actual_components([result], [])
    assert all(c['actual_contribution'] is None for c in components)
