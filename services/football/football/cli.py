from __future__ import annotations

import argparse
from pathlib import Path

from football.nflverse import NflverseError, sync_year
import os


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="nflverse football stats and comparison UI")
    subparsers = parser.add_subparsers(dest="command", required=True)
    sync = subparsers.add_parser("sync", help="download and normalize an nflverse season")
    sync.add_argument("--year", type=int, nargs="+", required=True, help="one or more seasons")
    sync.add_argument("--team", default="all", help="NFL team abbreviation or 'all'")
    sync.add_argument("--refresh", action="store_true", help="replace cached source files")
    sync.add_argument("--export-json", action="store_true", help="also update legacy season JSON exports")
    subparsers.add_parser('migrate', help='build SQLite from every locally cached season (no downloads)')
    return parser


def main() -> None:
    root = Path(os.environ['FOOTBALL_ROOT']).resolve()
    args = build_parser().parse_args()
    if args.command in {'sync','migrate'}:
        try:
            years = args.year if args.command == 'sync' else sorted(
                int(p.name) for p in (root / 'raw' / 'nflverse').glob('*') if p.is_dir() and p.name.isdigit()
            )
            for year in years:
                print(f'Importing {year}…', flush=True)
                result = sync_year(root, year, getattr(args,'team','all'), getattr(args,'refresh',False),
                                   getattr(args,'export_json',False), offline=args.command == 'migrate')
                print(f"  {result['records']:,} records saved", flush=True)
                print(f"  {result['plays']:,} plays across {result['play_games']:,} games updated", flush=True)
                for warning in result['warnings']:
                    print(f'  Note: {warning}', flush=True)
        except (NflverseError, ValueError) as exc:
            raise SystemExit(f"Sync failed: {exc}") from exc
        print(f"Database: {root / 'data' / 'football.db'}")
