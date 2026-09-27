"""Sleeper's external weekly stat projection and league scoring adapter."""
from .core import Component, number, register_external


register_external(
    'sleeper_weekly',
    'Sleeper weekly projection',
    "Sleeper's weekly projected stats scored with this league's scoring settings.",
    source='sleeper',
)


def _fallback_points_key(scoring_settings: dict) -> tuple[str, str]:
    receptions = float(scoring_settings.get('rec') or 0)
    if receptions >= .75:
        return 'pts_ppr', 'Sleeper PPR projection'
    if receptions >= .25:
        return 'pts_half_ppr', 'Sleeper half-PPR projection'
    return 'pts_std', 'Sleeper standard projection'


def project_sleeper(player: dict, projection: dict | None, scoring_settings: dict) -> dict:
    """Score one Sleeper projected stat line with the league's configured weights."""
    result = {
        'player_id': str(player['player_id']),
        'name': player.get('name') or str(player['player_id']),
        'position': player.get('position'),
        'team': player.get('team'),
        'opponent': (projection or {}).get('opponent'),
        'sample_size': 1 if projection else 0,
        'eligible': False,
        'value': None,
        'components': [],
        'source': 'sleeper',
    }
    stats = (projection or {}).get('stats') or {}
    if not stats:
        result['reason'] = 'Sleeper has not published a projection for this player and week.'
        return result
    components = []
    for key, multiplier in scoring_settings.items():
        stat = number(stats.get(key))
        weight = number(multiplier)
        if stat is None or weight is None or stat == 0 or weight == 0:
            continue
        components.append(Component(key, key.replace('_', ' ').title(), stat, weight).payload())
    if not components:
        key, label = _fallback_points_key(scoring_settings)
        value = number(stats.get(key))
        if value is None:
            result['reason'] = 'Sleeper returned projected stats but no compatible fantasy score.'
            return result
        components = [Component(key, label, value).payload()]
    components.sort(key=lambda item: abs(item['contribution']), reverse=True)
    result.update({
        'eligible': True,
        'value': round(sum(item['contribution'] for item in components), 2),
        'components': components,
        'reason': None,
        'updated_at': (projection or {}).get('updated_at') or (projection or {}).get('last_modified'),
    })
    return result


def project_sleeper_many(players: list[dict], projection_rows: list[dict],
                         scoring_settings: dict) -> list[dict]:
    by_player = {str(row.get('player_id')): row for row in projection_rows if row.get('player_id')}
    return [project_sleeper(player, by_player.get(str(player['player_id'])), scoring_settings)
            for player in players]
