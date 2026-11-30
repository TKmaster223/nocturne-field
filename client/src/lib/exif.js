/**
 * Nocturne Field — EXIF and GPS extraction.
 *
 * All parsing happens in the browser. The original file never leaves the
 * device, and the untouched bytes are what get stored in the logbook.
 */

import exifr from 'exifr';

const { gps, parse } = exifr;

/**
 * Read exposure metadata and GPS from an image file.
 *
 * `exifr` handles JPEG, TIFF, and DNG containers. The returned object is
 * deliberately tolerant: every field is optional so a file with no EXIF at
 * all still produces a usable, editable record.
 */
export async function readImageMetadata(file) {
  if (!file) return { metadata: null, latitude: null, longitude: null };

  const [metadata, coordinates] = await Promise.all([
    parse(file, { tiff: true, exif: true, ifd0: true, gps: true, translateValues: true }).catch(() => null),
    gps(file).catch(() => null),
  ]);

  const latitude = coordinates?.latitude ?? metadata?.latitude ?? null;
  const longitude = coordinates?.longitude ?? metadata?.longitude ?? null;

  return { metadata, latitude, longitude };
}

/** Pull the field-editable exposure values out of an EXIF object. */
export function extractExposureFields(metadata) {
  if (!metadata) return {};
  const patch = {};
  if (metadata.ExposureTime != null) {
    const seconds = Number(metadata.ExposureTime);
    if (Number.isFinite(seconds) && seconds > 0) patch.shutter = Number(seconds.toFixed(3));
  }
  if (metadata.FNumber != null) {
    const fNumber = Number(metadata.FNumber);
    if (Number.isFinite(fNumber) && fNumber > 0) patch.aperture = fNumber;
  }
  if (metadata.ISO != null) {
    const iso = Number(metadata.ISO);
    if (Number.isFinite(iso) && iso > 0) patch.iso = iso;
  }
  if (metadata.FocalLength != null) {
    const focal = Number(metadata.FocalLength);
    if (Number.isFinite(focal) && focal > 0) patch.focalLength = focal;
  }
  if (metadata.LensModel) patch.lens = String(metadata.LensModel);
  if (metadata.Model) patch.camera = String(metadata.Model);
  if (metadata.Make) patch.make = String(metadata.Make);
  return patch;
}

/** Describe the camera and lens from an EXIF object, for display. */
export function describeCamera(metadata) {
  if (!metadata) return 'Unknown camera';
  const maker = metadata.Make ? String(metadata.Make).trim() : '';
  const model = metadata.Model ? String(metadata.Model).trim() : '';
  // Many makers repeat their own name in the model string, so a model that
  // already starts with the maker name is not prefixed with it again.
  const camera = maker && model.toLowerCase().startsWith(maker.toLowerCase())
    ? model
    : [maker, model].filter(Boolean).join(' ');
  const lens = metadata.LensModel ? String(metadata.LensModel).trim() : '';
  if (camera && lens) return `${camera} · ${lens}`;
  return camera || lens || 'Unknown camera';
}

/** Format a GPS coordinate pair for display. */
export function formatCoordinates(latitude, longitude) {
  if (latitude == null || longitude == null) return null;
  const lat = `${Math.abs(latitude).toFixed(5)}° ${latitude >= 0 ? 'N' : 'S'}`;
  const lon = `${Math.abs(longitude).toFixed(5)}° ${longitude >= 0 ? 'E' : 'W'}`;
  return `${lat}, ${lon}`;
}

/** A one-line caption describing an observation, used when sharing. */
export function buildTelemetryCaption(entry) {
  const lines = [];
  if (entry.title) lines.push(entry.title);
  const details = [];
  if (entry.shutter) details.push(`${entry.shutter}s`);
  if (entry.aperture) details.push(`ƒ/${entry.aperture}`);
  if (entry.iso) details.push(`ISO ${entry.iso}`);
  if (entry.focalLength) details.push(`${entry.focalLength}mm`);
  if (details.length) lines.push(details.join(' · '));
  const coordinates = formatCoordinates(entry.lat, entry.lon);
  if (coordinates) lines.push(coordinates);
  if (entry.notes) lines.push(entry.notes);
  lines.push('Captured with Nocturne Field');
  return lines.join('\n');
}
