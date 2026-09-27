from football.sleeper import SleeperClient


class FakeResponse:
    def raise_for_status(self):
        return None

    def json(self):
        return [{'player_id': '1', 'stats': {'pts_ppr': 20}}]


def test_projection_feed_filters_positions_and_is_cached(tmp_path, monkeypatch):
    client = SleeperClient(tmp_path)
    calls = []

    def get(url, timeout):
        calls.append((url, timeout))
        return FakeResponse()

    monkeypatch.setattr(client.session, 'get', get)
    first = client.projections(2026, 3, ['WR', 'QB', 'QB'])
    second = client.projections(2026, 3, ['QB', 'WR'])
    assert first == second
    assert len(calls) == 1
    assert calls[0][0].startswith('https://api.sleeper.app/projections/nfl/2026/3?')
    assert 'position%5B%5D=QB' in calls[0][0]
    assert 'position%5B%5D=WR' in calls[0][0]


def test_actual_stats_feed_is_separate_from_projections_and_cached(tmp_path, monkeypatch):
    client = SleeperClient(tmp_path)
    calls = []

    def get(url, timeout):
        calls.append(url)
        return FakeResponse()

    monkeypatch.setattr(client.session, 'get', get)
    client.projections(2025, 1, ['QB'])
    first = client.stats(2025, 1, ['QB', 'WR', 'QB'])
    assert client.stats(2025, 1, ['WR', 'QB']) == first
    assert len(calls) == 2
    assert calls[1].startswith('https://api.sleeper.app/stats/nfl/2025/1?')
    assert 'season_type=regular' in calls[1]
    assert 'position%5B%5D=WR' in calls[1]
