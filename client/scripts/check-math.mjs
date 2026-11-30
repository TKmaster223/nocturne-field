/*
 * Nocturne Field — arithmetic checks.
 *
 * These exercise the exposure engine against known values so a change to the
 * formulae cannot silently alter the numbers a photographer plans around.
 */

import assert from 'node:assert/strict';
import {
  BORTLE_LABELS,
  SENSOR_PRESETS,
  assessDewRisk,
  bortleToSQM,
  calculate500Rule,
  calculateDewPoint,
  calculateDewPoint as dewPoint,
  calculateExposure,
  calculateFOV,
  calculateLunarIllumination,
  calculateLunarPosition,
  calculateNPFShutter,
  calculatePlateScale,
  calculateSkyBrightness,
  calculateStarTrailArcseconds,
  calculateSuggestedISO,
  cropFactor,
  estimateBortleFromDistance,
  formatDuration,
  formatShutter,
  getTwilightTimes,
  haversineKm,
  nearestShutter,
  sqmToBortle,
  sunAltitude,
  trailRisk,
} from '../src/lib/astronomy.js';
import {
  buildTelemetryCaption,
  describeCamera,
  extractExposureFields,
  formatCoordinates,
} from '../src/lib/exif.js';

let checks = 0;
function check(name, fn) {
  fn();
  checks += 1;
}

/* ---- NPF rule ---- */

check('NPF matches the published formula', () => {
  // t = (35 * N + 30 * pitch) / FL
  // Full frame, f/2.8, 20 mm, 5.94 um, declination 0.
  const expected = (35 * 2.8 + 30 * 5.94) / 20;
  assert.ok(Math.abs(calculateNPFShutter(2.8, 5.94, 20) - expected) < 1e-9);
});

check('NPF shortens as declination moves away from the equator', () => {
  const equator = calculateNPFShutter(2, 4, 50, 0);
  const poleward = calculateNPFShutter(2, 4, 50, 60);
  assert.ok(poleward > equator);
  // cos(60) = 0.5, so the limit should roughly double.
  assert.ok(Math.abs(poleward / equator - 2) < 0.02);
});

check('NPF never drops below half a second', () => {
  assert.equal(calculateNPFShutter(0.7, 0.3, 2000), 0.5);
});

check('NPF responds to aperture and pixel pitch', () => {
  // A slower aperture permits a longer exposure under the NPF rule.
  const fast = calculateNPFShutter(1.4, 4, 35);
  const slow = calculateNPFShutter(4, 4, 35);
  assert.ok(slow > fast);
  const coarse = calculateNPFShutter(2, 6, 35);
  const fine = calculateNPFShutter(2, 3, 35);
  assert.ok(coarse > fine);
  const long = calculateNPFShutter(2, 4, 200);
  const wide = calculateNPFShutter(2, 4, 20);
  assert.ok(long < wide);
});

/* ---- 500 rule ---- */

check('500 rule matches 500 divided by focal length', () => {
  assert.equal(calculate500Rule(50), 10);
  assert.equal(calculate500Rule(24), 500 / 24);
});

check('500 rule respects the crop factor', () => {
  // A 500/24 APS-C body behaves like a 750 mm lens on full frame.
  assert.ok(calculate500Rule(24, 1.5) < calculate500Rule(24, 1));
});

check('500 rule is more generous than NPF on a modern sensor', () => {
  const npf = calculateNPFShutter(1.8, 3.76, 35);
  const legacy = calculate500Rule(35, 1);
  assert.ok(legacy > npf * 1.5);
});

/* ---- Plate scale and drift ---- */

check('plate scale matches 206.265 * pitch / focal length', () => {
  assert.ok(Math.abs(calculatePlateScale(5.94, 20) - (206.265 * 5.94) / 20) < 1e-9);
});

check('star drift is 15.041 arcseconds per second', () => {
  const drift = calculateStarTrailArcseconds(10, 20, 5.94, 0);
  assert.ok(Math.abs(drift.arcseconds - 150.41) < 0.01);
});

check('star drift shrinks toward the pole', () => {
  const equator = calculateStarTrailArcseconds(30, 20, 5.94, 0);
  const pole = calculateStarTrailArcseconds(30, 20, 5.94, 90);
  assert.ok(pole.arcseconds < equator.arcseconds * 0.02);
});

check('drift in pixels uses the plate scale', () => {
  const drift = calculateStarTrailArcseconds(10, 20, 5.94, 0);
  assert.ok(Math.abs(drift.pixels - drift.arcseconds / drift.pixelScale) < 1e-9);
});

/* ---- Trail risk zones ---- */

check('trail risk zones cover the expected thresholds', () => {
  assert.equal(trailRisk(7.2, 10).tone, 'safe');
  assert.equal(trailRisk(8, 10).tone, 'sweet');
  assert.equal(trailRisk(12, 10).tone, 'marginal');
  assert.equal(trailRisk(20, 10).tone, 'danger');
  assert.equal(trailRisk(8, 10).label, 'Sweet spot');
});

/* ---- Shutter ladder ---- */

check('nearest shutter picks the standard stop at or below the limit', () => {
  assert.equal(nearestShutter(9.4), 8);
  assert.equal(nearestShutter(8), 8);
  assert.equal(nearestShutter(0.4), 0.5);
  assert.equal(nearestShutter(3.2), 3.2);
});

/* ---- ISO suggestion ---- */

check('brighter skies suggest a higher ISO', () => {
  // A brighter sky forces a shorter exposure, so more gain is needed to
  // collect the same signal.
  const dark = calculateSuggestedISO(2, 2.8, 10, 'full-frame');
  const bright = calculateSuggestedISO(8, 2.8, 10, 'full-frame');
  assert.ok(bright > dark);
});

check('faster glass suggests a lower ISO', () => {
  const fast = calculateSuggestedISO(3, 1.4, 10, 'full-frame');
  const slow = calculateSuggestedISO(3, 4, 10, 'full-frame');
  assert.ok(fast < slow);
});

check('a longer exposure suggests a lower ISO', () => {
  const long = calculateSuggestedISO(3, 2.8, 30, 'full-frame');
  const short = calculateSuggestedISO(3, 2.8, 2, 'full-frame');
  assert.ok(long < short);
});

check('suggested ISO lands on a standard stop', () => {
  const standard = [100, 200, 400, 800, 1600, 3200, 6400, 12800, 25600, 51200];
  for (let bortle = 1; bortle <= 9; bortle += 1) {
    const iso = calculateSuggestedISO(bortle, 2.8, 10, 'full-frame');
    assert.ok(standard.includes(iso), `ISO ${iso} is not a standard stop`);
  }
});

check('suggested ISO stays inside the supported range', () => {
  assert.ok(calculateSuggestedISO(1, 0.7, 0.5, 'phone') <= 51200);
  assert.ok(calculateSuggestedISO(9, 32, 30, 'full-frame') >= 100);
});

/* ---- Sky brightness ---- */

check('sky brightness falls as the Bortle class rises', () => {
  const dark = calculateSkyBrightness(1, 0, 0, 0);
  const bright = calculateSkyBrightness(9, 0, 0, 0);
  assert.ok(dark > bright);
  assert.ok(Math.abs(dark - 22.0) < 0.01);
});

check('moonlight reduces the sky brightness when the moon is up', () => {
  const clear = calculateSkyBrightness(3, 0, 0, 0);
  const moonlit = calculateSkyBrightness(3, 1, 60, 0);
  assert.ok(moonlit < clear);
});

check('a moon below the horizon barely affects the sky', () => {
  const clear = calculateSkyBrightness(3, 0, -20, 0);
  const moonlit = calculateSkyBrightness(3, 1, -20, 0);
  assert.ok(Math.abs(clear - moonlit) < 0.2);
});

check('cloud lifts the sky brightness', () => {
  const clear = calculateSkyBrightness(3, 0, 0, 0);
  const cloudy = calculateSkyBrightness(3, 0, 0, 100);
  assert.ok(cloudy > clear);
});

/* ---- Dew point ---- */

check('dew point is below air temperature', () => {
  const point = calculateDewPoint(15, 80);
  assert.ok(point < 15);
  assert.ok(point > 5);
});

check('saturation puts the dew point at the air temperature', () => {
  assert.ok(Math.abs(calculateDewPoint(20, 100) - 20) < 0.05);
});

check('dew risk escalates as the margin closes', () => {
  // Boundaries: a margin at or under 5 degrees is a watch, 3 is moderate,
  // and 1 is high.
  assert.equal(assessDewRisk(20, 14, 3).level, 'low');
  assert.equal(assessDewRisk(20, 15, 3).level, 'watch');
  assert.equal(assessDewRisk(20, 18.5, 3).level, 'moderate');
  assert.equal(assessDewRisk(20, 19.5, 3).level, 'high');
});

/* ---- Field of view ---- */

check('field of view matches the rectilinear formula', () => {
  const fov = calculateFOV(36, 50);
  const expected = (2 * Math.atan(36 / (2 * 50)) * 180) / Math.PI;
  assert.ok(Math.abs(fov - expected) < 1e-9);
  assert.ok(Math.abs(calculateFOV(36, 36) - 53.13) < 0.01);
});

/* ---- Sensor presets ---- */

check('every sensor preset has a usable pixel pitch', () => {
  for (const sensor of SENSOR_PRESETS) {
    assert.ok(sensor.pixelPitch > 0.3, `${sensor.id} pitch`);
    assert.ok(sensor.width > 0 && sensor.height > 0, `${sensor.id} dimensions`);
    assert.ok(sensor.name.length > 0);
  }
});

check('crop factor for full frame is close to one', () => {
  const fullFrame = SENSOR_PRESETS.find((s) => s.id === 'ff-24');
  assert.ok(Math.abs(cropFactor(fullFrame) - 1) < 0.01);
});

check('crop factor for APS-C is close to 1.53', () => {
  const apsc = SENSOR_PRESETS.find((s) => s.id === 'apsc-24');
  assert.ok(Math.abs(cropFactor(apsc) - 1.53) < 0.03);
});

/* ---- Bortle conversions ---- */

check('Bortle and SQM convert back and forth', () => {
  for (let bortle = 1; bortle <= 9; bortle += 1) {
    assert.equal(sqmToBortle(bortleToSQM(bortle)), bortle);
  }
});

check('every Bortle class has a label', () => {
  for (let bortle = 1; bortle <= 9; bortle += 1) {
    assert.ok(BORTLE_LABELS[bortle], `missing label for ${bortle}`);
  }
});

check('distance decay darkens the sky with distance', () => {
  assert.ok(estimateBortleFromDistance(0, 5) === 5);
  assert.ok(estimateBortleFromDistance(20, 5) < 5);
  assert.ok(estimateBortleFromDistance(100, 5) < estimateBortleFromDistance(20, 5));
  assert.ok(estimateBortleFromDistance(200, 5) >= 1);
});

/* ---- Lunar position ---- */

check('moon illumination is a fraction between zero and one', () => {
  const moon = calculateLunarIllumination(new Date('2026-11-30T00:00:00Z'));
  assert.ok(moon.illumination >= 0 && moon.illumination <= 1);
  assert.ok(moon.name.length > 0);
});

check('moon altitude is a plausible angle', () => {
  const position = calculateLunarPosition(new Date('2026-11-30T00:00:00Z'), 28.27, -16.64);
  assert.ok(position.altitude >= -90 && position.altitude <= 90);
  assert.ok(position.declination >= -29 && position.declination <= 29);
});

/* ---- Solar position and twilight ---- */

check('the sun is up at midday in the northern summer', () => {
  const noon = new Date('2026-06-21T12:00:00Z');
  assert.ok(sunAltitude(noon, 40, 0) > 60);
});

check('the sun is down at local midnight', () => {
  const midnight = new Date('2026-06-21T00:00:00Z');
  assert.ok(sunAltitude(midnight, 0, 0) < -10);
});

check('the sun is below the horizon at the north pole in winter', () => {
  const noon = new Date('2026-12-21T12:00:00Z');
  assert.ok(sunAltitude(noon, 89, 0) < 0);
});

check('the astronomical night window exists and is ordered', () => {
  const window = getTwilightTimes(new Date('2026-11-30T22:00:00Z'), 28.27, -16.64);
  assert.ok(window.start instanceof Date);
  assert.ok(window.end instanceof Date);
  assert.ok(window.end > window.start);
  assert.ok(window.altitude <= 90);
});

/* ---- Geography ---- */

check('great-circle distance matches a known separation', () => {
  // Teide to Roque de los Muchachos, roughly 133 km across Tenerife.
  const d = haversineKm({ lat: 28.2723, lon: -16.6425 }, { lat: 28.7543, lon: -17.8900 });
  assert.ok(d > 125 && d < 140, `distance was ${d}`);
  assert.equal(haversineKm({ lat: 10, lon: 20 }, { lat: 10, lon: 20 }), 0);
  // One degree of latitude is about 111 km.
  const degree = haversineKm({ lat: 0, lon: 0 }, { lat: 1, lon: 0 });
  assert.ok(Math.abs(degree - 111.19) < 0.5, `one degree was ${degree}`);
});

/* ---- Full exposure calculation ---- */

check('the exposure engine keeps the NPF limit below the 500 rule', () => {
  const exposure = calculateExposure({
    focalLength: 35, aperture: 1.8, pixelPitch: 3.76, bortle: 4, crop: 1,
  });
  assert.ok(exposure.npf < exposure.fiveHundred);
  assert.ok(exposure.recommendedShutter <= exposure.npf);
  assert.ok(exposure.plateScale > 0);
});

check('a brighter sky shortens the exposure engine NPF limit', () => {
  const dark = calculateExposure({ focalLength: 20, aperture: 2, pixelPitch: 4, bortle: 1 });
  const bright = calculateExposure({ focalLength: 20, aperture: 2, pixelPitch: 4, bortle: 9 });
  assert.ok(bright.npf < dark.npf);
});

check('the background warning fires on a bright sky', () => {
  assert.equal(calculateExposure({ focalLength: 20, aperture: 2, pixelPitch: 4, bortle: 8 }).backgroundWarning, true);
  assert.equal(calculateExposure({ focalLength: 20, aperture: 2, pixelPitch: 4, bortle: 3 }).backgroundWarning, false);
});

check('the background warning fires under a bright moon on a middling sky', () => {
  const exposure = calculateExposure({
    focalLength: 20, aperture: 2, pixelPitch: 4, bortle: 6,
    moonIllumination: 0.95, lunarAltitude: 40,
  });
  assert.equal(exposure.backgroundWarning, true);
});

/* ---- Formatting ---- */

check('shutter formatting uses fractions below half a second', () => {
  assert.equal(formatShutter(0.5), '0.5s');
  assert.equal(formatShutter(0.25), '4″');
  assert.equal(formatShutter(15), '15s');
});

check('duration formatting gives hours and minutes', () => {
  assert.equal(formatDuration(90 * 60000), '1h 30m');
  assert.equal(formatDuration(0), '0h 00m');
});

/* ---- EXIF extraction ---- */

check('exposure fields are pulled out of an EXIF object', () => {
  const fields = extractExposureFields({
    ExposureTime: 0.00625,
    FNumber: 7.1,
    ISO: 100,
    FocalLength: 135,
    Make: 'Canon',
    Model: 'Canon EOS 40D',
  });
  assert.equal(fields.shutter, 0.006);
  assert.equal(fields.aperture, 7.1);
  assert.equal(fields.iso, 100);
  assert.equal(fields.focalLength, 135);
  assert.equal(fields.make, 'Canon');
  assert.equal(fields.camera, 'Canon EOS 40D');
});

check('an EXIF object without exposure data yields nothing', () => {
  assert.deepEqual(extractExposureFields(null), {});
  assert.deepEqual(extractExposureFields({}), {});
});

check('the camera description does not repeat the maker name', () => {
  assert.equal(describeCamera({ Make: 'Canon', Model: 'Canon EOS 40D' }), 'Canon EOS 40D');
  assert.equal(describeCamera({ Make: 'Nikon', Model: 'D850' }), 'Nikon D850');
  assert.equal(describeCamera({ Model: 'ILCE-7M4' }), 'ILCE-7M4');
  assert.equal(describeCamera(null), 'Unknown camera');
});

check('a camera with a lens reads both', () => {
  assert.equal(
    describeCamera({ Make: 'Nikon', Model: 'D850', LensModel: 'Nikkor 24-70mm f/2.8E' }),
    'Nikon D850 · Nikkor 24-70mm f/2.8E',
  );
});

check('coordinates format with a hemisphere', () => {
  assert.equal(formatCoordinates(28.2723, -16.6425), '28.27230° N, 16.64250° W');
  assert.equal(formatCoordinates(-33.8688, 151.2093), '33.86880° S, 151.20930° E');
  assert.equal(formatCoordinates(null, null), null);
});

check('the telemetry caption carries the exposure and the coordinates', () => {
  const caption = buildTelemetryCaption({
    title: 'Orion over the ridge',
    shutter: 120,
    aperture: 2.8,
    iso: 800,
    focalLength: 20,
    lat: 28.2723,
    lon: -16.6425,
    notes: 'Thin high cloud',
  });
  assert.match(caption, /Orion over the ridge/);
  assert.match(caption, /120s · ƒ\/2.8 · ISO 800 · 20mm/);
  assert.match(caption, /28.27230° N, 16.64250° W/);
  assert.match(caption, /Thin high cloud/);
  assert.match(caption, /Captured with Nocturne Field/);
});

console.log(`All ${checks} arithmetic checks passed.`);
