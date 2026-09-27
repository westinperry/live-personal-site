"""Small, cached client for Sleeper's public read-only NFL API."""
from __future__ import annotations

import json
import time
from pathlib import Path
from threading import Lock
import tempfile
from urllib.parse import quote, urlencode

import requests

BASE_URL = "https://api.sleeper.app/v1"
PROJECTIONS_URL = "https://api.sleeper.app/projections"


class SleeperError(RuntimeError):
    pass


class SleeperClient:
    def __init__(self, root: Path) -> None:
        self.root = root
        self.session = requests.Session()
        self.session.headers.update({"User-Agent": "football-research-desk/0.2"})
        self.cache: dict[str, tuple[float, object]] = {}
        self.lock = Lock()
        self.directory_lock = Lock()

    def _request(self, url: str, cache_key: str, ttl: int):
        now = time.time()
        with self.lock:
            cached = self.cache.get(cache_key)
            if cached and now - cached[0] < ttl:
                return cached[1]
        try:
            response = self.session.get(url, timeout=30)
            response.raise_for_status()
            data = response.json()
        except requests.RequestException as exc:
            raise SleeperError(f"Sleeper request failed: {exc}") from exc
        except ValueError as exc:
            raise SleeperError("Sleeper returned an invalid response") from exc
        if data is None:
            raise SleeperError("Sleeper could not find that user or league")
        with self.lock:
            if len(self.cache) >= 512:
                self.cache.pop(next(iter(self.cache)))
            self.cache[cache_key] = (now, data)
        return data

    def get(self, path: str, ttl: int = 120):
        return self._request(f"{BASE_URL}{path}", path, ttl)

    def state(self) -> dict:
        return self.get("/state/nfl", ttl=300)

    def user(self, identity: str) -> dict:
        identity = identity.strip()
        if not identity or len(identity) > 64:
            raise ValueError("Enter a valid Sleeper username or user ID")
        return self.get(f"/user/{quote(identity, safe='')}", ttl=600)

    def leagues(self, user_id: str, season: str) -> list[dict]:
        return self.get(f"/user/{quote(user_id, safe='')}/leagues/nfl/{quote(season, safe='')}", ttl=180)

    def league(self, league_id: str) -> dict:
        return self.get(f"/league/{quote(league_id, safe='')}", ttl=180)

    def users(self, league_id: str) -> list[dict]:
        return self.get(f"/league/{quote(league_id, safe='')}/users", ttl=180)

    def rosters(self, league_id: str) -> list[dict]:
        return self.get(f"/league/{quote(league_id, safe='')}/rosters", ttl=90)

    def matchups(self, league_id: str, week: int) -> list[dict]:
        if not 1 <= week <= 18:
            raise ValueError("Week must be between 1 and 18")
        return self.get(f"/league/{quote(league_id, safe='')}/matchups/{week}", ttl=60)

    def transactions(self, league_id: str, week: int) -> list[dict]:
        if not 1 <= week <= 18:
            raise ValueError("Week must be between 1 and 18")
        return self.get(f"/league/{quote(league_id, safe='')}/transactions/{week}", ttl=120)

    def projections(self, season: int, week: int, positions: list[str]) -> list[dict]:
        """Read Sleeper's app projection feed, which is not part of its v1 docs."""
        if not 2000 <= season <= 2100 or not 1 <= week <= 18:
            raise ValueError('Invalid projection season or week')
        allowed = {'QB', 'RB', 'WR', 'TE', 'K', 'DEF'}
        selected = sorted(set(positions))
        if not selected or any(position not in allowed for position in selected):
            raise ValueError('Invalid projection positions')
        query = urlencode([('season_type', 'regular'),
                           *[('position[]', position) for position in selected]])
        path = f"/nfl/{season}/{week}?{query}"
        data = self._request(f"{PROJECTIONS_URL}{path}", f"projections:{path}", 600)
        if not isinstance(data, list):
            raise SleeperError('Sleeper returned invalid projection data')
        return data

    def stats(self, season: int, week: int, positions: list[str]) -> list[dict]:
        """Read actual weekly stats, including players absent from league rosters."""
        if not 2000 <= season <= 2100 or not 1 <= week <= 18:
            raise ValueError('Invalid stats season or week')
        selected = sorted(set(positions))
        if not selected or any(p not in {'QB', 'RB', 'WR', 'TE', 'K', 'DEF'} for p in selected):
            raise ValueError('Invalid stats positions')
        query = urlencode([('season_type', 'regular'),
                           *[('position[]', position) for position in selected]])
        path = f"/nfl/{season}/{week}?{query}"
        data = self._request(f"https://api.sleeper.app/stats{path}", f"stats:{path}", 60)
        if not isinstance(data, list):
            raise SleeperError('Sleeper returned invalid stats data')
        return data

    def players(self) -> dict:
        """Cache Sleeper's large ID directory on disk for at most one fetch per day."""
        with self.directory_lock:
            path = self.root / "data" / "sleeper_players.json"
            if path.exists() and time.time() - path.stat().st_mtime < 86400:
                try:
                    return json.loads(path.read_text(encoding="utf-8"))
                except (OSError, json.JSONDecodeError):
                    pass
            data = self.get("/players/nfl", ttl=86400)
            path.parent.mkdir(parents=True, exist_ok=True)
            temporary = path.with_suffix(".tmp")
            temporary.write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")
            temporary.replace(path)
            return data
