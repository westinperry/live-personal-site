"""Actual Sleeper point extraction used to evaluate projections."""
from .core import number


def sleeper_actual_points(matchups: list[dict], player_ids: list[str], *,
                          stats_rows: list[dict] | None = None,
                          scoring_settings: dict | None = None) -> dict[str, float]:
    """Read league-scored weekly points from Sleeper matchup payloads."""
    wanted = set(map(str, player_ids))
    actuals: dict[str, float] = {}
    for matchup in matchups:
        for player_id, value in (matchup.get('players_points') or {}).items():
            player_id = str(player_id)
            value = number(value)
            if player_id in wanted and value is not None:
                actuals[player_id] = round(value, 2)
        for player_id, value in zip(
                matchup.get('starters') or [], matchup.get('starters_points') or []):
            player_id = str(player_id)
            value = number(value)
            if player_id in wanted and player_id not in actuals and value is not None:
                actuals[player_id] = round(value, 2)
    # Matchup totals are authoritative (including explicit zeroes). Free agents
    # have no matchup entry, so score their actual Sleeper stats in league units.
    for row in stats_rows or []:
        player_id = str(row.get('player_id'))
        if player_id not in wanted or player_id in actuals or not scoring_settings:
            continue
        stats = row.get('stats') or {}
        played = (number(stats.get('gms_active')) or 0) > 0
        scored = any(number(stats.get(key)) is not None
                     for key in (*scoring_settings, 'pts_ppr', 'pts_half_ppr', 'pts_std'))
        if not played and not scored:
            continue
        actuals[player_id] = round(sum(
            (number(stats.get(key)) or 0) * (number(weight) or 0)
            for key, weight in scoring_settings.items()), 2)
    return actuals


def attach_actual_components(results: list[dict], stats_rows: list[dict]) -> None:
    """Attach actual stat quantities without substituting totals or projections."""
    by_id = {str(row.get('player_id')): row.get('stats') or {} for row in stats_rows}
    for result in results:
        stats = by_id.get(str(result['player_id']), {})
        terms = [term for component in result.get('components', [])
                 for term in component.get('scoring_terms', [])]
        available = ((number(stats.get('gms_active')) or 0) > 0 or
                     any(number(stats.get(key)) is not None for key in
                         ['pts_ppr', 'pts_std', 'pts_half_ppr', *[t['key'] for t in terms]]))
        for component in result.get('components', []):
            scoring_terms = component.get('scoring_terms', [])
            component['actual_amount'] = None
            component['actual_contribution'] = None
            component['actual_terms'] = []
            if not available or not scoring_terms:
                continue
            actual_terms = [{**term, 'amount': number(stats.get(term['key'])) or 0}
                            for term in scoring_terms]
            component['actual_terms'] = actual_terms
            if component.get('scoring_weight') is not None:
                component['actual_amount'] = sum(term['amount'] for term in actual_terms)
            component['actual_contribution'] = round(sum(
                term['amount'] * term['weight'] for term in actual_terms), 2)
