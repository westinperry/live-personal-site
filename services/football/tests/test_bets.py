import copy
import json
import time
from datetime import datetime, timezone
from types import SimpleNamespace

import pytest

from football import database
from football.bets import BetsService, classify, decimal_odds, american_odds, quote_result, model_price
from football.server import AppHandler


def market(kind='spread', samples=None, game='game1', key='m1'):
    return {'id':key, 'game_id':game, 'kind':kind, 'sides':['home','away'] if kind in ('spread','moneyline') else ['over','under'],
            '_samples': samples if samples is not None else [-7, -3, 0, 3, 7]}


def service(tmp_path, markets):
    instance = BetsService(tmp_path)
    instance._cache[2026, 2] = (time.monotonic(), {'model':'test'}, {m['id']:m for m in markets})
    return instance


def leg(m='m1', side='home', line=-3, odds=-110):
    return {'market_id':m,'side':side,'line':line,'odds':odds}


def evaluate(instance, legs, **kwargs):
    return instance.evaluate({'season':2026,'week':2,'legs':legs,**kwargs})


def test_american_odds_and_push_adjusted_expected_value():
    assert decimal_odds(-110) == pytest.approx(1.909090909)
    assert decimal_odds(150) == 2.5
    assert american_odds(2.5) == 150
    assert american_odds(decimal_odds(-200)) == -200
    m = market(samples=[0, 3, 7, 10])
    p = quote_result(m, 'home', -3, 100)
    assert p['win_probability'] == .5
    assert p['push_probability'] == .25
    assert p['conditional_win_probability'] == pytest.approx(2/3)
    assert p['ev_per_100'] == 25
    assert p['fair_american'] == -200


@pytest.mark.parametrize('odds', [0, 99, -99, 'bad', None, True, float('nan'), float('inf')])
def test_invalid_odds_are_rejected(odds):
    with pytest.raises(ValueError): decimal_odds(odds)


def test_spread_signs_totals_and_whole_number_pushes():
    m = market()
    assert classify(m,'home',-3) == [-1,-1,-1,0,1]
    assert classify(m,'away',-3) == [1,1,1,0,-1]
    assert classify(m,'home',3.5) == [-1,1,1,1,1]
    assert classify(market('total',[40,45,50]),'over',45) == [-1,0,1]
    assert classify(market('passing_tds',[0,1,2,3]),'under',1.5) == [1,1,-1,-1]
    assert classify(market('moneyline',[-3,0,7]),'away',None) == [1,0,-1]


def test_correlated_parlay_uses_shared_scenarios_not_independent_product(tmp_path):
    a = market('attempts',[20,30,40,50]); b = market('passing_yards',[150,200,300,350],key='m2')
    s = service(tmp_path,[a,b])
    result = evaluate(s,[leg(side='over',line=35),leg('m2',side='over',line=250)],combined_odds=250)['parlay']
    assert result['same_game'] is True
    assert result['win_probability'] == .5
    assert result['independent_win_probability'] == .25
    assert result['mock_ev'] is None  # Never present multiplied SGP prices as a real quote.
    assert result['quoted_return'] == 35
    assert result['quoted_ev_no_push'] == 7.5


def test_cross_game_push_leg_removed_from_simulated_payout(tmp_path):
    a = market(samples=[3,7,-3,3]); b = market('total',[50,50,50,45],game='game2',key='m2')
    s = service(tmp_path,[a,b])
    result = evaluate(s,[leg(odds=100),leg('m2','over',45,100)],stake=10)['parlay']
    # Returns by scenario: 2x (first pushes), 4x, 0x, 1x (both push).
    assert result['mock_ev'] == 7.5
    assert result['push_survival_probability'] == .5
    assert result['win_probability'] == .25


def test_contradictory_legs_have_no_simulated_winning_outcomes(tmp_path):
    a = market('moneyline',[-7,-3,3,7]); b = market(samples=[-7,-3,3,7],key='m2')
    result = evaluate(service(tmp_path,[a,b]),[leg(side='home'),leg('m2','away',3.5)])
    assert result['parlay']['win_probability'] == 0


def test_duplicate_markets_and_invalid_requests_are_rejected(tmp_path):
    s = service(tmp_path,[market()])
    for request in [[leg(),leg(side='away')], [], [leg(line=3.25)], [leg(m=['bad'])],
                    [leg(side='invalid')], [leg(m='not-on-board')]]:
        with pytest.raises(ValueError): evaluate(s,request)
    for season in [None,True,'nan',2026.5]:
        with pytest.raises(ValueError): s.board(season,2)


def test_multiple_starting_qbs_for_one_team_rejected(tmp_path):
    a = {**market('attempts'), 'qb_id':'one','team':'BUF'}
    b = {**market('passing_yards',key='m2'), 'qb_id':'two','team':'BUF'}
    with pytest.raises(ValueError,match='one assumed starting QB'):
        evaluate(service(tmp_path,[a,b]),[leg(side='over',line=30.5),leg('m2','over',line=200.5)])


def seed_games(root):
    database.initialize(root)
    with database.connect(root) as db:
        db.execute("INSERT INTO entities VALUES ('player','qb','Prior QB')")
        for year, week, day, yards in [(2025,1,'2025-09-07',200),(2026,1,'2026-09-13',250),
                                       (2026,2,'2026-09-20',999),(2026,3,'2026-09-27',9999)]:
            gid = f'{year}_{week}_BUF_MIA'
            db.execute('INSERT INTO games VALUES (?,?,?,?,?,?,?,?)',
                (gid,year,'REG',week,'BUF','MIA',f'{day}T17:00:00Z',json.dumps({'home_score':20,'away_score':10})))
            db.execute('INSERT INTO records VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
                (gid,'player','qb','Prior QB','QB','BUF',year,'REG','game',week,gid,
                 json.dumps({'attempts':30,'passing_yards':yards,'passing_tds':2}),'{}'))
        db.commit()


def test_feature_loader_excludes_target_week_and_future_outcomes(tmp_path):
    seed_games(tmp_path)
    s = BetsService(tmp_path)
    games,past,qbs,cutoff = s._load(2026,2)
    assert [q['passing_yards'] for q in qbs] == [200,250]
    assert max(g['kickoff_at'] for g in past) < cutoff.isoformat()
    before = copy.deepcopy((past,qbs))
    with database.connect(tmp_path) as db:
        db.execute("UPDATE records SET stats='{}' WHERE season=2026 AND week>=2")
        db.execute("UPDATE games SET details='{}' WHERE season=2026 AND week>=2")
        db.commit()
    _,past,qbs,_ = s._load(2026,2)
    assert (past,qbs) == before
    catalog = s.catalog(datetime(2026,9,21,tzinfo=timezone.utc))
    assert catalog['default']['week'] == 3


def test_bets_endpoints_require_local_session():
    handler = SimpleNamespace(path='/api/bets/catalog', _require_user=lambda:None)
    assert AppHandler.do_GET(handler) is None
    handler.path = '/api/bets/evaluate'
    assert AppHandler.do_POST(handler) is None


def test_generated_board_is_deterministic_and_never_exposes_raw_scenarios(tmp_path, monkeypatch):
    from football import bets
    monkeypatch.setattr(bets, 'SAMPLES', 100)
    s = BetsService(tmp_path)
    upcoming = [{'id':'next', 'home_team':'BUF','away_team':'MIA',
                 'kickoff_at':'2026-09-20T17:00:00Z'}]
    past = [{'id':f'g{i}', 'home_team':'BUF','away_team':'MIA',
             'home_score':25 + i % 7,'away_score':15 + i % 5,
             'kickoff_at':f'2025-10-{i % 28 + 1:02}T17:00:00Z'} for i in range(32)]
    rows = [{'entity_id':'qb','name':'Prior QB','team':'BUF','game_id':g['id'],
             'kickoff_at':g['kickoff_at'],'attempts':30.,'passing_yards':240.,'passing_tds':2.} for g in past]
    monkeypatch.setattr(s, '_load', lambda *args: (upcoming,past,rows,datetime(2026,9,20,17,tzinfo=timezone.utc)))
    first, private = s._build(2026,2)
    # Actual QB/score/odds in a target schedule must never enter estimates.
    upcoming[0].update(home_score=999,away_score=0,home_qb_id='future',spread_line=99)
    second, _ = s._build(2026,2)
    assert first['games'] == second['games']
    assert '_samples' not in json.dumps(first)
    assert len(private['next:moneyline']['_samples']) == 100
    game = first['games'][0]
    kinds = {m['kind'] for m in game['markets']}
    assert kinds == {'moneyline','spread','total','attempts','passing_yards','passing_tds'}
    assert len(game['qbs']) == 1  # No fake QB is fabricated for the other team.
    moneyline = next(m for m in game['markets'] if m['kind'] == 'moneyline')
    spread = next(m for m in game['markets'] if m['kind'] == 'spread')
    assert spread['line'] < 0
    assert moneyline['odds']['home'] < 0  # Our own game markets agree on the favorite.
    assert all(m['quote_source'] == 'model' for m in game['markets'])
    assert all('book_probability' not in p for m in game['markets'] for p in m['prices'].values())


def test_our_market_odds_are_fair_and_account_for_pushes():
    m = market('moneyline',[-3,0,7,7])
    home = model_price(m,'home',None)
    away = model_price(m,'away',None)
    assert home['fair_american'] == -200
    assert away['fair_american'] == 200
    assert 1 / home['fair_decimal'] + 1 / away['fair_decimal'] == pytest.approx(1)
    assert home['push_probability'] == .25


def test_own_parlay_price_uses_joint_outcomes_without_book_odds(tmp_path):
    a = market('attempts',[20,30,40,50]); b = market('passing_yards',[150,200,300,350],key='m2')
    s = service(tmp_path,[a,b])
    result = evaluate(s,[{'market_id':'m1','side':'over','line':35},
                         {'market_id':'m2','side':'over','line':250}])
    p = result['parlay']
    assert result['pricing'] == 'model'
    assert p['fair_american'] == 100
    assert p['win_probability'] == .5  # Correlated, not the naive .25 probability.
    assert p['model_return'] == 20
    assert 'quoted_return' not in p
    assert 'mock_product_american' not in p


def test_own_parlay_price_conditions_on_no_pushes(tmp_path):
    s = service(tmp_path,[market('moneyline',[-3,0,7,7])])
    p = evaluate(s,[{'market_id':'m1','side':'home'}])['parlay']
    assert p['fair_american'] == -200
    assert p['win_probability'] == .5
    assert p['conditional_win_probability'] == pytest.approx(2/3)
    assert p['no_push_probability'] == .75


@pytest.mark.parametrize('samples', [[0,0,0],[-3,-7,-10],[3,7,10]])
def test_extreme_model_probabilities_do_not_invent_finite_odds(tmp_path,samples):
    s = service(tmp_path,[market('moneyline',samples)])
    p = evaluate(s,[{'market_id':'m1','side':'home'}])['parlay']
    assert p['fair_american'] is None
    assert p['model_return'] is None
