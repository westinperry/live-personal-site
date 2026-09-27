from __future__ import annotations

import json
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from football import database, projections, replay
from football.bets import BetsService
from football.sleeper import SleeperClient, SleeperError
from football.weather import OpenMeteoWeather, WeatherError


def _active_week(state: dict) -> int:
    try:
        return max(1, min(18, int(state.get('leg') or state.get('week') or 1)))
    except (TypeError, ValueError):
        return 1


DEFAULT_PREDICTION_LINEUP = [
    'QB', 'RB', 'RB', 'WR', 'WR', 'TE', 'FLEX', 'FLEX', 'K', 'DEF',
    'BN', 'BN', 'BN', 'BN', 'BN',
]


class AppHandler:
    root: Path
    sync_job: object
    sleeper: SleeperClient
    weather_service: OpenMeteoWeather
    bets_service: BetsService

    def _user(self):
        return self.identity

    def _require_user(self):
        user = self._user()
        if not user:
            self.json_response({'error': 'Sign in to continue'}, 401)
        return user

    def _json_body(self, max_length: int = 4096) -> dict:
        try:
            length = int(self.headers.get('Content-Length', '0'))
        except ValueError as exc:
            raise ValueError('Invalid request body') from exc
        if not 0 < length <= max_length:
            raise ValueError('Invalid request body')
        try:
            body = json.loads(self.rfile.read(length))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise ValueError('Invalid JSON body') from exc
        if not isinstance(body, dict):
            raise ValueError('Expected a JSON object')
        return body

    @staticmethod
    def _league_id(value: str) -> str:
        if not value.isdigit() or len(value) > 32:
            raise ValueError('Invalid league ID')
        return value

    def _fantasy_home(self, user: dict) -> dict:
        state = self.sleeper.state()
        result = {'connected': False, 'account': user, 'nfl_state': state, 'leagues': []}
        if not user.get('sleeper_user_id'):
            return result
        profile = self.sleeper.user(user['sleeper_user_id'])
        leagues = self.sleeper.leagues(profile['user_id'], str(state['league_season']))
        result.update({'connected': True, 'sleeper_user': profile, 'leagues': leagues})
        return result

    def _allowed_league(self, user: dict, league_id: str) -> tuple[dict, dict, dict]:
        state = self.sleeper.state()
        if not user.get('sleeper_user_id'):
            raise ValueError('Connect a Sleeper account first')
        leagues = self.sleeper.leagues(user['sleeper_user_id'], str(state['league_season']))
        league = next((item for item in leagues if str(item.get('league_id')) == league_id), None)
        if not league:
            raise ValueError('That league is not in your active Sleeper season')
        profile = self.sleeper.user(user['sleeper_user_id'])
        return state, profile, league

    def _player_payload(self, rosters: list[dict], season: int, week: int,
                        matchup_players: list[object] | None = None) -> tuple[dict, dict]:
        player_ids = sorted(
            {str(player_id) for roster in rosters for player_id in roster.get('players') or []}
            | {str(player_id) for player_id in matchup_players or []}
        )
        directory = self.sleeper.players()
        nflverse = database.fantasy_context(self.root, season, week, player_ids)
        games_by_team = {team: game for game in nflverse['games'] for team in (game['home'], game['away'])}
        players = {}
        for player_id in player_ids:
            item = directory.get(player_id) or {}
            local = nflverse['players'].get(player_id) or {}
            if not local.get('game') and item.get('team'):
                local['game'] = games_by_team.get(item['team'])
            name = item.get('full_name') or ' '.join(filter(None, [item.get('first_name'), item.get('last_name')]))
            players[player_id] = {
                'player_id': player_id,
                'name': name or local.get('name') or player_id,
                'position': item.get('position') or local.get('position') or ('DEF' if player_id.isalpha() else None),
                'team': item.get('team') or local.get('team') or (player_id if player_id.isalpha() else None),
                'status': item.get('status'), 'injury_status': item.get('injury_status'),
                'nflverse': local,
            }
        return players, nflverse

    def _league_bundle(self, user: dict, league_id: str) -> dict:
        state, profile, league = self._allowed_league(user, league_id)
        week = _active_week(state)
        with ThreadPoolExecutor(max_workers=3) as executor:
            users_future = executor.submit(self.sleeper.users, league_id)
            rosters_future = executor.submit(self.sleeper.rosters, league_id)
            matchups_future = executor.submit(self.sleeper.matchups, league_id, week)
            users, rosters, matchups = users_future.result(), rosters_future.result(), matchups_future.result()
        players, nflverse = self._player_payload(rosters, int(league['season']), week)
        return {'league': league, 'nfl_state': state, 'week': week, 'sleeper_user': profile,
                'users': users, 'rosters': rosters, 'matchups': matchups,
                'players': players, 'nflverse': nflverse,
                'prediction_setup': {'algorithms': projections.algorithms(),
                    'candidates': self._prediction_candidates(
                        profile, rosters, matchups, league.get('roster_positions')),
                    'lineup': league.get('roster_positions') or DEFAULT_PREDICTION_LINEUP,
                    'week': week}}

    def _prediction_candidates(self, profile: dict, rosters: list[dict],
                               matchups: list[dict] | None = None,
                               roster_positions: list[str] | None = None) -> list[dict]:
        """Return selected-week rosters, the opponent, and unrostered skill players."""
        directory = self.sleeper.players()
        weekly_entries = matchups or []
        mine = next((roster for roster in rosters
                     if str(roster.get('owner_id')) == str(profile['user_id'])
                     or str(profile['user_id']) in map(str, roster.get('co_owners') or [])), None)
        my_matchup = next((entry for entry in weekly_entries
                           if str(entry.get('roster_id')) == str((mine or {}).get('roster_id'))), None)

        def roster_for(entry: dict | None) -> dict | None:
            return next((roster for roster in rosters
                         if entry and str(roster.get('roster_id')) == str(entry.get('roster_id'))), None)

        def weekly_values(entry: dict | None, field: str, fallback: list | None) -> list[str]:
            # An explicit empty weekly list is authoritative; only a missing field falls back.
            values = entry.get(field) if entry is not None and entry.get(field) is not None else fallback
            return list(map(str, values or []))

        my_players = weekly_values(my_matchup, 'players', (mine or {}).get('players'))
        my_starters = weekly_values(my_matchup, 'starters', (mine or {}).get('starters'))
        starters = set(my_starters)
        opponent_entry = next((entry for entry in matchups or []
                               if my_matchup and my_matchup.get('matchup_id') is not None
                               and entry.get('matchup_id') == my_matchup.get('matchup_id')
                               and str(entry.get('roster_id')) != str((mine or {}).get('roster_id'))), None)
        opponent = roster_for(opponent_entry)
        opponent_players = weekly_values(opponent_entry, 'players', (opponent or {}).get('players'))
        opponent_starters = weekly_values(
            opponent_entry, 'starters', (opponent or {}).get('starters'))
        if weekly_entries:
            # A partial matchup response must not turn another manager's roster
            # into free agents. Fall back separately for every missing roster.
            rostered = set()
            for roster in rosters:
                entry = next((item for item in weekly_entries
                              if str(item.get('roster_id')) == str(roster.get('roster_id'))), None)
                rostered.update(weekly_values(entry, 'players', roster.get('players')))
        else:
            rostered = {str(player_id) for roster in rosters for player_id in roster.get('players') or []}
        supported = {'QB', 'RB', 'WR', 'TE', 'K', 'DEF'}
        candidates = []

        lineup = roster_positions or DEFAULT_PREDICTION_LINEUP
        starter_layout = [str(slot) for slot in lineup if slot != 'BN']
        bench_layout = [str(slot) for slot in lineup if slot == 'BN']

        def lineup_details(players: list[str], starter_ids: list[str]) -> dict[str, dict]:
            details = {}
            starter_counts = {}
            starter_totals = {slot: starter_layout.count(slot) for slot in set(starter_layout)}
            starter_set = set(starter_ids)
            for index, player_id in enumerate(starter_ids):
                slot = starter_layout[index] if index < len(starter_layout) else (
                    (directory.get(player_id) or {}).get('position') or 'FLEX')
                starter_counts[slot] = starter_counts.get(slot, 0) + 1
                details[player_id] = {'lineup_slot': slot,
                                      'lineup_slot_index': starter_counts[slot],
                                      'lineup_slot_count': max(starter_totals.get(slot, 0), starter_counts[slot]),
                                      'lineup_order': index}
            bench_ids = [player_id for player_id in players if player_id not in starter_set]
            for index, player_id in enumerate(bench_ids):
                details[player_id] = {'lineup_slot': 'BN', 'lineup_slot_index': index + 1,
                                      'lineup_slot_count': max(len(bench_layout), len(bench_ids)),
                                      'lineup_order': len(starter_layout) + index}
            return details

        my_lineup = lineup_details(my_players, my_starters)
        opponent_lineup = lineup_details(opponent_players, opponent_starters)

        def candidate(player_id: str, source: str, slot: dict | None = None):
            item = directory.get(player_id) or {}
            name = item.get('full_name') or ' '.join(filter(None, [item.get('first_name'), item.get('last_name')]))
            position = item.get('position') or ('DEF' if player_id.isalpha() else None)
            team = item.get('team') or (player_id if position == 'DEF' else None)
            return {'player_id': player_id, 'name': name or player_id, 'position': position,
                    'team': team, 'source': source, 'injury_status': item.get('injury_status'),
                    **(slot or {})}

        for player_id in my_players:
            if player_id != '0':
                candidates.append(candidate(
                    player_id, 'starter' if player_id in starters else 'bench', my_lineup.get(player_id)))
        for player_id in opponent_players:
            if player_id != '0':
                candidates.append(candidate(player_id, 'opponent', opponent_lineup.get(player_id)))
        for player_id, item in directory.items():
            player_id = str(player_id)
            position = item.get('position') or ('DEF' if player_id.isalpha() else None)
            if player_id in rostered or position not in supported or item.get('active') is False:
                continue
            if not item.get('team') and position != 'DEF':
                continue
            candidates.append(candidate(player_id, 'available'))
        order = {'starter': 0, 'bench': 1, 'opponent': 2, 'available': 3}
        candidates.sort(key=lambda item: (order[item['source']], item.get('lineup_order', 999),
                                          item['name'].casefold(), item['player_id']))
        return candidates

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        if not parsed.path.startswith('/api/'):
            return self.json_response({'error': 'Not found'}, 404)
        params = {key: values[-1] for key, values in parse_qs(parsed.query).items()}
        try:
            if parsed.path == '/api/catalog':
                return self.json_response(database.catalog(self.root))
            if parsed.path == '/api/sync':
                return self.json_response(self.sync_job.snapshot())
            if parsed.path.startswith('/api/replay/'):
                if not self._require_user():
                    return
                if parsed.path == '/api/replay/catalog':
                    return self.json_response(replay.catalog(self.root))
                if parsed.path == '/api/replay/games':
                    return self.json_response(replay.games(self.root, params.get('season', 0),
                        params.get('phase', 'REG'), params.get('week', 0)))
                if parsed.path == '/api/replay/game':
                    result = replay.game(self.root, params.get('game_id', ''))
                    return self.json_response(result or {'error': 'No imported plays for this game'}, 200 if result else 404)
            if parsed.path in {'/api/bets/catalog', '/api/bets/board'}:
                if not self._require_user():
                    return
                if parsed.path.endswith('/catalog'):
                    return self.json_response(self.bets_service.catalog())
                return self.json_response(self.bets_service.board(params.get('season', 0), params.get('week', 0)))
            if parsed.path == '/api/record':
                record = database.detail(self.root, params.get('id', ''))
                return self.json_response(record or {'error': 'Record not found'}, 200 if record else 404)
            if parsed.path == '/api/query/schema':
                if not self._require_user():
                    return
                return self.json_response(database.analytics_schema())
            if parsed.path == '/api/weather/game':
                if not self._require_user():
                    return
                game_id = params.get('game_id', '').strip()
                if (not game_id or len(game_id) > 64 or
                        not all(character.isalnum() or character in '-_' for character in game_id)):
                    raise ValueError('Invalid game ID')
                return self.json_response(self.weather_service.game(game_id))
            if parsed.path.startswith('/api/fantasy/'):
                user = self._require_user()
                if not user:
                    return
                if parsed.path == '/api/fantasy/bootstrap':
                    return self.json_response(self._fantasy_home(user))
                if parsed.path == '/api/fantasy/player':
                    player_id = params.get('player_id', '').strip()
                    if not player_id or len(player_id) > 32 or not all(character.isalnum() or character in '-_' for character in player_id):
                        raise ValueError('Invalid player ID')
                    history = database.player_history(self.root, player_id)
                    return self.json_response(history or {'error': 'No imported history is available for this player. Run a data sync and try again.'},
                                              200 if history else 404)
                if parsed.path == '/api/fantasy/player-search':
                    query = params.get('q', '').strip()
                    if len(query) > 60:
                        raise ValueError('Invalid player search')
                    return self.json_response({'results': database.player_search(self.root, query)})
                league_id = self._league_id(params.get('league_id', ''))
                if parsed.path == '/api/fantasy/league':
                    return self.json_response(self._league_bundle(user, league_id))
                state, profile, league = self._allowed_league(user, league_id)
                if parsed.path == '/api/fantasy/prediction-setup':
                    week = int(params.get('week', _active_week(state)))
                    if not 1 <= week <= 18:
                        raise ValueError('Week must be between 1 and 18')
                    rosters = self.sleeper.rosters(league_id)
                    matchups = self.sleeper.matchups(league_id, week)
                    return self.json_response({'algorithms': projections.algorithms(),
                        'candidates': self._prediction_candidates(
                            profile, rosters, matchups, league.get('roster_positions')),
                        'lineup': league.get('roster_positions') or DEFAULT_PREDICTION_LINEUP,
                        'week': week})
                if parsed.path == '/api/fantasy/matchups':
                    week = int(params.get('week', _active_week(state)))
                    rosters = self.sleeper.rosters(league_id)
                    matchups = self.sleeper.matchups(league_id, week)
                    matchup_players = [player_id for matchup in matchups
                                       for player_id in (matchup.get('players') or matchup.get('starters') or [])]
                    players, nflverse = self._player_payload(
                        rosters, int(league['season']), week, matchup_players)
                    return self.json_response({'week': week, 'matchups': matchups,
                                               'players': players, 'nflverse': nflverse})
                if parsed.path == '/api/fantasy/activity':
                    last_week = _active_week(state)
                    with ThreadPoolExecutor(max_workers=6) as executor:
                        futures = {week: executor.submit(self.sleeper.transactions, league_id, week)
                                   for week in range(1, last_week + 1)}
                        transactions = [{**item, '_week': week} for week, future in futures.items()
                                        for item in future.result()]
                    transactions.sort(key=lambda item: item.get('created') or 0, reverse=True)
                    transaction_ids = {str(player_id) for item in transactions
                                       for change in ('adds', 'drops')
                                       for player_id in (item.get(change) or {})}
                    directory = self.sleeper.players()
                    players = {}
                    for player_id in transaction_ids:
                        item = directory.get(player_id) or {}
                        name = item.get('full_name') or ' '.join(filter(None, [item.get('first_name'), item.get('last_name')]))
                        players[player_id] = {'player_id': player_id, 'name': name or player_id,
                            'position': item.get('position'), 'team': item.get('team'),
                            'status': item.get('status'), 'injury_status': item.get('injury_status'),
                            'nflverse': {}}
                    return self.json_response({'transactions': transactions, 'players': players})
            if parsed.path not in {'/api/search', '/api/periods'}:
                return self.json_response({'error': 'Unknown endpoint'}, 404)
            year = int(params.get('year', ''))
            phase = params.get('phase', 'REG')
            if phase not in {'REG', 'POST'} or not 1920 <= year <= 2100:
                raise ValueError('Invalid season or phase')
            if parsed.path == '/api/periods':
                return self.json_response(database.periods(self.root, year, phase))
            offset = int(params.get('offset', '0'))
            if not 0 <= offset <= 100000 or len(params.get('q', '')) > 100:
                raise ValueError('Invalid search parameters')
            return self.json_response(database.search(self.root, season=year, phase=phase,
                kind=params.get('kind', 'player'), mode=params.get('mode', 'season'),
                week=int(params['week']) if params.get('week') else None,
                game=params.get('game'), q=params.get('q', ''), offset=offset))
        except (ValueError, SleeperError, WeatherError) as exc:
            return self.json_response({'error': str(exc)}, 400 if isinstance(exc, ValueError) else 502)

    def do_POST(self) -> None:
        path = urlparse(self.path).path
        try:
            if path == '/api/fantasy/connect':
                identity = str(self._json_body().get('identity') or '')
                profile = self.sleeper.user(identity)
                return self.json_response({'sleeper_user_id': str(profile['user_id']),
                    'sleeper_display_name': profile.get('display_name') or profile.get('username') or ''})
            if path == '/api/bets/evaluate':
                if not self._require_user():
                    return
                return self.json_response(self.bets_service.evaluate(self._json_body(20000)))
            if path == '/api/fantasy/predictions':
                user = self._require_user()
                if not user:
                    return
                body = self._json_body()
                league_id = self._league_id(str(body.get('league_id') or ''))
                state, profile, league = self._allowed_league(user, league_id)
                week = int(body.get('week') or _active_week(state))
                if not 1 <= week <= 18:
                    raise ValueError('Week must be between 1 and 18')
                if body.get('recommend_lineup') or body.get('algorithm_id') != 'sleeper_weekly':
                    raise ValueError('Only Sleeper weekly projections are available')
                recommend = False
                player_ids = [] if recommend else body.get('player_ids')
                if not recommend and (not isinstance(player_ids, list) or not 1 <= len(player_ids) <= 100):
                    raise ValueError('Choose between 1 and 100 players')
                player_ids = [str(player_id) for player_id in player_ids]
                if len(set(player_ids)) != len(player_ids) or any(
                        not player_id or len(player_id) > 32 or
                        not all(character.isalnum() or character in '-_' for character in player_id)
                        for player_id in player_ids):
                    raise ValueError('Invalid prediction players')
                rosters = self.sleeper.rosters(league_id)
                matchups = self.sleeper.matchups(league_id, week)
                candidates = {item['player_id']: item
                              for item in self._prediction_candidates(
                                  profile, rosters, matchups, league.get('roster_positions'))}
                if any(player_id not in candidates for player_id in player_ids):
                    raise ValueError('A selected player is not in this week’s comparison pool')
                algorithm_id = str(body.get('algorithm_id') or '')
                algorithm = projections.ALGORITHMS.get(algorithm_id)
                if not algorithm:
                    raise ValueError('Unknown projection algorithm')
                players = [candidates[player_id] for player_id in player_ids]
                model_response = {}
                positions = [player.get('position') for player in players if player.get('position')]
                rows = self.sleeper.projections(int(league['season']), week, positions)
                results = projections.project_sleeper_many(players, rows, league.get('scoring_settings') or {})
                completed_week = (week < _active_week(state) or
                                  str(state.get('season_type') or '').lower() in {'post', 'off'})
                # Sleeper can publish player points before the entire week is over.
                # Keep completed_week as context for the client, but expose any
                # points that already exist so projections can be evaluated live.
                actuals = projections.sleeper_actual_points(matchups, player_ids)
                missing = [player for player in players if player['player_id'] not in actuals]
                actuals_warning = None
                stats = []
                stats_players = missing
                if stats_players:
                    positions = sorted({player['position'] for player in stats_players
                                        if player.get('position') in {'QB', 'RB', 'WR', 'TE', 'K', 'DEF'}})
                    if positions:
                        try:
                            stats = self.sleeper.stats(int(league['season']), week, positions)
                            actuals = projections.sleeper_actual_points(
                                matchups, player_ids, stats_rows=stats,
                                scoring_settings=league.get('scoring_settings') or {})
                        except SleeperError:
                            actuals_warning = 'Some actual points could not be loaded from Sleeper. Try again shortly.'
                for result in results:
                    result['actual_points'] = actuals.get(str(result['player_id']))
                return self.json_response({'algorithm': algorithm.metadata(),
                                           'season': int(league['season']), 'week': week,
                                           'completed_week': completed_week,
                                           'actuals_available': bool(actuals),
                                           'actuals_warning': actuals_warning,
                                           'results': results, **model_response})
            if path == '/api/query':
                if not self._require_user():
                    return
                sql = str(self._json_body(25000).get('sql') or '')
                return self.json_response(database.run_analytics_query(self.root, sql))
            if path == '/api/sync':
                state, started = self.sync_job.start()
                return self.json_response({**state, 'started': started}, 202 if started else 409)
            return self.json_response({'error': 'Unknown endpoint'}, 404)
        except (ValueError, SleeperError) as exc:
            return self.json_response({'error': str(exc)}, 400 if isinstance(exc, ValueError) else 502)

    def json_response(self, data, status=200, headers=None):
        self.response = (status, data)
        return data
