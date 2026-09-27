import json

from football.nflverse import (
    build_dataset,
    merge_datasets,
    normalize_row,
    read_csv_file,
    write_player_files,
)


TEAM_ROWS = [
    {
        "season": "2025",
        "team": "NE",
        "season_type": "REG",
        "games": "17",
        "passing_yards": "4200",
        "passing_epa": "12.5",
    },
    {
        "season": "2025",
        "team": "BUF",
        "season_type": "REG",
        "games": "17",
        "passing_yards": "4000",
        "passing_epa": "10.0",
    },
]
PLAYER_ROWS = [
    {
        "player_id": "00-001",
        "player_display_name": "Example Quarterback",
        "position": "QB",
        "headshot_url": "https://example.test/qb.png",
        "season": "2025",
        "season_type": "REG",
        "recent_team": "NE",
        "games": "17",
        "passing_yards": "4200",
        "fantasy_points": "301.25",
    }
]
ROSTER_ROWS = [
    {
        "season": "2025",
        "team": "NE",
        "position": "QB",
        "full_name": "Example Quarterback",
        "birth_date": "2000-01-15",
        "gsis_id": "00-001",
        "headshot_url": "https://example.test/qb.png",
        "week": "18",
    }
]
SCHEDULE_ROWS = [
    {
        "game_id": "2025_01_NE_BUF",
        "season": "2025",
        "game_type": "REG",
        "week": "1",
        "away_team": "NE",
        "away_score": "24",
        "home_team": "BUF",
        "home_score": "20",
    }
]


def test_normalize_row_preserves_ids_and_coerces_stats():
    row = normalize_row({"player_id": "00-001", "games": "17", "epa": "1.25", "empty": ""})
    assert row == {"player_id": "00-001", "games": 17, "epa": 1.25, "empty": None}


def test_builds_team_season_and_merges_roster_with_stats():
    data = build_dataset(
        2025, TEAM_ROWS, PLAYER_ROWS, ROSTER_ROWS, schedule_rows=SCHEDULE_ROWS
    )
    assert list(data["teams"]) == ["BUF", "NE"]
    season = data["teams"]["NE"]["seasons"]["2025"]
    assert season["team_stats"]["passing_yards"] == 4200
    assert season["summary"] == {
        "wins": 1,
        "losses": 0,
        "ties": 0,
        "points_for": 24,
        "points_against": 20,
    }
    assert season["schedule"][0]["opponent"] == "BUF"
    player = season["players"]["00-001"]
    assert player["name"] == "Example Quarterback"
    assert player["position"] == "QB"
    assert player["stats"]["regular_season"]["fantasy_points"] == 301.25


def test_can_select_one_team():
    data = build_dataset(2025, TEAM_ROWS, PLAYER_ROWS, ROSTER_ROWS, "NE")
    assert list(data["teams"]) == ["NE"]


def test_writes_one_self_contained_file_per_player(tmp_path):
    data = build_dataset(2025, TEAM_ROWS, PLAYER_ROWS, ROSTER_ROWS, "NE")
    assert write_player_files(tmp_path, data) == 1

    players_dir = tmp_path / "data" / "teams" / "NE" / "2025" / "players"
    document = json.loads((players_dir / "00-001.json").read_text())
    index = json.loads((players_dir / "index.json").read_text())

    assert document["team"] == {"id": "NE", "name": "New England Patriots"}
    assert document["year"] == 2025
    assert document["player"]["id"] == "00-001"
    assert document["player"]["stats"]["regular_season"]["passing_yards"] == 4200
    assert index == [
        {
            "id": "00-001",
            "name": "Example Quarterback",
            "position": "QB",
            "has_stats": True,
            "file": "00-001.json",
        }
    ]


def test_merge_retains_existing_years():
    existing = build_dataset(2024, TEAM_ROWS, PLAYER_ROWS, ROSTER_ROWS, "NE")
    incoming = build_dataset(2025, TEAM_ROWS, PLAYER_ROWS, ROSTER_ROWS, "NE")

    merged = merge_datasets(existing, incoming)

    assert list(merged["teams"]["NE"]["seasons"]) == ["2024", "2025"]


def test_reads_uncompressed_csv_used_by_older_roster_releases(tmp_path):
    path = tmp_path / "roster_2022.csv"
    path.write_text("season,team,gsis_id\n2022,BUF,00-001\n", encoding="utf-8")

    assert read_csv_file(path) == [
        {"season": "2022", "team": "BUF", "gsis_id": "00-001"}
    ]
