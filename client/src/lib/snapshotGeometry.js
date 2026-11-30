/**
 * Static map snapshot geometry.
 *
 * The snapshot surface is authored at a fixed 640 x 420 CSS pixels and
 * rendered at twice that for a HiDPI output. These helpers own the Web
 * Mercator maths and the tile bookkeeping, and they are kept free of React
 * so that the component file stays a pure component module.
 */

export const SNAPSHOT_WIDTH = 640;
export const SNAPSHOT_HEIGHT = 420;
export const DEVICE_SCALE = 2;
export const TILE_SIZE = 256;

/** Zoom presets offered for the snapshot surface. */
export const SNAPSHOT_ZOOM_PRESETS = [
  { id: 'site', label: 'Site', zoom: 11 },
  { id: 'region', label: 'Region', zoom: 8 },
  { id: 'area', label: 'Area', zoom: 6 },
  { id: 'wide', label: 'Wide', zoom: 4 },
];

export function clampLatitude(value) {
  return Math.min(85.0511, Math.max(-85.0511, value));
}

export function normalizeLongitude(value) {
  const longitude = Number(value);
  if (!Number.isFinite(longitude)) return 0;
  return ((longitude + 180) % 360 + 360) % 360 - 180;
}

/** Web Mercator projection to absolute pixel coordinates at a given zoom. */
export function project(lat, lon, zoom) {
  const scale = TILE_SIZE * 2 ** zoom;
  const latitude = clampLatitude(lat) * Math.PI / 180;
  const sine = Math.sin(latitude);
  return {
    x: (normalizeLongitude(lon) + 180) / 360 * scale,
    y: (0.5 - Math.log((1 + sine) / (1 - sine)) / (4 * Math.PI)) * scale,
  };
}

export function unproject(x, y, zoom) {
  const scale = TILE_SIZE * 2 ** zoom;
  const longitude = x / scale * 360 - 180;
  const latitude = Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / scale))) * (180 / Math.PI);
  return { lat: latitude, lon: normalizeLongitude(longitude) };
}

/** Resolve a tile URL template for one tile coordinate. */
export function tileUrl(template, zoom, x, y) {
  return template
    .replace('{z}', String(zoom))
    .replace('{x}', String(x))
    .replace('{y}', String(y));
}

/**
 * Google Maps and similar hosted APIs answer with a structured error body
 * when a key is missing, over quota, or the referrer is not allowed. The
 * status code alone does not distinguish those cases, so the body is
 * inspected for the well known error markers.
 */
export function classifyTileFailure(status, body) {
  if (status === 401 || status === 403) {
    return {
      kind: 'auth',
      message: 'The map service rejected this request. A valid API key is required for hosted snapshots.',
    };
  }
  if (status === 429) {
    return {
      kind: 'quota',
      message: 'The map service quota is exhausted. Wait for the quota to reset or switch to a keyless provider.',
    };
  }
  if (status === 400 || status === 412) {
    return {
      kind: 'quota',
      message: 'The map service reported a quota or referrer problem for this request.',
    };
  }
  if (body && /api key|apikey|key expired|referer|referrer|quota|projectnotfound/i.test(body)) {
    return {
      kind: 'quota',
      message: 'The map service reported a key or quota problem for this request.',
    };
  }
  return {
    kind: 'network',
    message: 'The snapshot tiles could not be fetched. Check the connection and try again.',
  };
}

/**
 * The tile grid that covers one frame.
 *
 * `project` returns coordinates in *world pixels* at the given zoom, where
 * one world pixel is one screen pixel at that zoom. The canvas, however, is
 * addressed in *device pixels*, which are `DEVICE_SCALE` times larger. The
 * two spaces are kept apart here: the origin is expressed in world pixels,
 * and the drawing offsets are converted to device pixels at the end.
 *
 * @param {number} latitude   centre latitude
 * @param {number} longitude  centre longitude
 * @param {number} zoom       slippy map zoom level
 * @param {number} width      canvas width in device pixels
 * @param {number} height     canvas height in device pixels
 */
export function tileGridFor(latitude, longitude, zoom, width, height) {
  const scale = DEVICE_SCALE;
  const center = project(latitude, longitude, zoom);

  // The canvas is `width / scale` world pixels across, because each world
  // pixel is drawn as `scale` device pixels.
  const originX = center.x - width / scale / 2;
  const originY = center.y - height / scale / 2;

  const firstTileX = Math.floor(originX / TILE_SIZE);
  const firstTileY = Math.floor(originY / TILE_SIZE);
  const lastTileX = Math.floor((originX + width / scale) / TILE_SIZE);
  const lastTileY = Math.floor((originY + height / scale) / TILE_SIZE);

  const tiles = [];
  for (let tileX = firstTileX; tileX <= lastTileX; tileX += 1) {
    for (let tileY = firstTileY; tileY <= lastTileY; tileY += 1) {
      tiles.push({ x: tileX, y: tileY });
    }
  }

  return { tiles, originX, originY, scale };
}

/** The percentage offset of a coordinate within the frame. */
export function positionPercent(latitude, longitude, zoom, targetLat, targetLon, width, height) {
  const scale = DEVICE_SCALE;
  const center = project(latitude, longitude, zoom);
  const originX = center.x - width / scale / 2;
  const originY = center.y - height / scale / 2;
  const target = project(targetLat, targetLon, zoom);
  return {
    left: `${((target.x - originX) / (width / scale)) * 100}%`,
    top: `${((target.y - originY) / (height / scale)) * 100}%`,
  };
}
