"""NFL-only analytical sandbox: our own odds from local pre-week NFL statistics.

This intentionally simple, uncalibrated distribution model is NOT Weekly Edge's
fantasy-points regressor. Samples share game pace and QB volume to preserve
assumed same-game dependence. Nothing here has demonstrated betting value.
"""
from __future__ import annotations

import hashlib
import math
import random
import statistics
import time
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from threading import Lock

from . import database

SAMPLES = 12000
VERSION = 'nfl-sandbox-v2'
PROPS = {'passing_yards': 'Passing yards', 'passing_tds': 'Passing TDs', 'attempts': 'Passing attempts'}
NOTICE = ('Our odds are estimated from imported NFL statistics, not sportsbook prices. '
          'This statistical model is not calibrated. Check starting QBs and injuries. '
          'Same-game dependence is assumed, not fitted; apparent edges may be model error.')


def numeric(value, label, low, high):
    if isinstance(value, bool):
        raise ValueError(f'Invalid {label}')
    try:
        result = float(value)
    except (TypeError, ValueError) as exc:
        raise ValueError(f'Invalid {label}') from exc
    if not math.isfinite(result) or not low <= result <= high:
        raise ValueError(f'Invalid {label}')
    return result


def decimal_odds(american):
    value = numeric(american, 'American odds (use -110 or +150)', -100000, 100000)
    if abs(value) < 100:
        raise ValueError('American odds must be at least +100 or at most -100')
    return 1 + (value / 100 if value > 0 else 100 / -value)


def american_odds(decimal):
    if decimal <= 1 or not math.isfinite(decimal):
        return None
    return round((decimal - 1) * 100 if decimal >= 2 else -100 / (decimal - 1))


def average(values, default=0.):
    return statistics.fmean(values) if values else default


def recent(values, default=0.):
    sample = values[-12:]
    if not sample:
        return default
    weights = list(range(1, len(sample) + 1))
    return sum(v * w for v, w in zip(sample, weights)) / sum(weights)


def clamp(value, low, high):
    return min(high, max(low, value))


def kickoff(value):
    return datetime.fromisoformat(value.replace('Z', '+00:00'))


def poisson(rng, mean):
    threshold, probability, count = math.exp(-mean), 1., 0
    while probability > threshold:
        count += 1
        probability *= rng.random()
    return count - 1


def classify(market, side, line):
    """1=win, 0=push/refund, -1=loss, on identical scenario indices per game."""
    values = market['_samples']
    if market['kind'] == 'moneyline':
        differences = values
    elif market['kind'] == 'spread':
        differences = [value + line for value in values]  # line is HOME handicap
    else:
        differences = [value - line for value in values]
    direction = 1 if side in ('home', 'over') else -1
    return [direction * (1 if value > 0 else -1 if value < 0 else 0) for value in differences]


def model_price(market, side, line):
    outcomes = classify(market, side, line)
    n = len(outcomes)
    win, push = outcomes.count(1) / n, outcomes.count(0) / n
    lose = 1 - win - push
    conditional = win / (1 - push) if push < 1 else None
    return {'win_probability': win, 'push_probability': push, 'loss_probability': lose,
            'conditional_win_probability': conditional,
            'fair_american': american_odds(1 / conditional) if conditional and conditional < 1 else None,
            'fair_decimal': 1 / conditional if conditional and conditional < 1 else None,
            'sample_count': n}


def quote_result(market, side, line, odds):
    """Price-comparison math retained for API compatibility; not used by our-odds UI."""
    result = model_price(market, side, line)
    conditional = result['conditional_win_probability']
    decimal = decimal_odds(odds)
    return {**result, 'book_probability': 1 / decimal,
            'edge_pp': (conditional - 1 / decimal) * 100 if conditional is not None else None,
            'ev_per_100': 100 * (result['win_probability'] * (decimal - 1) - result['loss_probability'])}


class BetsService:
    def __init__(self, root):
        self.root = root
        self._cache = {}
        self._lock = Lock()

    def catalog(self, now=None):
        now = now or datetime.now(timezone.utc)
        with database.connect(self.root) as db:
            records = db.execute('''SELECT season,week,min(kickoff_at) AS first,max(kickoff_at) AS last
                FROM games WHERE phase='REG' GROUP BY season,week ORDER BY season,week''').fetchall()
        weeks = [dict(row) for row in records]
        upcoming = next((row for row in weeks if row['last'] and kickoff(row['last']) > now), None)
        default = upcoming or (weeks[-1] if weeks else None)
        return {'weeks': weeks, 'default': default, 'notice': NOTICE}

    def _load(self, season, week):
        import json
        with database.connect(self.root) as db:
            games = [dict(row) for row in db.execute('''SELECT * FROM games
                WHERE season=? AND week=? AND phase='REG' ORDER BY kickoff_at,id''', (season, week))]
            if not games:
                raise ValueError('No imported NFL games for this week. Sync the season in Settings.')
            # A missing time cannot silently shift the weekly information cutoff.
            if any(not game['kickoff_at'] for game in games):
                raise ValueError('A game is missing kickoff time. Sync the schedule before modeling this week.')
            cutoff = min(kickoff(game['kickoff_at']) for game in games)
            before = (cutoff - timedelta(hours=8)).isoformat().replace('+00:00', 'Z')
            past = [dict(row) for row in db.execute('''SELECT * FROM games WHERE phase='REG'
                AND season>=? AND kickoff_at<? AND (season<? OR (season=? AND week<?))
                ORDER BY kickoff_at,id''', (season - 2, before, season, season, week))]
            rows = db.execute('''SELECT r.entity_id,r.name,r.team,r.game_id,r.stats,g.kickoff_at
                FROM records r JOIN games g ON g.id=r.game_id
                WHERE r.kind='player' AND r.scope='game' AND r.position='QB' AND r.phase='REG'
                  AND r.season>=? AND g.kickoff_at<? AND (r.season<? OR (r.season=? AND r.week<?))
                ORDER BY g.kickoff_at,r.entity_id''', (season - 2, before, season, season, week)).fetchall()
        finished = []
        for game in past:
            details = json.loads(game['details'])
            if details.get('home_score') is not None and details.get('away_score') is not None:
                finished.append({**game, 'home_score': float(details['home_score']),
                                 'away_score': float(details['away_score'])})
        by_id = {game['id']: game for game in finished}
        qb_rows = []
        for row in rows:
            if row['game_id'] in by_id:
                stats = json.loads(row['stats'])
                qb_rows.append({**dict(row), **{key: float(stats.get(key) or 0) for key in PROPS}})
        return games, finished, qb_rows, cutoff

    def _build(self, season, week):
        games, past, qb_rows, cutoff = self._load(season, week)
        if len(past) < 32:
            raise ValueError('Import at least one prior NFL season before using the Bets model.')
        scored, allowed, qb_history, defense = (defaultdict(list) for _ in range(4))
        past_by_id = {g['id']: g for g in past}
        for game in past:
            for home in (True, False):
                team, opponent = (game['home_team'], game['away_team']) if home else (game['away_team'], game['home_team'])
                scored[team].append(game['home_score'] if home else game['away_score'])
                allowed[team].append(game['away_score'] if home else game['home_score'])
        defensive_games = defaultdict(lambda: defaultdict(float))
        for row in qb_rows:
            game = past_by_id[row['game_id']]
            opponent = game['away_team'] if row['team'] == game['home_team'] else game['home_team']
            row['opponent'] = opponent
            # Exclude zero-attempt appearances from an assumed starter's per-start profile.
            if row['attempts'] >= 10:
                qb_history[row['entity_id']].append(row)
            for metric in PROPS:
                defensive_games[opponent, row['game_id']][metric] += row[metric]
        for (opponent, gid), stats in defensive_games.items():
            for metric in PROPS:
                defense[opponent, metric].append(stats[metric])
        league_score = average([v for values in scored.values() for v in values], 22)
        defense_average = {metric: average([row[metric] for row in defensive_games.values()], default)
                           for metric, default in [('passing_yards', 225), ('attempts', 33), ('passing_tds', 1.5)]}
        markets, output = {}, []
        for game in games:
            home, away = game['home_team'], game['away_team']
            own = lambda team: (recent(scored[team], league_score) * len(scored[team][-12:]) + 4 * league_score) / (len(scored[team][-12:]) + 4)
            opp = lambda team: (recent(allowed[team], league_score) * len(allowed[team][-12:]) + 4 * league_score) / (len(allowed[team][-12:]) + 4)
            home_mean = clamp(.55 * own(home) + .45 * opp(away) + 1.2, 7, 42)
            away_mean = clamp(.55 * own(away) + .45 * opp(home) - 1.2, 7, 42)
            scale = {team: clamp(statistics.pstdev(scored[team][-16:]) if len(scored[team]) > 3 else 10, 8, 14)
                     for team in (home, away)}
            qbs = []
            for team, opponent in ((home, away), (away, home)):
                candidates = [(pid, rows) for pid, rows in qb_history.items() if rows[-1]['team'] == team]
                # Prior participation, never schedule.actual_starting_qb or target-week stats.
                candidates.sort(key=lambda item: (item[1][-1]['kickoff_at'], recent([r['attempts'] for r in item[1]])), reverse=True)
                for rank, (pid, rows) in enumerate(candidates[:3]):
                    matchup = [r for r in rows if r['opponent'] == opponent][-6:]
                    means = {}
                    for metric in PROPS:
                        normal = recent([r[metric] for r in rows])
                        individual = (sum(r[metric] for r in matchup) + 5 * normal) / (len(matchup) + 5)
                        defense_factor = clamp(recent(defense[opponent, metric], defense_average[metric]) /
                                               max(.1, defense_average[metric]), .75, 1.25)
                        means[metric] = (.8 * normal + .2 * individual) * (.6 + .4 * defense_factor)
                    qbs.append({'id': pid, 'name': rows[-1]['name'], 'team': team, 'assumed_starter': rank == 0,
                                'prior_starts': len(rows[-12:]), 'matchup_games': len(matchup), 'means': means,
                                'last_seen': rows[-1]['kickoff_at']})
            rng = random.Random(int.from_bytes(hashlib.sha256(f'{VERSION}:{game["id"]}'.encode()).digest()[:8]))
            margins, totals, qb_samples = [], [], {q['id']: {k: [] for k in PROPS} for q in qbs}
            for _ in range(SAMPLES):
                pace = rng.gauss(0, 1)
                hs = max(0, round(home_mean + scale[home] * (.3 * pace + math.sqrt(.91) * rng.gauss(0, 1))))
                aws = max(0, round(away_mean + scale[away] * (.3 * pace + math.sqrt(.91) * rng.gauss(0, 1))))
                # Approximate overtime for tied scores; remaining ties push two-way ML.
                if hs == aws and rng.random() < .95:
                    if rng.random() < .5: hs += 3
                    else: aws += 3
                margins.append(hs - aws)
                totals.append(hs + aws)
                for qb in qbs:
                    means = qb['means']
                    trailing = (aws - hs - (away_mean - home_mean)) if qb['team'] == home else (hs - aws - (home_mean - away_mean))
                    attempts = max(0, round(means['attempts'] + 2 * pace + .12 * trailing + rng.gauss(0, 6)))
                    efficiency = max(0, means['passing_yards'] / max(1, means['attempts']) + rng.gauss(0, 1.5))
                    yards = round(attempts * efficiency)
                    touchdowns = min(attempts, poisson(rng, max(.01, means['passing_tds'] * attempts / max(1, means['attempts']))))
                    qb_samples[qb['id']]['attempts'].append(attempts)
                    qb_samples[qb['id']]['passing_yards'].append(yards)
                    qb_samples[qb['id']]['passing_tds'].append(touchdowns)
            game_markets = []
            def add(kind, label, samples, line=None, qb=None):
                key = f'{game["id"]}:{kind}' + (f':{qb["id"]}' if qb else '')
                sides = ['home', 'away'] if kind in ('moneyline', 'spread') else ['over', 'under']
                market = {'id': key, 'game_id': game['id'], 'kind': kind, 'label': label,
                          'home': home, 'away': away, 'sides': sides, 'line': line,
                          'qb_id': qb['id'] if qb else None,
                          'qb_name': qb['name'] if qb else None, 'team': qb['team'] if qb else None,
                          'mean': round(average(samples), 2), '_samples': samples,
                          'interval80': [sorted(samples)[int(SAMPLES * .1)], sorted(samples)[int(SAMPLES * .9)]],
                          'quote_source': 'model', 'assumed_starter': qb['assumed_starter'] if qb else None}
                market['prices'] = {side: model_price(market, side, line) for side in sides}
                market['odds'] = {side: market['prices'][side]['fair_american'] for side in sides}
                markets[key] = market
                game_markets.append({k: v for k, v in market.items() if not k.startswith('_')})
            half = lambda value: math.floor(value) + .5
            add('moneyline', 'Moneyline', margins)
            add('spread', 'Spread', margins, half(-average(margins)))
            add('total', 'Game total', totals, half(average(totals)))
            for qb in qbs:
                for metric, label in PROPS.items():
                    add(metric, label, qb_samples[qb['id']][metric], half(average(qb_samples[qb['id']][metric])), qb)
            output.append({'id': game['id'], 'home': home, 'away': away, 'kickoff_at': game['kickoff_at'],
                           'home_mean': round(average([(t + m) / 2 for t, m in zip(totals, margins)]), 1),
                           'away_mean': round(average([(t - m) / 2 for t, m in zip(totals, margins)]), 1),
                           'sample_games': {home: len(scored[home][-12:]), away: len(scored[away][-12:])},
                           'qbs': qbs, 'markets': game_markets})
        public = {'season': season, 'week': week, 'games': output, 'notice': NOTICE,
                  'model': VERSION, 'samples': SAMPLES, 'cutoff': cutoff.isoformat(),
                  'latest_history': past[-1]['kickoff_at'], 'quote_source': 'Our model odds · real imported NFL statistics',
                  'generated_at': datetime.now(timezone.utc).isoformat()}
        return public, markets

    def _board(self, season, week):
        season_value = numeric(season, 'season', 2000, 2100)
        week_value = numeric(week, 'week', 1, 18)
        if not season_value.is_integer() or not week_value.is_integer():
            raise ValueError('Season and week must be whole numbers')
        season, week = int(season_value), int(week_value)
        if not 2000 <= season <= 2100 or not 1 <= week <= 18:
            raise ValueError('Choose a valid NFL regular-season week')
        key = season, week
        with self._lock:
            cached = self._cache.get(key)
            if cached and time.monotonic() - cached[0] < 300:
                return cached[1:]
            public, markets = self._build(season, week)
            if len(self._cache) >= 3:
                self._cache.pop(next(iter(self._cache)))
            self._cache[key] = time.monotonic(), public, markets
            return public, markets

    def board(self, season, week):
        public, _ = self._board(season, week)
        now = datetime.now(timezone.utc)
        return {**public, 'games': [{**g, 'started': kickoff(g['kickoff_at']) <= now} for g in public['games']]}

    def evaluate(self, body):
        public, markets = self._board(body.get('season', 0), body.get('week', 0))
        requested = body.get('legs')
        if not isinstance(requested, list) or not 1 <= len(requested) <= 16:
            raise ValueError('Choose between 1 and 16 selections')
        stake = numeric(body.get('stake', 10), 'stake', 0, 100000)
        pricing = body.get('pricing') or ('comparison' if all(isinstance(q, dict) and 'odds' in q for q in requested) else 'model')
        if pricing not in {'model', 'comparison'}:
            raise ValueError('Unknown pricing mode')
        model_only = pricing == 'model'
        seen, legs, scenarios, decimals, selected_qbs = set(), [], [], [], {}
        for quote in requested:
            if not isinstance(quote, dict):
                raise ValueError('Invalid selection')
            market_id = quote.get('market_id')
            if not isinstance(market_id, str) or len(market_id) > 200:
                raise ValueError('Invalid market identifier')
            market = markets.get(market_id)
            if not market or quote.get('side') not in market['sides']:
                raise ValueError('Selection is not on this NFL board')
            if market['id'] in seen:
                raise ValueError('Only one selection per market is allowed (including alternate lines)')
            seen.add(market['id'])
            if market.get('qb_id'):
                key = market['game_id'], market['team']
                if key in selected_qbs and selected_qbs[key] != market['qb_id']:
                    raise ValueError('Choose only one assumed starting QB per team in a parlay scenario')
                selected_qbs[key] = market['qb_id']
            line = None if market['kind'] == 'moneyline' else numeric(quote.get('line'), 'line', -100 if market['kind'] == 'spread' else 0, 1000)
            if line is not None and line * 2 != round(line * 2):
                raise ValueError('Lines must use whole or half points')
            if model_only:
                price = model_price(market, quote['side'], line)
                odds, decimal = price['fair_american'], price['fair_decimal']
            else:
                odds = numeric(quote.get('odds'), 'American odds', -100000, 100000)
                decimal = decimal_odds(odds)
                price = quote_result(market, quote['side'], line, odds)
            scenarios.append(classify(market, quote['side'], line))
            decimals.append(decimal)
            legs.append({'market_id': market['id'], 'game_id': market['game_id'], 'side': quote['side'],
                         'line': line, 'odds': odds, **price})
        same_game = len({leg['game_id'] for leg in legs}) < len(legs)
        all_win = no_loss = no_push = clean_win = 0
        gross = 0.
        for outcomes in zip(*scenarios):
            win = all(value == 1 for value in outcomes)
            survives = all(value >= 0 for value in outcomes)
            clean = all(value != 0 for value in outcomes)
            all_win += win
            no_loss += survives
            no_push += clean
            clean_win += win and clean
            if survives and not model_only:
                gross += math.prod(d if outcome == 1 else 1 for d, outcome in zip(decimals, outcomes))
        n = len(scenarios[0])
        fair_decimal = no_push / all_win if 0 < all_win < no_push else None
        model_parlay = {'same_game': same_game, 'win_probability': all_win / n,
                       'conditional_win_probability': all_win / no_push if no_push else None,
                       'no_loss_probability': no_loss / n,
                       'push_survival_probability': (no_loss - all_win) / n,
                       'independent_win_probability': math.prod(leg['win_probability'] for leg in legs),
                       'no_push_probability': no_push / n, 'stake': stake,
                       'fair_decimal': fair_decimal,
                       'fair_american': american_odds(fair_decimal) if fair_decimal else None,
                       'model_return': stake * fair_decimal if fair_decimal else None,
                       'model_profit': stake * (fair_decimal - 1) if fair_decimal else None,
                       'note': 'Our no-vig fair odds condition on no pushed or voided legs. '
                               'Same-game outcomes share simulations; dependence is assumed, not calibrated. '
                               'Illustrative returns are at our model odds, not an offered payout.'}
        if model_only:
            return {'legs': legs, 'parlay': model_parlay, 'model': public['model'], 'notice': NOTICE, 'pricing': 'model'}
        product = math.prod(decimals)
        combined = body.get('combined_odds')
        combined_decimal = decimal_odds(combined) if combined not in (None, '') else None
        parlay = {'same_game': same_game, 'win_probability': all_win / n,
                  'no_loss_probability': no_loss / n, 'push_survival_probability': (no_loss - all_win) / n,
                  'independent_win_probability': math.prod(leg['win_probability'] for leg in legs),
                  'mock_product_american': american_odds(product), 'mock_product_return': stake * product,
                  'mock_ev': None if same_game else stake * (gross / n - 1),
                  'quoted_return': stake * combined_decimal if combined_decimal else None,
                  'quoted_profit': stake * (combined_decimal - 1) if combined_decimal else None,
                  'quoted_ev_no_push': stake * (clean_win / no_push * combined_decimal - 1) if combined_decimal and no_push else None,
                  'no_push_probability': no_push / n, 'stake': stake,
                  'note': 'Same-game legs share simulated outcomes. Product odds are illustrative, not a sportsbook SGP quote. '
                          'Enter the combined book price. Quoted EV is conditional on no pushes/voids; actual repricing is book-specific.'}
        return {'legs': legs, 'parlay': parlay, 'model': public['model'], 'notice': NOTICE}
