/**
 * Nocturne Field — weather telemetry.
 *
 * Open-Meteo needs no API key, which keeps the app usable without any
 * account setup. Responses are cached per location so the console still has
 * something sensible to show when the connection drops in the field.
 */

const CACHE_PREFIX = 'nocturne-weather:';
const CACHE_MAX_AGE = 3 * 60 * 60 * 1000;

const CURRENT_FIELDS = [
  'temperature_2m', 'relative_humidity_2m', 'dew_point_2m', 'cloud_cover',
  'cloud_cover_low', 'cloud_cover_mid', 'cloud_cover_high', 'wind_speed_10m',
  'visibility', 'is_day', 'surface_pressure',
].join(',');

function cacheKey(latitude, longitude) {
  return `${CACHE_PREFIX}${latitude.toFixed(2)}:${longitude.toFixed(2)}`;
}

function readCache(latitude, longitude) {
  try {
    const cached = JSON.parse(localStorage.getItem(cacheKey(latitude, longitude)));
    if (cached?.data && cached?.savedAt) return cached;
  } catch {
    // A corrupt cache should never block the console.
  }
  return null;
}

/**
 * Fetch current conditions from Open-Meteo. Throws on failure so the caller
 * can decide whether to fall back to a cached or estimated reading.
 */
export async function fetchAstronomyWeather(latitude, longitude, signal) {
  const params = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    current: CURRENT_FIELDS,
    timezone: 'auto',
  });
  const response = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`, { signal });
  if (!response.ok) throw new Error('Sky telemetry is temporarily unavailable.');
  const payload = await response.json();
  if (!payload?.current) throw new Error('Sky telemetry returned no current conditions.');
  return payload;
}

/**
 * Reshape an Open-Meteo payload into the shape the console expects.
 */
export function processWeatherForAstronomy(payload, latitude, longitude) {
  if (!payload?.current) return null;
  const current = payload.current;
  const next = {
    temperature: current.temperature_2m,
    humidity: current.relative_humidity_2m,
    dewPoint: current.dew_point_2m,
    cloud: current.cloud_cover,
    cloudLow: current.cloud_cover_low,
    cloudMid: current.cloud_cover_mid,
    cloudHigh: current.cloud_cover_high,
    wind: current.wind_speed_10m,
    visibility: current.visibility,
    pressure: current.surface_pressure,
    isDay: current.is_day,
    latitude,
    longitude,
  };
  const timestamp = Date.now();
  try {
    localStorage.setItem(cacheKey(latitude, longitude), JSON.stringify({ data: next, savedAt: timestamp }));
  } catch {
    // Caching is best effort; a full quota should not break the readout.
  }
  return { data: next, savedAt: timestamp, source: 'live' };
}

/** The last cached reading for a location, if it is still fresh enough. */
export function getCachedWeather(latitude, longitude) {
  const cached = readCache(latitude, longitude);
  if (!cached) return null;
  const age = Date.now() - cached.savedAt;
  if (age > CACHE_MAX_AGE) return { ...cached, stale: true, age };
  return { ...cached, stale: false, age };
}

/** A neutral field estimate, used when neither the network nor a cache helps. */
export function estimateWeather(latitude, longitude) {
  // A rough seasonal estimate from latitude, good enough to keep the dew
  // point and cloud panels meaningful when nothing else is available.
  const seasonal = Math.cos((Math.abs(latitude) / 90) * Math.PI) * 18;
  const temperature = Math.round(seasonal);
  return {
    data: {
      temperature,
      humidity: 68,
      dewPoint: Math.round(temperature - 4),
      cloud: 20,
      cloudLow: 10,
      cloudMid: 14,
      cloudHigh: 24,
      wind: 8,
      visibility: 24000,
      pressure: 1013,
      isDay: 0,
      latitude,
      longitude,
    },
    savedAt: Date.now(),
    source: 'estimate',
  };
}
