"""Local-first game weather backed by Open-Meteo.

The public service returns compact, queryable game summaries while retaining the
provider response in SQLite for provenance and future algorithm work.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from threading import Lock
from typing import Callable

import requests

from football import database

FORECAST_URL = 'https://api.open-meteo.com/v1/forecast'
HISTORICAL_URL = 'https://archive-api.open-meteo.com/v1/archive'
HOURLY_FIELDS = (
    'temperature_2m', 'apparent_temperature', 'precipitation', 'rain', 'snowfall',
    'weather_code', 'cloud_cover', 'wind_speed_10m', 'wind_gusts_10m',
)
ATTRIBUTION = {
    'name': 'Open-Meteo',
    'url': 'https://open-meteo.com/',
    'license': 'CC BY 4.0',
}


class WeatherError(RuntimeError):
    pass


def _venue(identifier: str, name: str, latitude: float, longitude: float,
           timezone_name: str) -> dict:
    return {'id': identifier, 'name': name, 'latitude': latitude, 'longitude': longitude,
            'timezone': timezone_name, 'altitude_m': None}


# Coordinates are deliberately keyed by nflverse stadium IDs. Special-event
# names override IDs because some international schedule rows reuse a home venue ID.
VENUES = {
    'ATL97': _venue('ATL97', 'Mercedes-Benz Stadium', 33.7554, -84.4008, 'America/New_York'),
    'BAL00': _venue('BAL00', 'M&T Bank Stadium', 39.2780, -76.6227, 'America/New_York'),
    'BOS00': _venue('BOS00', 'Gillette Stadium', 42.0909, -71.2643, 'America/New_York'),
    'BUF00': _venue('BUF00', 'Highmark Stadium', 42.7738, -78.7868, 'America/New_York'),
    'CAR00': _venue('CAR00', 'Bank of America Stadium', 35.2258, -80.8528, 'America/New_York'),
    'CHI98': _venue('CHI98', 'Soldier Field', 41.8623, -87.6167, 'America/Chicago'),
    'CIN00': _venue('CIN00', 'Paycor Stadium', 39.0954, -84.5160, 'America/New_York'),
    'CLE00': _venue('CLE00', 'Huntington Bank Field', 41.5061, -81.6995, 'America/New_York'),
    'DAL00': _venue('DAL00', 'AT&T Stadium', 32.7473, -97.0945, 'America/Chicago'),
    'DEN00': _venue('DEN00', 'Empower Field at Mile High', 39.7439, -105.0201, 'America/Denver'),
    'DET00': _venue('DET00', 'Ford Field', 42.3400, -83.0456, 'America/New_York'),
    'GNB00': _venue('GNB00', 'Lambeau Field', 44.5013, -88.0622, 'America/Chicago'),
    'HOU00': _venue('HOU00', 'NRG Stadium', 29.6847, -95.4107, 'America/Chicago'),
    'IND00': _venue('IND00', 'Lucas Oil Stadium', 39.7601, -86.1639, 'America/Indiana/Indianapolis'),
    'JAX00': _venue('JAX00', 'EverBank Stadium', 30.3239, -81.6373, 'America/New_York'),
    'KAN00': _venue('KAN00', 'GEHA Field at Arrowhead Stadium', 39.0489, -94.4839, 'America/Chicago'),
    'LAX01': _venue('LAX01', 'SoFi Stadium', 33.9535, -118.3392, 'America/Los_Angeles'),
    'MIA00': _venue('MIA00', 'Hard Rock Stadium', 25.9580, -80.2389, 'America/New_York'),
    'MIN01': _venue('MIN01', 'U.S. Bank Stadium', 44.9738, -93.2581, 'America/Chicago'),
    'NAS00': _venue('NAS00', 'Nissan Stadium', 36.1665, -86.7713, 'America/Chicago'),
    'NOR00': _venue('NOR00', 'Caesars Superdome', 29.9509, -90.0813, 'America/Chicago'),
    'NYC01': _venue('NYC01', 'MetLife Stadium', 40.8135, -74.0745, 'America/New_York'),
    'PHI00': _venue('PHI00', 'Lincoln Financial Field', 39.9008, -75.1675, 'America/New_York'),
    'PHO00': _venue('PHO00', 'State Farm Stadium', 33.5276, -112.2626, 'America/Phoenix'),
    'PIT00': _venue('PIT00', 'Acrisure Stadium', 40.4468, -80.0158, 'America/New_York'),
    'SEA00': _venue('SEA00', 'Lumen Field', 47.5952, -122.3316, 'America/Los_Angeles'),
    'SFO01': _venue('SFO01', "Levi's Stadium", 37.4030, -121.9698, 'America/Los_Angeles'),
    'TAM00': _venue('TAM00', 'Raymond James Stadium', 27.9759, -82.5033, 'America/New_York'),
    'VEG00': _venue('VEG00', 'Allegiant Stadium', 36.0908, -115.1830, 'America/Los_Angeles'),
    'WAS00': _venue('WAS00', 'Northwest Stadium', 38.9076, -76.8645, 'America/New_York'),
}

SPECIAL_VENUES = {
    'Wembley Stadium': _venue('LON00', 'Wembley Stadium', 51.5560, -0.2796, 'Europe/London'),
    'Tottenham Hotspur Stadium': _venue(
        'LON02', 'Tottenham Hotspur Stadium', 51.6043, -0.0665, 'Europe/London'),
    'Bernabeu': _venue('MAD01', 'Santiago Bernabéu Stadium', 40.4531, -3.6883, 'Europe/Madrid'),
    'Melbourne Cricket Ground': _venue(
        'MEL00', 'Melbourne Cricket Ground', -37.8199, 144.9834, 'Australia/Melbourne'),
    'FC Bayern Munich Stadium': _venue(
        'MUN01', 'Allianz Arena', 48.2188, 11.6247, 'Europe/Berlin'),
    'Estadio Banorte': _venue('MEX00', 'Estadio Banorte', 19.3029, -99.1505, 'America/Mexico_City'),
    'Stade de France': _venue('PAR00', 'Stade de France', 48.9245, 2.3602, 'Europe/Paris'),
    'Maracana Stadium': _venue(
        'RIO00', 'Maracanã Stadium', -22.9122, -43.2302, 'America/Sao_Paulo'),
}


def resolve_venue(details: dict) -> dict | None:
    name = str(details.get('stadium') or '').strip()
    if name in SPECIAL_VENUES:
        return dict(SPECIAL_VENUES[name])
    venue = VENUES.get(str(details.get('stadium_id') or ''))
    if not venue:
        return None
    result = dict(venue)
    if name:
        result['name'] = name
    return result


def weather_condition(code: int | None, rain_mm: float = 0,
                      snowfall_cm: float = 0, cloud_cover: float | None = None) -> str:
    if snowfall_cm > 0:
        return 'Snow'
    if rain_mm > 0:
        return 'Rain'
    if code == 0:
        return 'Clear'
    if code in {1, 2}:
        return 'Partly cloudy'
    if code == 3 or (cloud_cover is not None and cloud_cover >= 85):
        return 'Overcast'
    if code in {45, 48}:
        return 'Fog'
    if code in {51, 53, 55, 56, 57}:
        return 'Drizzle'
    if code in {61, 63, 65, 66, 67, 80, 81, 82}:
        return 'Rain'
    if code in {71, 73, 75, 77, 85, 86}:
        return 'Snow'
    if code in {95, 96, 99}:
        return 'Thunderstorm'
    return 'Unknown'


def _iso(value: datetime) -> str:
    return value.astimezone(timezone.utc).isoformat().replace('+00:00', 'Z')


def _parse_iso(value: str) -> datetime:
    parsed = datetime.fromisoformat(value.replace('Z', '+00:00'))
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def _numbers(values: list) -> list[float]:
    return [float(value) for value in values if value is not None and not isinstance(value, bool)]


class OpenMeteoWeather:
    def __init__(self, root, *, session: requests.Session | None = None,
                 now: Callable[[], datetime] | None = None) -> None:
        self.root = root
        self.session = session or requests.Session()
        self.session.headers.update({'User-Agent': 'football-research-desk/0.3'})
        self.now = now or (lambda: datetime.now(timezone.utc))
        self.lock = Lock()

    @staticmethod
    def _public(row: dict, cached: bool) -> dict:
        summary = {key: value for key, value in row.items() if key != 'raw'}
        return {'weather': summary, 'cached': cached, 'attribution': ATTRIBUTION}

    def game(self, game_id: str) -> dict:
        # Serialize the local check and fetch so simultaneous requests cannot
        # spend multiple provider calls for the same missing cache entry.
        with self.lock:
            return self._game(game_id)

    def _game(self, game_id: str) -> dict:
        game = database.weather_game(self.root, game_id)
        if not game:
            raise ValueError('Game not found')
        if not game.get('kickoff_at'):
            raise ValueError('This game does not have a kickoff date and time')
        details = game['details']
        roof = str(details.get('roof') or '').strip().lower() or None
        stadium_name = str(details.get('stadium') or '').strip() or None
        indoor = roof in {'closed', 'dome'}
        venue = resolve_venue(details)
        if not indoor and not venue:
            identifier = details.get('stadium_id') or stadium_name or 'unknown venue'
            raise ValueError(f'Weather coordinates are not configured for {identifier}')
        kickoff = _parse_iso(game['kickoff_at'])
        now = self.now().astimezone(timezone.utc)
        cached = database.cached_game_weather(self.root, game_id)
        venue_id = venue['id'] if venue else None
        if cached and self._cache_valid(
                cached, kickoff, venue_id, stadium_name, roof, now):
            return self._public(cached, True)
        if indoor:
            payload = self._indoor_payload(
                game_id, kickoff, venue_id, stadium_name, roof, now, venue)
        else:
            payload = self._fetch_payload(
                game_id, kickoff, venue, stadium_name, roof, now)
        saved = database.save_game_weather(self.root, payload, venue)
        return self._public(saved, False)

    @staticmethod
    def _cache_valid(cached: dict, kickoff: datetime, venue_id: str | None,
                     stadium_name: str | None, roof: str | None, now: datetime) -> bool:
        if cached['kickoff_at'] != _iso(kickoff) or cached['stadium_id'] != venue_id:
            return False
        if cached['stadium_name'] != stadium_name or cached['roof'] != roof:
            return False
        if cached['data_kind'] in {'historical', 'indoor'}:
            return True
        expires_at = cached.get('expires_at')
        return bool(expires_at and _parse_iso(expires_at) > now)

    @staticmethod
    def _indoor_payload(game_id: str, kickoff: datetime, venue_id: str | None,
                        stadium_name: str | None, roof: str | None, now: datetime,
                        venue: dict | None) -> dict:
        return {
            'game_id': game_id, 'stadium_id': venue_id, 'stadium_name': stadium_name,
            'kickoff_at': _iso(kickoff), 'roof': roof, 'data_kind': 'indoor',
            'source': 'nflverse schedule', 'weather_code': None, 'condition': 'Indoor',
            'temperature_c': None, 'apparent_temperature_c': None,
            'temperature_min_c': None, 'temperature_max_c': None,
            'precipitation_mm': 0.0, 'rain_mm': 0.0, 'snowfall_cm': 0.0,
            'cloud_cover_percent': None, 'wind_speed_kph': None, 'wind_gust_kph': None,
            'model_elevation_m': None,
            'venue_altitude_m': venue.get('altitude_m') if venue else None,
            'fetched_at': _iso(now), 'expires_at': None,
            'raw': {'roof': roof, 'note': 'Outdoor weather does not affect a closed venue.'},
        }

    def _fetch_payload(self, game_id: str, kickoff: datetime, venue: dict,
                       stadium_name: str | None, roof: str | None,
                       now: datetime) -> dict:
        game_end = kickoff + timedelta(hours=4)
        historical = now >= game_end + timedelta(hours=1)
        if historical and kickoff.year < 1940:
            raise ValueError('Open-Meteo historical weather begins in 1940')
        if not historical and kickoff > now + timedelta(days=16):
            raise ValueError('Forecast weather is available only within 16 days of kickoff')
        endpoint = HISTORICAL_URL if historical else FORECAST_URL
        params = {
            'latitude': venue['latitude'], 'longitude': venue['longitude'],
            'start_date': kickoff.date().isoformat(),
            'end_date': (game_end + timedelta(hours=1)).date().isoformat(),
            'hourly': ','.join(HOURLY_FIELDS), 'timezone': 'UTC',
        }
        try:
            response = self.session.get(endpoint, params=params, timeout=30)
            response.raise_for_status()
            data = response.json()
        except (requests.RequestException, ValueError) as exc:
            raise WeatherError(f'Open-Meteo request failed: {exc}') from exc
        try:
            summary = self._summarize(data, kickoff, game_end)
        except (KeyError, TypeError, ValueError, IndexError) as exc:
            raise WeatherError('Open-Meteo returned incomplete hourly weather data') from exc
        expires = None if historical else _iso(now + timedelta(hours=3))
        return {
            'game_id': game_id, 'stadium_id': venue['id'], 'stadium_name': stadium_name,
            'kickoff_at': _iso(kickoff), 'roof': roof,
            'data_kind': 'historical' if historical else 'forecast',
            'source': 'open-meteo', **summary,
            'model_elevation_m': data.get('elevation'),
            'venue_altitude_m': venue.get('altitude_m'),
            'fetched_at': _iso(now), 'expires_at': expires,
            'raw': {'request': {'endpoint': endpoint, **params}, 'response': data},
        }

    @staticmethod
    def _summarize(data: dict, kickoff: datetime, game_end: datetime) -> dict:
        hourly = data['hourly']
        times = [_parse_iso(str(value)) for value in hourly['time']]
        start = kickoff.replace(minute=0, second=0, microsecond=0)
        sample_end = game_end.replace(minute=0, second=0, microsecond=0)
        if sample_end < game_end:
            sample_end += timedelta(hours=1)
        indices = [index for index, value in enumerate(times) if start <= value <= sample_end]
        # Open-Meteo precipitation values are sums for the preceding hour. The
        # kickoff-hour value therefore belongs before the game; the next hour
        # is the first interval that overlaps play.
        amount_indices = [index for index, value in enumerate(times)
                          if kickoff < value <= sample_end]
        if not indices:
            raise ValueError('No game-hour samples')

        def values(field: str, selected: list[int] = indices) -> list:
            series = hourly[field]
            return [series[index] for index in selected]

        temperatures = _numbers(values('temperature_2m'))
        apparent = _numbers(values('apparent_temperature'))
        precipitation = _numbers(values('precipitation', amount_indices))
        rain = _numbers(values('rain', amount_indices))
        snowfall = _numbers(values('snowfall', amount_indices))
        clouds = _numbers(values('cloud_cover'))
        winds = _numbers(values('wind_speed_10m'))
        gusts = _numbers(values('wind_gusts_10m'))
        codes = [int(value) for value in values('weather_code') if value is not None]
        kickoff_index = min(indices, key=lambda index: abs((times[index] - kickoff).total_seconds()))
        kickoff_temp = hourly['temperature_2m'][kickoff_index]
        kickoff_apparent = hourly['apparent_temperature'][kickoff_index]
        rain_total = round(sum(rain), 3)
        snow_total = round(sum(snowfall), 3)
        cloud_average = round(sum(clouds) / len(clouds), 1) if clouds else None
        weather_code = max(codes) if codes else None
        return {
            'weather_code': weather_code,
            'condition': weather_condition(weather_code, rain_total, snow_total, cloud_average),
            'temperature_c': float(kickoff_temp) if kickoff_temp is not None else None,
            'apparent_temperature_c': float(kickoff_apparent) if kickoff_apparent is not None else None,
            'temperature_min_c': min(temperatures) if temperatures else None,
            'temperature_max_c': max(temperatures) if temperatures else None,
            'precipitation_mm': round(sum(precipitation), 3),
            'rain_mm': rain_total, 'snowfall_cm': snow_total,
            'cloud_cover_percent': cloud_average,
            'wind_speed_kph': max(winds) if winds else None,
            'wind_gust_kph': max(gusts) if gusts else None,
        }
