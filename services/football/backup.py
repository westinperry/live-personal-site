"""Create a consistent, new SQLite backup; never overwrite an existing file."""
import argparse
import sqlite3
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('source', type=Path)
parser.add_argument('destination', type=Path)
args = parser.parse_args()
if not args.source.is_file():
    parser.error('Source database does not exist')
args.destination.parent.mkdir(parents=True, exist_ok=True)
# Reserve exclusively so a typo cannot overwrite another database.
with args.destination.open('xb'):
    pass
try:
    source = sqlite3.connect(args.source.resolve().as_uri() + '?mode=ro', uri=True)
    destination = sqlite3.connect(args.destination)
    try:
        source.backup(destination, pages=1024)
        result = destination.execute('PRAGMA integrity_check').fetchone()[0]
        if result != 'ok':
            raise RuntimeError('Backup integrity check failed')
    finally:
        destination.close()
        source.close()
except BaseException:
    args.destination.unlink(missing_ok=True)
    raise
print(f'Verified SQLite backup: {args.destination}')
