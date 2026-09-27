"""Persistent sync queue on the Hostinger volume; one worker holds an OS lock."""
from contextlib import contextmanager
import json
import sqlite3
import time
from datetime import datetime, timezone
from pathlib import Path


@contextmanager
def connection(root):
    path = Path(root) / 'data' / 'jobs.db'
    path.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(path, timeout=5)
    db.row_factory = sqlite3.Row
    db.execute('PRAGMA journal_mode=WAL')
    db.execute('CREATE TABLE IF NOT EXISTS jobs (id INTEGER PRIMARY KEY, status TEXT NOT NULL, year INTEGER NOT NULL, started_at TEXT, finished_at TEXT, result TEXT)')
    db.execute("CREATE UNIQUE INDEX IF NOT EXISTS one_active_sync ON jobs((1)) WHERE status IN ('queued','running')")
    try:
        with db:
            yield db
    finally:
        db.close()


def now():
    return datetime.now(timezone.utc).isoformat()


class SyncQueue:
    def __init__(self, root):
        self.root = root

    def snapshot(self):
        with connection(self.root) as db:
            row = db.execute('SELECT * FROM jobs ORDER BY id DESC LIMIT 1').fetchone()
        if not row:
            return {'status': 'idle', 'year': None}
        result = dict(row)
        result.update(json.loads(result.pop('result') or '{}'))
        return result

    def start(self, year=None):
        year = year or datetime.now(timezone.utc).year
        if not isinstance(year, int) or not 1999 <= year <= 2100:
            raise ValueError('Invalid season')
        try:
            with connection(self.root) as db:
                db.execute("INSERT INTO jobs(status,year) VALUES('queued',?)", (year,))
        except sqlite3.IntegrityError:
            return self.snapshot(), False
        return self.snapshot(), True


def worker(root, once=False):
    import fcntl
    from football.nflverse import sync_year
    root = Path(root)
    (root / 'data').mkdir(parents=True, exist_ok=True)
    with (root / 'data' / 'sync.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        with connection(root) as db:
            db.execute("UPDATE jobs SET status='queued' WHERE status='running'")
        while True:
            with connection(root) as db:
                job = db.execute("SELECT * FROM jobs WHERE status='queued' ORDER BY id LIMIT 1").fetchone()
                if job:
                    db.execute("UPDATE jobs SET status='running',started_at=? WHERE id=?", (now(), job['id']))
            if job:
                try:
                    result = sync_year(root, job['year'], refresh=True)
                    status = 'completed'
                    # Publish a revision only after the transactional import succeeds.
                    revision = root / 'data' / 'revision'
                    temporary = revision.with_suffix('.tmp')
                    temporary.write_text(str(time.time_ns()))
                    temporary.replace(revision)
                except Exception:
                    # Do not expose provider URLs, filesystem locations or credentials to users.
                    import logging
                    logging.exception('Football sync failed')
                    result, status = {'error': 'Import failed. Ask an administrator to inspect the worker log.'}, 'failed'
                with connection(root) as db:
                    db.execute('UPDATE jobs SET status=?,finished_at=?,result=? WHERE id=?',
                               (status, now(), json.dumps(result), job['id']))
            if once:
                return
            time.sleep(2)


if __name__ == '__main__':
    import os
    worker(os.environ['FOOTBALL_ROOT'])
