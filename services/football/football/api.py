"""Private WSGI API. Only the portfolio server may supply verified identity."""
import base64
import hmac
import io
import json
import logging
import os
import threading
import time
from http import HTTPStatus
from pathlib import Path

from football import database
from football.server import AppHandler
from football.bets import BetsService
from football.sleeper import SleeperClient
from football.weather import OpenMeteoWeather
from football.jobs import SyncQueue

GET_PATHS = {'catalog', 'periods', 'search', 'record', 'sync', 'query/schema', 'weather/game',
    'replay/catalog', 'replay/games', 'replay/game', 'bets/catalog', 'bets/board',
    'fantasy/bootstrap', 'fantasy/player', 'fantasy/player-search', 'fantasy/league',
    'fantasy/prediction-setup', 'fantasy/matchups', 'fantasy/activity'}
POST_PATHS = {'fantasy/connect', 'fantasy/predictions', 'bets/evaluate', 'query', 'sync'}


class Application:
    def __init__(self, root, key):
        if len(key) < 32:
            raise ValueError('FOOTBALL_SERVICE_KEY must have at least 32 characters')
        self.root, self.key = Path(root), key
        database.initialize(self.root)
        self.queue = SyncQueue(self.root)
        self.sleeper = SleeperClient(self.root)
        self.weather = OpenMeteoWeather(self.root)
        self.bets = BetsService(self.root)
        self.revision = None
        self.lock = threading.Lock()
        self.capacity = threading.BoundedSemaphore(4)
        self.rates = {}

    def respond(self, start, status, data):
        body = json.dumps(data, allow_nan=False).encode()
        if len(body) > 8 * 1024 * 1024:
            status, body = 413, b'{"error":"Result is too large"}'
        start(f'{status} {HTTPStatus(status).phrase}', [('Content-Type', 'application/json'),
            ('Cache-Control', 'private, no-store'), ('Content-Length', str(len(body)))])
        return [body]

    def __call__(self, env, start):
        reply = lambda status, data: self.respond(start, status, data)
        if not hmac.compare_digest(env.get('HTTP_AUTHORIZATION', ''), 'Bearer ' + self.key):
            return reply(401, {'error': 'Service authentication required'})
        try:
            encoded = env.get('HTTP_X_FOOTBALL_IDENTITY', '')
            if len(encoded) > 2048:
                raise ValueError()
            identity = json.loads(base64.urlsafe_b64decode(encoded + '=' * (-len(encoded) % 4)))
            if type(identity.get('id')) is not int or identity['id'] <= 0 or type(identity.get('is_admin')) is not bool:
                raise ValueError()
        except (ValueError, TypeError, AttributeError):
            return reply(401, {'error': 'Verified identity required'})
        method = env.get('REQUEST_METHOD')
        path = env.get('PATH_INFO', '')
        allowed = GET_PATHS if method == 'GET' else POST_PATHS if method == 'POST' else set()
        if not path.startswith('/api/') or path[5:] not in allowed:
            return reply(404, {'error': 'Not found'})
        if path == '/api/sync' and method == 'POST' and not identity['is_admin']:
            return reply(403, {'error': 'Administrator access required'})
        with self.lock:
            minute = int(time.monotonic() // 60)
            self.rates = {k: v for k, v in self.rates.items() if k[1] == minute}
            rate_key = identity['id'], minute
            count = self.rates.get(rate_key, 0)
            if count >= 120:
                return reply(429, {'error': 'Too many requests. Try again shortly.'})
            self.rates[rate_key] = count + 1
        if not self.capacity.acquire(blocking=False):
            return reply(503, {'error': 'Football is busy. Try again shortly.'})
        try:
            revision_path = self.root / 'data' / 'revision'
            revision = revision_path.read_text() if revision_path.exists() else None
            with self.lock:
                if revision != self.revision:
                    self.bets = BetsService(self.root)
                    self.revision = revision
            length = int(env.get('CONTENT_LENGTH') or 0)
            if length < 0 or length > 25000:
                return reply(413, {'error': 'Invalid request size'})
            body = env['wsgi.input'].read(length) if length else b'{}'
            if path == '/api/sync' and method == 'POST':
                # Sleeper's active season handles January/February correctly.
                state = self.sleeper.state()
                year = int(state.get('season') or state['league_season'])
                result, started = self.queue.start(year)
                return reply(202 if started else 409, {**result, 'started': started})
            handler = AppHandler()
            handler.root = self.root
            handler.identity = {**identity, 'username': str(identity['id'])}
            handler.path = path + ('?' + env['QUERY_STRING'] if env.get('QUERY_STRING') else '')
            handler.headers = {'Content-Length': str(len(body))}
            handler.rfile = io.BytesIO(body)
            handler.sync_job = self.queue
            handler.sleeper, handler.weather_service, handler.bets_service = self.sleeper, self.weather, self.bets
            (handler.do_GET if method == 'GET' else handler.do_POST)()
            return reply(*handler.response)
        except (ValueError, TypeError, KeyError):
            return reply(400, {'error': 'Invalid football request'})
        except Exception:
            logging.exception('Football request failed')
            return reply(503, {'error': 'Football data is temporarily unavailable'})
        finally:
            self.capacity.release()


def create_app():
    return Application(os.environ['FOOTBALL_ROOT'], os.environ['FOOTBALL_SERVICE_KEY'])
