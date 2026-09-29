import { FootballError } from "./types";
import { getPool } from "../../db";
import { dataset, seasons, savePart } from "./store";
import { providerJSON } from "./providers";
import { VENUES, SPECIAL_VENUES } from "./venues";
import {
  identifier,
  integer,
  number,
  round,
  type Data,
  type SeasonData,
} from "./types";
export const ATTRIBUTION = {
  name: "Open-Meteo",
  url: "https://open-meteo.com/",
  license: "CC BY 4.0",
};
export function condition(
  code: number | null,
  rain = 0,
  snow = 0,
  cloud: number | null = null,
) {
  if (snow > 0) return "Snow";
  if (rain > 0) return "Rain";
  if (code === 0) return "Clear";
  if ([1, 2].includes(code!)) return "Partly cloudy";
  if (code === 3 || (cloud !== null && cloud >= 85)) return "Overcast";
  if ([45, 48].includes(code!)) return "Fog";
  if ([51, 53, 55, 56, 57].includes(code!)) return "Drizzle";
  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code!)) return "Rain";
  if ([71, 73, 75, 77, 85, 86].includes(code!)) return "Snow";
  if ([95, 96, 99].includes(code!)) return "Thunderstorm";
  return "Unknown";
}
export function summarize(data: Data, kickoff: number) {
  const h = data.hourly;
  if (!Array.isArray(h?.time))
    throw new FootballError("Incomplete weather data");
  const times = h.time.map((t: string) =>
      Date.parse(t.endsWith("Z") ? t : t + "Z"),
    ),
    start = Math.floor(kickoff / 3600000) * 3600000,
    end = Math.ceil((kickoff + 4 * 3600000) / 3600000) * 3600000;
  const indices: number[] = times.flatMap((t: number, i: number) =>
      t >= start && t <= end ? [i] : [],
    ),
    amount = indices.filter((i) => times[i] > kickoff);
  if (!indices.length) throw new FootballError("No game-hour weather samples");
  function values(field: string, selection = indices): number[] {
    if (!Array.isArray(h[field]))
      throw new FootballError("Incomplete weather data");
    return selection
      .map((i) => number(h[field][i]))
      .filter((n): n is number => n !== null);
  }
  const min = (a: number[]) => (a.length ? Math.min(...a) : null),
    max = (a: number[]) => (a.length ? Math.max(...a) : null),
    sum = (a: number[]) =>
      round(
        a.reduce((s, v) => s + v, 0),
        3,
      );
  const temps = values("temperature_2m"),
    rain = sum(values("rain", amount)),
    snow = sum(values("snowfall", amount)),
    clouds = values("cloud_cover"),
    cloud = clouds.length ? round(sum(clouds) / clouds.length, 1) : null,
    code = max(values("weather_code"));
  const nearest = indices.reduce(
    (a, i) =>
      Math.abs(times[i] - kickoff) < Math.abs(times[a] - kickoff) ? i : a,
    indices[0],
  );
  return {
    weather_code: code,
    condition: condition(code, rain, snow, cloud),
    temperature_c: number(h.temperature_2m[nearest]),
    apparent_temperature_c: number(h.apparent_temperature?.[nearest]),
    temperature_min_c: min(temps),
    temperature_max_c: max(temps),
    precipitation_mm: sum(values("precipitation", amount)),
    rain_mm: rain,
    snowfall_cm: snow,
    cloud_cover_percent: cloud,
    wind_speed_kph: max(values("wind_speed_10m")),
    wind_gust_kph: max(values("wind_gusts_10m")),
  };
}
export async function weatherGame(value: unknown) {
  const id = identifier(value, "game ID"),
    year = integer(id.slice(0, 4), "game season", 1999, 2100),
    games: Data[] = await dataset(year, "games"),
    game = games.find((g) => g.id === id);
  if (!game || !game.kickoff_at)
    throw new FootballError("This game has no imported kickoff time.");
  const details = game.details,
    roof = String(details.roof || "").toLowerCase(),
    indoor = ["closed", "dome"].includes(roof),
    venue = SPECIAL_VENUES[details.stadium] || VENUES[details.stadium_id];
  if (!indoor && !venue)
    throw new FootballError(
      "Weather coordinates are not configured for this venue.",
    );
  const cached = await dataset(year, `weather_${id}`),
    now = Date.now(),
    kickoff = Date.parse(game.kickoff_at);
  if (
    cached?.weather &&
    (cached.weather.expires_at === null ||
      Date.parse(cached.weather.expires_at) > now)
  )
    return { weather: cached.weather, attribution: ATTRIBUTION, cached: true };
  const base = {
    game_id: id,
    stadium_id: venue?.id || null,
    stadium_name: details.stadium || venue?.name || null,
    kickoff_at: game.kickoff_at,
    roof,
    venue_altitude_m: null,
    fetched_at: new Date(now).toISOString(),
  };
  let weather: Data, raw: Data;
  if (indoor) {
    weather = {
      ...base,
      data_kind: "indoor",
      source: "nflverse schedule",
      weather_code: null,
      condition: "Indoor",
      temperature_c: null,
      apparent_temperature_c: null,
      temperature_min_c: null,
      temperature_max_c: null,
      precipitation_mm: 0,
      rain_mm: 0,
      snowfall_cm: 0,
      cloud_cover_percent: null,
      wind_speed_kph: null,
      wind_gust_kph: null,
      model_elevation_m: null,
      expires_at: null,
    };
    raw = { roof };
  } else {
    const historical = now >= kickoff + 5 * 3600000;
    if (!historical && kickoff > now + 16 * 86400000)
      throw new FootballError(
        "Forecast weather is available within 16 days of kickoff.",
      );
    const endpoint = historical
      ? "https://archive-api.open-meteo.com/v1/archive"
      : "https://api.open-meteo.com/v1/forecast";
    const params = new URLSearchParams({
      latitude: String(venue.latitude),
      longitude: String(venue.longitude),
      start_date: new Date(kickoff).toISOString().slice(0, 10),
      end_date: new Date(kickoff + 5 * 3600000).toISOString().slice(0, 10),
      hourly:
        "temperature_2m,apparent_temperature,precipitation,rain,snowfall,weather_code,cloud_cover,wind_speed_10m,wind_gusts_10m",
      timezone: "UTC",
    });
    const response = await providerJSON(endpoint + "?" + params, 10800000);
    weather = {
      ...base,
      ...summarize(response, kickoff),
      data_kind: historical ? "historical" : "forecast",
      source: "open-meteo",
      model_elevation_m: response.elevation,
      expires_at: historical ? null : new Date(now + 10800000).toISOString(),
    };
    raw = { request: { endpoint, ...Object.fromEntries(params) }, response };
  }
  const generation = (await seasons()).find(
    (s) => s.season === year,
  )?.generation;
  if (generation) {
    const db = await getPool().getConnection();
    try {
      await savePart(db, year, generation, `weather_${id}`, {
        weather,
        raw,
        attribution: ATTRIBUTION,
      });
    } finally {
      db.release();
    }
  }
  return { weather, cached: false, attribution: ATTRIBUTION };
}
