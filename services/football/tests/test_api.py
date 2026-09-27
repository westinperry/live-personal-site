import base64
import io
import json
from football.api import Application
from football.jobs import SyncQueue, connection, worker
from football.projections import algorithms

KEY = 'test-service-key-' * 4

def request(app, path='/api/catalog', method='GET', identity=None, key=KEY, body=None):
    payload = json.dumps(body or {}).encode()
    env = {'PATH_INFO': path, 'REQUEST_METHOD': method, 'HTTP_AUTHORIZATION': 'Bearer '+key,
           'wsgi.input': io.BytesIO(payload), 'CONTENT_LENGTH': str(len(payload))}
    if identity is not None:
        env['HTTP_X_FOOTBALL_IDENTITY'] = base64.urlsafe_b64encode(json.dumps(identity).encode()).decode()
    status = []
    response = b''.join(app(env, lambda s, h: status.append(int(s.split()[0]))))
    return status[0], json.loads(response)


def test_every_endpoint_requires_service_key_and_verified_identity(tmp_path):
    app = Application(tmp_path, KEY)
    for path in ['/api/catalog', '/api/search', '/api/sync', '/api/replay/catalog', '/api/query/schema']:
        assert request(app, path)[0] == 401
        assert request(app, path, identity={'id': 1, 'is_admin': False}, key='bad')[0] == 401
    assert request(app, identity={'id': 1, 'is_admin': False})[0] == 200
    assert request(app, '/api/auth/login', 'POST', {'id': 1, 'is_admin': False})[0] == 404
    assert request(app, '/', identity={'id': 1, 'is_admin': False})[0] == 404


def test_admin_only_sync_and_durable_queue(tmp_path, monkeypatch):
    app = Application(tmp_path, KEY)
    assert request(app, '/api/sync', 'POST', {'id': 1, 'is_admin': False})[0] == 403
    monkeypatch.setattr(app.sleeper, 'state', lambda: {'season': '2025', 'league_season': '2026'})
    assert request(app, '/api/sync', 'POST', {'id': 1, 'is_admin': True})[0] == 202
    assert SyncQueue(tmp_path).snapshot()['year'] == 2025
    assert request(app, '/api/sync', 'POST', {'id': 1, 'is_admin': True})[0] == 409
    monkeypatch.setattr('football.nflverse.sync_year', lambda *a, **kw: {'records': 12, 'plays': 30})
    worker(tmp_path, once=True)
    assert SyncQueue(tmp_path).snapshot()['status'] == 'completed'
    assert (tmp_path/'data/revision').exists()


def test_interrupted_job_recovers_and_models_are_sleeper_only(tmp_path, monkeypatch):
    queue = SyncQueue(tmp_path)
    queue.start(2026)
    with connection(tmp_path) as db:
        db.execute("UPDATE jobs SET status='running'")
    monkeypatch.setattr('football.nflverse.sync_year', lambda *a, **kw: {'records': 1})
    worker(tmp_path, once=True)
    assert queue.snapshot()['status'] == 'completed'
    assert [a['id'] for a in algorithms()] == ['sleeper_weekly']
