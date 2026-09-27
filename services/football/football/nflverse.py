from __future__ import annotations

import csv
import gzip
import hashlib
import json
import re
import tempfile
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any, Iterable

import requests

SOURCE_ROOT = "https://github.com/nflverse/nflverse-data/releases/download"
DATASETS = {
    "team_stats": ("stats_team", "stats_team_reg_{year}.csv.gz"),
    "player_stats": ("stats_player", "stats_player_reg_{year}.csv.gz"),
    # Older roster releases provide CSV but not CSV.GZ, so use the format
    # consistently available across seasons.
    "rosters": ("rosters", "roster_{year}.csv"),
    "schedules": ("schedules", "games.csv.gz"),
    "player_week": ("stats_player", "stats_player_week_{year}.csv.gz"),
    "team_week": ("stats_team", "stats_team_week_{year}.csv.gz"),
    "play_by_play": ("pbp", "play_by_play_{year}.csv.gz"),
}
TEAM_NAMES = {
    "ARI": "Arizona Cardinals",
    "ATL": "Atlanta Falcons",
    "BAL": "Baltimore Ravens",
    "BUF": "Buffalo Bills",
    "CAR": "Carolina Panthers",
    "CHI": "Chicago Bears",
    "CIN": "Cincinnati Bengals",
    "CLE": "Cleveland Browns",
    "DAL": "Dallas Cowboys",
    "DEN": "Denver Broncos",
    "DET": "Detroit Lions",
    "GB": "Green Bay Packers",
    "HOU": "Houston Texans",
    "IND": "Indianapolis Colts",
    "JAX": "Jacksonville Jaguars",
    "KC": "Kansas City Chiefs",
    "LA": "Los Angeles Rams",
    "LAC": "Los Angeles Chargers",
    "LV": "Las Vegas Raiders",
    "MIA": "Miami Dolphins",
    "MIN": "Minnesota Vikings",
    "NE": "New England Patriots",
    "NO": "New Orleans Saints",
    "NYG": "New York Giants",
    "NYJ": "New York Jets",
    "PHI": "Philadelphia Eagles",
    "PIT": "Pittsburgh Steelers",
    "SEA": "Seattle Seahawks",
    "SF": "San Francisco 49ers",
    "TB": "Tampa Bay Buccaneers",
    "TEN": "Tennessee Titans",
    "WAS": "Washington Commanders",
}

STRING_FIELDS = {
    "player_id",
    "gsis_id",
    "espn_id",
    "sportradar_id",
    "yahoo_id",
    "rotowire_id",
    "pff_id",
    "pfr_id",
    "fantasy_data_id",
    "sleeper_id",
    "smart_id",
    "esb_id",
    "player_name",
    "player_display_name",
    "full_name",
    "first_name",
    "last_name",
    "football_name",
    "position",
    "position_group",
    "depth_chart_position",
    "team",
    "recent_team",
    "season_type",
    "game_type",
    "status",
    "status_description_abbr",
    "birth_date",
    "college",
    "headshot_url",
    "draft_club",
    "game_id",
    "old_game_id",
    "gsis",
    "nfl_detail_id",
    "espn",
}
INTEGER = re.compile(r"^-?\d+$")
NUMBER = re.compile(r"^-?(?:\d+\.?\d*|\d*\.\d+)(?:[eE][+-]?\d+)?$")


class NflverseError(RuntimeError):
    """Raised when an nflverse dataset cannot be downloaded or parsed."""


def atomic_write(path: Path, content: bytes):
    """An interrupted refresh must not truncate a usable source file."""
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as stream:
            temporary = Path(stream.name)
            stream.write(content)
        temporary.replace(path)
    finally:
        if temporary and temporary.exists():
            temporary.unlink()


def dataset_url(tag: str, filename: str) -> str:
    return f"{SOURCE_ROOT}/{tag}/{filename}"


def _coerce(field: str, value: str) -> Any:
    if value == "":
        return None
    if field in STRING_FIELDS or field.endswith('_id') or ";" in value:
        return value
    if INTEGER.fullmatch(value):
        return int(value)
    if NUMBER.fullmatch(value):
        return float(value)
    return value


def normalize_row(row: dict[str, str]) -> dict[str, Any]:
    return {field: _coerce(field, value) for field, value in row.items()}


class NflverseClient:
    def __init__(self, root: Path) -> None:
        self.raw_root = root / "raw" / "nflverse"
        self.session = requests.Session()
        self.session.headers.update({"User-Agent": "football-stats/0.2"})

    def fetch(self, tag: str, filename: str, year: int, refresh: bool = False) -> Path:
        destination = self.raw_root / str(year) / filename
        metadata_path = destination.with_name(f"{destination.name}.metadata.json")
        if destination.exists() and not refresh:
            return destination

        url = dataset_url(tag, filename)
        destination.parent.mkdir(parents=True, exist_ok=True)
        temporary = None
        try:
            # PBP is wide: never hold the response, decompressed CSV, and row
            # dictionaries for a whole season in memory simultaneously.
            with self.session.get(url, timeout=60, stream=True) as response:
                response.raise_for_status()
                digest, size = hashlib.sha256(), 0
                with tempfile.NamedTemporaryFile(dir=destination.parent, suffix=destination.suffix,
                                                  delete=False) as stream:
                    temporary = Path(stream.name)
                    for chunk in response.iter_content(1024 * 1024):
                        size += len(chunk)
                        if size > 512 * 1024 * 1024:
                            raise NflverseError(f'Source exceeds the 512 MiB download limit: {url}')
                        stream.write(chunk)
                        digest.update(chunk)
                required = {'season', 'game_id', 'play_id', 'season_type', 'week'} if tag == 'pbp' else {'season'}
                for _ in iter_csv_file(temporary, required=required):
                    pass
                metadata = {
                    'requested_url': url, 'source_url': response.url,
                    'fetched_at': datetime.now(timezone.utc).isoformat(),
                    'content_type': response.headers.get('content-type'),
                    'bytes': size, 'sha256': digest.hexdigest(),
                }
                temporary.replace(destination)
        except requests.RequestException as exc:
            raise NflverseError(f"Could not download {url}: {exc}") from exc
        finally:
            if temporary and temporary.exists():
                temporary.unlink()
        atomic_write(metadata_path, (json.dumps(metadata, indent=2) + '\n').encode())
        return destination


def read_csv_file(path: Path) -> list[dict[str, str]]:
    return list(iter_csv_file(path))


def iter_csv_file(path: Path, *, required=frozenset({'season'})):
    """Validate and yield one row at a time, including offline cached files."""
    try:
        opener = gzip.open if path.suffix == ".gz" else open
        with opener(path, "rt", encoding="utf-8-sig", newline="") as source:
            reader = csv.DictReader(source)
            if not reader.fieldnames or not required.issubset(reader.fieldnames):
                raise ValueError(f'CSV is missing required columns: {", ".join(sorted(required))}')
            if len(set(reader.fieldnames)) != len(reader.fieldnames):
                raise ValueError('Duplicate CSV columns')
            for row in reader:
                if None in row or any(value is None for value in row.values()):
                    raise ValueError('Malformed CSV row')
                yield row
    except (OSError, EOFError, csv.Error, UnicodeError, ValueError) as exc:
        raise NflverseError(f"Could not parse {path}: {exc}") from exc


def _player_id(row: dict[str, str]) -> str:
    identifier = row.get("gsis_id") or row.get("player_id")
    if identifier:
        return identifier
    name = row.get("full_name") or row.get("player_display_name") or "unknown"
    team = row.get("team") or row.get("recent_team") or "FA"
    return f"unlinked:{team}:{re.sub(r'[^a-z0-9]+', '-', name.lower()).strip('-')}"


def _age_on_season_end(birth_date: str | None, year: int) -> int | None:
    if not birth_date:
        return None
    try:
        born = date.fromisoformat(birth_date)
    except ValueError:
        return None
    season_end = date(year + 1, 2, 1)
    return season_end.year - born.year - (
        (season_end.month, season_end.day) < (born.month, born.day)
    )


def _latest_rosters(rows: Iterable[dict[str, str]]) -> dict[str, dict[str, str]]:
    latest: dict[str, dict[str, str]] = {}
    for row in rows:
        player_id = _player_id(row)
        current = latest.get(player_id)
        week = int(row.get("week") or 0)
        current_week = int(current.get("week") or 0) if current else -1
        if current is None or week >= current_week:
            latest[player_id] = row
    return latest


def build_dataset(
    year: int,
    team_rows: Iterable[dict[str, str]],
    player_rows: Iterable[dict[str, str]],
    roster_rows: Iterable[dict[str, str]],
    selected_team: str = "all",
    schedule_rows: Iterable[dict[str, str]] = (),
) -> dict[str, Any]:
    team_stats = {row["team"]: row for row in team_rows if row.get("team")}
    available = sorted(team_stats)
    selection = selected_team.upper()
    if selection != "ALL" and selection not in team_stats:
        raise NflverseError(
            f"Unknown team {selected_team!r}. Available: {', '.join(available)}"
        )
    selected = available if selection == "ALL" else [selection]

    dataset: dict[str, Any] = {
        "schema_version": 2,
        "source": "nflverse/nflverse-data",
        "updated_at": datetime.now(timezone.utc).isoformat(),
        "teams": {},
    }
    for team_id in selected:
        dataset["teams"][team_id] = {
            "id": team_id,
            "name": TEAM_NAMES.get(team_id, team_id),
            "seasons": {
                str(year): {
                    "year": year,
                    "summary": {
                        "wins": 0,
                        "losses": 0,
                        "ties": 0,
                        "points_for": 0,
                        "points_against": 0,
                    },
                    "team_stats": normalize_row(team_stats[team_id]),
                    "schedule": [],
                    "players": {},
                }
            },
        }

    latest_rosters = _latest_rosters(roster_rows)
    for player_id, row in latest_rosters.items():
        team_id = row.get("team", "")
        if team_id not in dataset["teams"]:
            continue
        season = dataset["teams"][team_id]["seasons"][str(year)]
        season["players"][player_id] = {
            "id": player_id,
            "name": row.get("full_name") or row.get("football_name") or player_id,
            "age": _age_on_season_end(row.get("birth_date"), year),
            "position": row.get("position") or row.get("depth_chart_position") or None,
            "headshot_url": row.get("headshot_url") or None,
            "roster": normalize_row(row),
            "stats": {},
        }

    for row in player_rows:
        team_id = row.get("recent_team", "")
        if team_id not in dataset["teams"]:
            continue
        season = dataset["teams"][team_id]["seasons"][str(year)]
        player_id = _player_id(row)
        player = season["players"].setdefault(
            player_id,
            {
                "id": player_id,
                "name": row.get("player_display_name") or row.get("player_name") or player_id,
                "age": None,
                "position": row.get("position") or None,
                "headshot_url": row.get("headshot_url") or None,
                "roster": {},
                "stats": {},
            },
        )
        player["name"] = row.get("player_display_name") or player["name"]
        player["position"] = row.get("position") or player["position"]
        player["headshot_url"] = row.get("headshot_url") or player["headshot_url"]
        player["stats"]["regular_season"] = normalize_row(row)

    for row in schedule_rows:
        if row.get("season") != str(year) or row.get("game_type") != "REG":
            continue
        for side, opponent_side in (("home", "away"), ("away", "home")):
            team_id = row.get(f"{side}_team", "")
            if team_id not in dataset["teams"]:
                continue
            team_score_text = row.get(f"{side}_score", "")
            opponent_score_text = row.get(f"{opponent_side}_score", "")
            team_score = int(team_score_text) if team_score_text else None
            opponent_score = int(opponent_score_text) if opponent_score_text else None
            result = None
            if team_score is not None and opponent_score is not None:
                result = (
                    "W"
                    if team_score > opponent_score
                    else "L"
                    if team_score < opponent_score
                    else "T"
                )
            game = normalize_row(row)
            game.update(
                {
                    "home_away": "home" if side == "home" else "away",
                    "opponent": row.get(f"{opponent_side}_team"),
                    "team_score": team_score,
                    "opponent_score": opponent_score,
                    "team_result": result,
                }
            )
            season = dataset["teams"][team_id]["seasons"][str(year)]
            season["schedule"].append(game)
            if result:
                label = {"W": "wins", "L": "losses", "T": "ties"}[result]
                season["summary"][label] += 1
                season["summary"]["points_for"] += team_score
                season["summary"]["points_against"] += opponent_score

    for team in dataset["teams"].values():
        players = team["seasons"][str(year)]["players"]
        team["seasons"][str(year)]["players"] = dict(
            sorted(players.items(), key=lambda item: (item[1]["name"], item[0]))
        )
    return dataset


def _player_filename(player_id: str) -> str:
    safe_id = re.sub(r"[^A-Za-z0-9._-]", "_", player_id).strip("._") or "player"
    if safe_id != player_id:
        digest = hashlib.sha256(player_id.encode("utf-8")).hexdigest()[:8]
        safe_id = f"{safe_id}-{digest}"
    return f"{safe_id}.json"


def write_player_files(root: Path, dataset: dict[str, Any]) -> int:
    """Write self-contained player-year files grouped under their team."""
    written = 0
    generated_at = dataset["updated_at"]
    for team in dataset["teams"].values():
        for year, season in team["seasons"].items():
            players_dir = root / "data" / "teams" / team["id"] / year / "players"
            players_dir.mkdir(parents=True, exist_ok=True)
            index: list[dict[str, Any]] = []
            expected_files = {"index.json"}
            for player in season["players"].values():
                filename = _player_filename(player["id"])
                expected_files.add(filename)
                document = {
                    "schema_version": 1,
                    "source": dataset["source"],
                    "generated_at": generated_at,
                    "team": {"id": team["id"], "name": team["name"]},
                    "year": int(year),
                    "player": player,
                }
                (players_dir / filename).write_text(
                    json.dumps(document, indent=2) + "\n", encoding="utf-8"
                )
                index.append(
                    {
                        "id": player["id"],
                        "name": player["name"],
                        "position": player["position"],
                        "has_stats": bool(player["stats"]),
                        "file": filename,
                    }
                )
                written += 1

            (players_dir / "index.json").write_text(
                json.dumps(index, indent=2) + "\n", encoding="utf-8"
            )
            for old_file in players_dir.glob("*.json"):
                if old_file.name not in expected_files:
                    old_file.unlink()
    return written


def merge_datasets(existing: dict[str, Any], incoming: dict[str, Any]) -> dict[str, Any]:
    """Merge newly synchronized seasons without discarding older years."""
    if existing.get("schema_version") != incoming["schema_version"]:
        return incoming
    for team_id, incoming_team in incoming["teams"].items():
        team = existing["teams"].setdefault(
            team_id,
            {"id": team_id, "name": incoming_team["name"], "seasons": {}},
        )
        team["name"] = incoming_team["name"]
        team["seasons"].update(incoming_team["seasons"])
    existing["source"] = incoming["source"]
    existing["updated_at"] = incoming["updated_at"]
    existing["teams"] = dict(sorted(existing["teams"].items()))
    return existing


def sync_year(
    root: Path, year: int, selected_team: str = "all", refresh: bool = False,
    export_json: bool = False, offline: bool = False,
) -> dict[str, Any]:
    from football.database import import_season

    client = NflverseClient(root)
    downloaded: dict[str, Path] = {}
    warnings = []
    for key, (tag, filename_template) in DATASETS.items():
        filename = filename_template.format(year=year)
        if offline:
            path = client.raw_root / str(year) / filename
            if not path.exists():
                if key == 'play_by_play':
                    warnings.append('No cached play-by-play file; existing plays preserved. Run an online sync to download it.')
                    continue
                if key.endswith('_week'):
                    continue
                raise NflverseError(f'Missing cached source: {path}')
            downloaded[key] = path
        else:
            try:
                downloaded[key] = client.fetch(tag, filename, year, refresh)
            except NflverseError as exc:
                cause = exc.__cause__
                if (key == 'play_by_play' and isinstance(cause, requests.HTTPError)
                        and cause.response is not None and cause.response.status_code == 404):
                    warnings.append(f'Play-by-play is not published for {year} yet; existing plays preserved.')
                    continue
                raise

    sources = {key: (iter_csv_file(path, required={'season', 'game_id', 'play_id', 'season_type', 'week'})
                    if key == 'play_by_play' else read_csv_file(path))
               for key, path in downloaded.items()}
    has_post = any(str(g['season']) == str(year) and g['game_type'] in {'WC','DIV','CON','SB'}
                   and g.get('home_score') not in ('',None) for g in sources['schedules'])
    if has_post:
        for kind in ('team','player'):
            filename = f'stats_{kind}_post_{year}.csv.gz'
            path = client.raw_root / str(year) / filename
            if offline and not path.exists():
                continue
            if not offline:
                path = client.fetch(f'stats_{kind}', filename, year, refresh)
            sources[f'{kind}_post'] = read_csv_file(path)
            downloaded[f'{kind}_post'] = path
    sources['_paths'] = list(downloaded.values())
    report = {}
    count = import_season(root, year, sources, selected_team, report=report)
    result = {'records': count, 'year': year, 'plays': report.get('plays', 0),
              'play_games': report.get('play_games', 0), 'warnings': warnings}
    if not export_json:
        return result

    incoming = build_dataset(
        year,
        sources['team_stats'], sources['player_stats'], sources['rosters'],
        selected_team,
        sources['schedules'],
    )
    data_dir = root / "data"
    data_dir.mkdir(parents=True, exist_ok=True)
    dataset_path = data_dir / "football.json"
    if dataset_path.exists():
        try:
            existing = json.loads(dataset_path.read_text(encoding="utf-8"))
        except (json.JSONDecodeError, OSError) as exc:
            raise NflverseError(f"Could not read existing dataset {dataset_path}: {exc}") from exc
        dataset = merge_datasets(existing, incoming)
    else:
        dataset = incoming
    dataset_path.write_text(
        json.dumps(dataset, indent=2) + "\n", encoding="utf-8"
    )
    teams = [
        {"id": team["id"], "name": team["name"]}
        for team in incoming["teams"].values()
    ]
    year_dir = data_dir / "years" / str(year)
    year_dir.mkdir(parents=True, exist_ok=True)
    (year_dir / "teams.json").write_text(
        json.dumps(teams, indent=2) + "\n", encoding="utf-8"
    )
    write_player_files(root, incoming)
    return result
