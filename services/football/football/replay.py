"""Read-only game replay from locally imported nflverse events.

Player deltas use credited passing/receiving/rushing fields, not yards_gained.
See nflreadr's dictionary_pbp and nflfastR's calculate_stats for field semantics.
No schedule final scores or full-game stat totals enter the replay state.
"""
from __future__ import annotations

import json
import math

from football.database import canonical_team, connect

METRICS = ['completions', 'attempts', 'passing_yards', 'passing_tds', 'interceptions',
           'sacks', 'carries', 'rushing_yards', 'rushing_tds', 'targets', 'receptions',
           'receiving_yards', 'receiving_tds']


def numeric(value):
    try:
        result = float(value)
        return result if math.isfinite(result) else None
    except (ValueError, TypeError):
        return None


def catalog(root):
    with connect(root) as db:
        rows = db.execute('''SELECT season,phase,week,count(*) AS games FROM games g
            WHERE EXISTS (SELECT 1 FROM game_plays p WHERE p.game_id=g.id)
            GROUP BY season,phase,week ORDER BY season DESC,phase DESC,week''').fetchall()
    return {'periods': [dict(row) for row in rows]}


def games(root, season, phase, week):
    season, week = int(season), int(week)
    if not 1999 <= season <= 2200 or not 1 <= week <= 25 or phase not in {'REG', 'POST'}:
        raise ValueError('Choose a valid season, phase, and week')
    with connect(root) as db:
        rows = db.execute('''SELECT g.id,g.home_team,g.away_team,g.kickoff_at,
            json_extract(g.details,'$.gameday') AS gameday,
            (SELECT count(*) FROM game_plays p WHERE p.game_id=g.id) AS plays
            FROM games g WHERE season=? AND phase=? AND week=?
            AND EXISTS (SELECT 1 FROM game_plays p WHERE p.game_id=g.id)
            ORDER BY g.kickoff_at,g.id''', (season, phase, week)).fetchall()
    return {'games': [dict(row) for row in rows]}


def game(root, game_id):
    if not game_id or len(game_id) > 64 or not all(c.isalnum() or c in '-_' for c in game_id):
        raise ValueError('Invalid game ID')
    with connect(root) as db:
        # One consistent snapshot, even while sync replaces the game's rows.
        db.execute('BEGIN')
        info = db.execute('''SELECT id,season,phase,week,home_team,away_team,kickoff_at
            FROM games WHERE id=?''', (game_id,)).fetchone()
        if not info:
            return None
        rows = db.execute('''SELECT play_id,sequence,details FROM game_plays
            WHERE game_id=? ORDER BY sequence LIMIT 2001''', (game_id,)).fetchall()
        if not rows:
            return None
        if len(rows) > 2000:
            raise ValueError('Game exceeds the 2,000-event replay limit')
        identities = db.execute('''SELECT entity_id,name,team,position FROM records
            WHERE game_id=? AND kind='player' AND scope='game'
              AND position IN ('QB','RB','FB','WR','TE')''', (game_id,)).fetchall()
    return build_replay(dict(info), rows, identities)


def build_replay(info, rows, identities=()):
    players, events = {}, []
    home, away = canonical_team(info['home_team']), canonical_team(info['away_team'])
    scores = {home: None, away: None}

    def player(team, identifier, name=None, position=None):
        team = canonical_team(team)
        if not identifier or team not in {home, away}:
            return None
        key = f'{team}:{identifier}'
        if key not in players:
            players[key] = {'key': key, 'id': identifier, 'team': team,
                            'name': name or identifier, 'position': position}
        return key

    for identity in identities:
        player(identity['team'], identity['entity_id'], identity['name'], identity['position'])
    for row in rows:
        p = json.loads(row['details'])
        offense, defense = canonical_team(p.get('posteam')), canonical_team(p.get('defteam'))
        changes, notes = {}, []

        def flag(name):
            return numeric(p.get(name)) == 1

        def add(role, **stats):
            key = player(offense, p.get(f'{role}_player_id'), p.get(f'{role}_player_name'))
            if key:
                delta = changes.setdefault(key, {})
                for metric, value in stats.items():
                    if value:
                        delta[metric] = delta.get(metric, 0) + value
            return key

        def credited(field):
            value = numeric(p.get(field))
            if value is None:
                notes.append(f'Missing {field.replace("_", " ")} credit; not estimated from play gain.')
            return value or 0

        # Accepted penalties that nullify a snap are marked no_play. A penalty
        # flag alone does NOT nullify an otherwise counted play (e.g. declined).
        counts = p.get('play_type') != 'no_play' and not flag('two_point_attempt')
        if counts:
            if flag('sack'):
                add('passer', sacks=1)
            elif flag('pass_attempt'):
                add('passer', attempts=1, completions=int(flag('complete_pass')),
                    passing_yards=credited('passing_yards') if flag('complete_pass') else 0,
                    passing_tds=int(flag('pass_touchdown')), interceptions=int(flag('interception')))
                # Spikes/throwaways normally have no receiver, so get no target.
                add('receiver', targets=1, receptions=int(flag('complete_pass')),
                    receiving_yards=credited('receiving_yards') if flag('complete_pass') else 0)
                if flag('lateral_reception'):
                    add('lateral_receiver', receiving_yards=credited('lateral_receiving_yards'))
                if flag('pass_touchdown'):
                    role = 'td' if p.get('td_player_id') else ('lateral_receiver' if flag('lateral_reception') else 'receiver')
                    add(role, receiving_tds=1)
            if flag('rush_attempt') and not flag('sack'):
                add('rusher', carries=1, rushing_yards=credited('rushing_yards'))
                if flag('lateral_rush'):
                    add('lateral_rusher', rushing_yards=credited('lateral_rushing_yards'))
                if flag('rush_touchdown'):
                    role = 'td' if p.get('td_player_id') else ('lateral_rusher' if flag('lateral_rush') else 'rusher')
                    add(role, rushing_tds=1)
        if not counts:
            notes.append('No standard offensive stats added (no-play event or two-point try).')
        if flag('lateral_reception') or flag('lateral_rush'):
            notes.append('Uses published lateral credits; multi-lateral plays may lack intermediate player credits.')

        # Post-play offense/defense scores take priority. Never reveal the final
        # score from the schedule while replaying an earlier event.
        for team, field in ((home, 'total_home_score'), (away, 'total_away_score'),
                            (offense, 'posteam_score_post'), (defense, 'defteam_score_post')):
            value = numeric(p.get(field))
            if team in scores and value is not None:
                scores[team] = value
        start = numeric(p.get('yardline_100'))
        start = 100 - start if start is not None and 0 <= start <= 100 and offense in scores else None
        distance, gain = numeric(p.get('ydstogo')), numeric(p.get('yards_gained'))
        simple = counts and p.get('play_type') in {'pass', 'run', 'qb_kneel', 'qb_spike'} and not any(
            flag(field) for field in ('penalty', 'interception', 'fumble'))
        end = max(0, min(100, start + gain)) if start is not None and gain is not None and simple else None
        events.append({
            'play_id': row['play_id'], 'sequence': row['sequence'],
            'description': p.get('desc') or 'No description available',
            'type': p.get('play_type') or 'event', 'quarter': p.get('qtr'), 'clock': p.get('time'),
            'offense': offense, 'defense': defense, 'down': p.get('down'), 'distance': distance,
            'scores': dict(scores), 'gain': gain, 'air_yards': numeric(p.get('air_yards')),
            'yards_after_catch': numeric(p.get('yards_after_catch')),
            'penalty': p.get('penalty_type') if flag('penalty') else None,
            'penalty_yards': numeric(p.get('penalty_yards')) if flag('penalty') else None,
            'turnover': flag('interception') or flag('fumble_lost'),
            'touchdown': flag('touchdown'), 'changes': changes, 'notes': notes,
            'field': {'start': start, 'first_down': min(100, start + distance) if start is not None and distance is not None else None,
                      'end': end},
        })
    return {'game': {**info, 'home_team': home, 'away_team': away},
            'players': sorted(players.values(), key=lambda p: (p['team'], p['name'])),
            'metrics': METRICS, 'plays': events,
            'notes': ['Offensive players only. Totals are reconstructed from source events, not the official final box score.',
                      'Scores and stats are through the selected event; clock, down, and field position describe its start.',
                      'The field is a left-to-right schematic, not player tracking. No-play events are included.']}
