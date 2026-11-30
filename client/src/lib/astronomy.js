/**
 * Nocturne Field — astronomy and exposure maths.
 *
 * Everything in this module is pure and runs offline. No network calls, no
 * DOM access, no side effects. That keeps the calculator usable at a remote
 * site with no signal.
 */

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/** Standard third-stop shutter ladder, in seconds. */
export const SHUTTER_STOPS = [
  0.5, 0.6, 0.8, 1, 1.3, 1.6, 2, 2.5, 3.2, 4, 5, 6, 8, 10, 13, 15, 20, 25, 30,
];

export const BORTLE_LABELS = {
  1: 'Excellent dark sky',
  2: 'Truly dark sky',
  3: 'Rural sky',
  4: 'Rural / suburban',
  5: 'Suburban sky',
  6: 'Bright suburban',
  7: 'Suburban / urban',
  8: 'City sky',
  9: 'Inner-city sky',
};

/** Human descriptions for each Bortle class, used by the map and console. */
export const BORTLE_DESCRIPTIONS = {
  1: 'The zodiacal light casts shadows and the airglow is visible.',
  2: 'The Milky Way casts obvious shadows and airglow is visible above the horizon.',
  3: 'Some light pollution is evident and the Milky Way appears mottled.',
  4: 'Light pollution is noticeable and the Milky Way is only weakly mottled.',
  5: 'Light pollution is obvious and the Milky Way is washed out near the horizon.',
  6: 'The Milky Way is only visible near the zenith and is very weak or absent.',
  7: 'The Milky Way is not visible and strong dome of light illuminates the sky.',
  8: 'The sky glows whitish and the Milky Way is completely invisible.',
  9: 'The sky is entirely illuminated and no stars are visible except the brightest.',
};

/**
 * Generic sensor classes. These describe a format rather than a device, so
 * the calculator works with whatever camera is actually in the bag. Pixel
 * pitch is in micrometres.
 */
export const SENSOR_PRESETS = [
  { id: 'ff-24', name: 'Full frame · 24 MP', sensorType: 'full-frame', megapixels: 24, pixelPitch: 5.94, width: 36, height: 24, binning: 1, note: 'Classic 6 µm pitch' },
  { id: 'ff-45', name: 'Full frame · 45 MP', sensorType: 'full-frame', megapixels: 45, pixelPitch: 4.29, width: 36, height: 24, binning: 1, note: 'High resolution' },
  { id: 'ff-61', name: 'Full frame · 61 MP', sensorType: 'full-frame', megapixels: 61, pixelPitch: 3.76, width: 36, height: 24, binning: 1, note: 'Very high resolution' },
  { id: 'apsc-24', name: 'APS-C · 24 MP', sensorType: 'aps-c', megapixels: 24, pixelPitch: 3.91, width: 23.5, height: 15.6, binning: 1, note: 'Crop factor ≈ 1.53' },
  { id: 'apsc-26', name: 'APS-C · 26 MP', sensorType: 'aps-c', megapixels: 26, pixelPitch: 3.76, width: 23.5, height: 15.6, binning: 1, note: 'Crop factor ≈ 1.53' },
  { id: 'apsc-32', name: 'APS-C · 32 MP', sensorType: 'aps-c', megapixels: 32, pixelPitch: 3.46, width: 23.5, height: 15.6, binning: 1, note: 'Crop factor ≈ 1.53' },
  { id: 'mft-20', name: 'Micro Four Thirds · 20 MP', sensorType: 'micro-four-thirds', megapixels: 20, pixelPitch: 3.34, width: 17.3, height: 13, binning: 1, note: 'Crop factor ≈ 2.08' },
  { id: 'mft-25', name: 'Micro Four Thirds · 25 MP', sensorType: 'micro-four-thirds', megapixels: 25, pixelPitch: 3.03, width: 17.3, height: 13, binning: 1, note: 'Crop factor ≈ 2.08' },
  { id: 'one-inch-20', name: '1-inch · 20 MP', sensorType: 'one-inch', megapixels: 20, pixelPitch: 2.4, width: 13.2, height: 8.8, binning: 1, note: 'Compact camera class' },
  { id: 'phone-main-12', name: 'Phone main · 12 MP', sensorType: 'phone', megapixels: 12, pixelPitch: 1.55, width: 6.6, height: 3.0, binning: 1, note: 'Binned from a larger sensor' },
  { id: 'phone-main-50', name: 'Phone main · 50 MP', sensorType: 'phone', megapixels: 50, pixelPitch: 1.22, width: 8.4, height: 3.9, binning: 1, note: 'Quad-pixel binned' },
  { id: 'phone-main-200', name: 'Phone main · 200 MP', sensorType: 'phone', megapixels: 200, pixelPitch: 0.56, width: 12.5, height: 5.6, binning: 1, note: 'Very fine pitch, often binned' },
  { id: 'phone-tele-10', name: 'Phone telephoto · 10 MP', sensorType: 'phone', megapixels: 10, pixelPitch: 1.56, width: 5.6, height: 4.2, binning: 1, note: 'Periscope module' },
  { id: 'phone-tele-50', name: 'Phone telephoto · 50 MP', sensorType: 'phone', megapixels: 50, pixelPitch: 0.8, width: 6.4, height: 4.8, binning: 1, note: 'Periscope module' },
  { id: 'phone-ultrawide-12', name: 'Phone ultrawide · 12 MP', sensorType: 'phone', megapixels: 12, pixelPitch: 1.4, width: 6.6, height: 3.0, binning: 1, note: 'Very wide field' },
];

export function getSensorType(sensor) {
  return sensor?.sensorType || 'full-frame';
}

/** Crop factor relative to a 43.27 mm full-frame diagonal. */
export function cropFactor(sensor) {
  if (!sensor) return 1;
  const diagonal = Math.hypot(sensor.width || 36, sensor.height || 24);
  return clamp(43.27 / Math.max(diagonal, 0.1), 0.3, 4);
}

/**
 * Format a shutter speed.
 *
 * Half a second and above is written as seconds, because those are the
 * speeds the exposure scrubber offers. Below half a second it is written as
 * a shutter fraction, which is how a camera labels those speeds.
 */
export function formatShutter(value) {
  if (value < 0.5) return `${Math.round(1 / value)}″`;
  return `${Number(value.toFixed(1))}s`;
}

export function formatDuration(milliseconds) {
  const totalMinutes = Math.max(0, Math.round(milliseconds / 60000));
  return `${Math.floor(totalMinutes / 60)}h ${String(totalMinutes % 60).padStart(2, '0')}m`;
}

export function formatTime(date) {
  if (!date) return '—';
  return new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' }).format(date);
}

/**
 * The NPF rule. The published form is
 *
 *   t = (35 × pixel pitch) ÷ (aperture × focal length × cos δ)
 *
 * where pixel pitch is in micrometres, the result is in seconds, and δ is
 * the declination of the target.
 */
/**
 * The NPF rule.
 *
 * The published form is
 *
 *   t = (35 × N + 30 × pitch) ÷ focal length
 *
 * where N is the f-number, the pixel pitch is in micrometres, and the result
 * is in seconds. Note that a slower aperture permits a *longer* exposure:
 * stopping down reduces the incoming light faster than it reduces the
 * effective point-spread of the star, so the exposure can be extended. This
 * is the opposite of the behaviour of the 500 rule, which ignores aperture
 * entirely.
 *
 * A declination term is applied as well, because sidereal drift slows as
 * the target approaches the celestial pole.
 */
export function calculateNPFShutter(aperture, pixelPitch, focalLength, declination = 0) {
  const fStop = Math.max(0.7, Number(aperture) || 2);
  const pitch = Math.max(0.3, Number(pixelPitch) || 5.94);
  const focal = Math.max(1, Number(focalLength) || 20);
  const dec = (Number(declination) || 0) * Math.PI / 180;
  const cosine = Math.max(0.17, Math.cos(dec));
  const seconds = ((35 * fStop + 30 * pitch) / focal) / cosine;
  return clamp(seconds, 0.5, 600);
}

/** The legacy 500 rule: `t = 500 ÷ focal length`. */
export function calculate500Rule(focalLength, crop = 1) {
  const focal = Math.max(1, Number(focalLength) || 20);
  return clamp((500 / focal) / Math.max(1, Number(crop) || 1), 0.5, 600);
}

/** Plate scale in arcseconds per pixel. */
export function calculatePlateScale(pixelPitch, focalLength) {
  const pitch = Math.max(0.3, Number(pixelPitch) || 5.94);
  const focal = Math.max(1, Number(focalLength) || 20);
  return (206.265 * pitch) / focal;
}

/** Sidereal drift in arcseconds for a given exposure and declination. */
export function calculateStarTrailArcseconds(shutter, focalLength, pixelPitch, declination = 0) {
  const seconds = Math.max(0, Number(shutter) || 0);
  const dec = (Number(declination) || 0) * Math.PI / 180;
  const angular = seconds * 15.041 * Math.cos(dec);
  return {
    arcseconds: angular,
    pixels: angular / calculatePlateScale(pixelPitch, focalLength),
    pixelScale: calculatePlateScale(pixelPitch, focalLength),
  };
}

/**
 * Star trail risk zones. The thresholds describe how far past the NPF limit
 * the exposure has been pushed.
 */
export function trailRisk(shutter, npf) {
  const ratio = (Number(shutter) || 0) / Math.max(npf, 0.1);
  if (ratio <= 0.72) return { ratio, label: 'Pinpoint', detail: 'Stars remain crisp', tone: 'safe' };
  if (ratio <= 1.05) return { ratio, label: 'Sweet spot', detail: 'Maximum signal, minimal drift', tone: 'sweet' };
  if (ratio <= 1.5) return { ratio, label: 'Marginal', detail: 'Slight elongation visible', tone: 'marginal' };
  return { ratio, label: 'Trailing', detail: 'Visible star trails', tone: 'danger' };
}

/** Nearest standard shutter stop at or below a maximum. */
export function nearestShutter(maximum) {
  return [...SHUTTER_STOPS].reverse().find((stop) => stop <= maximum) ?? 0.5;
}

/**
 * Suggested ISO for a given sky.
 *
 * The reasoning runs the other way from intuition. A brighter sky forces a
 * *shorter* exposure, because the background reaches saturation first. To
 * collect the same total signal in that shorter time, the camera needs more
 * gain, so a brighter sky suggests a *higher* ISO. Faster glass works the
 * same way: it gathers more light per unit time, so it needs less gain.
 *
 * The result is a starting point. Every body behaves differently, and the
 * histogram is the final authority.
 */
export function calculateSuggestedISO(bortleLevel = 3, aperture = 2.8, shutter = 10, sensorType = 'full-frame') {
  const options = [100, 200, 400, 800, 1600, 3200, 6400, 12800, 25600, 51200];
  let target = 1600;

  // A brighter sky shortens the usable exposure, so more gain is needed to
  // make up the lost time.
  target += (Number(bortleLevel) - 3) * 260;

  // A slower aperture collects less light per unit time, so it needs more
  // gain. The effect is logarithmic because each stop doubles the signal.
  const fStop = Math.max(0.7, Number(aperture) || 2.8);
  target *= (fStop / 2.8) ** 1.35;

  // A longer exposure collects more light, so it needs less gain.
  const seconds = Math.max(0.5, Number(shutter) || 10);
  target *= (10 / seconds) ** 1.1;

  // Phone sensors tend to need more gain for the same result, and their
  // high-resolution modes are heavily binned.
  if (sensorType === 'phone') target *= 1.15;

  target = clamp(target, 100, 51200);
  return options.reduce((closest, option) =>
    Math.abs(option - target) < Math.abs(closest - target) ? option : closest,
  );
}

/**
 * Lunar illumination as a fraction between 0 and 1, plus the phase name.
 */
export function calculateLunarIllumination(date = new Date()) {
  const knownNewMoon = Date.UTC(2000, 0, 6, 18, 14) / 86400000;
  const age = ((date.getTime() / 86400000 - knownNewMoon) % 29.530588853 + 29.530588853) % 29.530588853;
  const phase = age / 29.530588853;
  const illumination = (1 - Math.cos(phase * Math.PI * 2)) / 2;
  const names = [
    'New moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous',
    'Full moon', 'Waning gibbous', 'Last quarter', 'Waning crescent',
  ];
  const index = Math.floor((phase * 8 + 0.5) % 8);
  return { age, phase, illumination, name: names[index], index };
}

/** Moon altitude above the horizon, in degrees. */
export function calculateLunarPosition(date = new Date(), latitude = 0, longitude = 0) {
  const rad = Math.PI / 180;
  const julian = date.getTime() / 86400000 + 2440587.5;
  const days = julian - 2451545;
  const meanLongitude = (218.316 + 13.176396 * days) % 360;
  const meanAnomaly = (134.963 + 13.064993 * days) % 360;
  const distance = (6.289 * Math.sin(meanAnomaly * rad)) % 360;
  const eclipticLongitude = meanLongitude + distance;
  const eclipticLatitude = 5.128 * Math.sin((93.272 + 13.229350 * days) * rad);
  const obliquity = 23.4397 * rad;
  const lambda = eclipticLongitude * rad;
  const beta = eclipticLatitude * rad;
  const rightAscension = Math.atan2(
    Math.sin(lambda) * Math.cos(obliquity) - Math.tan(beta) * Math.sin(obliquity),
    Math.cos(lambda),
  );
  const declination = Math.asin(
    Math.sin(beta) * Math.cos(obliquity) + Math.cos(beta) * Math.sin(obliquity) * Math.sin(lambda),
  );
  const gmst = (18.697374558 + 24.06570982441908 * days) % 24;
  const localSidereal = gmst * 15 + longitude;
  const hourAngle = (localSidereal * rad - rightAscension) % (2 * Math.PI);
  const altitude = Math.asin(
    Math.sin(latitude * rad) * Math.sin(declination)
    + Math.cos(latitude * rad) * Math.cos(declination) * Math.cos(hourAngle),
  );
  return {
    altitude: altitude / rad,
    declination: declination / rad,
    rightAscension: rightAscension / rad,
  };
}

/**
 * Sky brightness estimate in magnitudes per square arcsecond, derived from
 * the Bortle class, then reduced by moonlight and lifted by cloud.
 */
export function calculateSkyBrightness(bortleLevel = 3, lunarIllumination = 0, lunarAltitude = 0, cloudCover = 0) {
  const base = 22.0 - (clamp(Number(bortleLevel) || 3, 1, 9) - 1) * 0.62;
  const moonAbove = clamp((Number(lunarAltitude) || 0 + 12) / 24, 0, 1);
  const moonPenalty = (Number(lunarIllumination) || 0) ** 1.6 * moonAbove * 3.4;
  const cloudLift = (Number(cloudCover) || 0) / 100 * 1.8;
  return clamp(base - moonPenalty + cloudLift, 14, 23);
}

/** Dew point from air temperature and relative humidity (Magnus formula). */
export function calculateDewPoint(temperature, humidity) {
  const temp = Number(temperature) || 0;
  const rh = clamp(Number(humidity) || 50, 1, 100);
  const a = 17.27;
  const b = 237.7;
  const gamma = Math.log(rh / 100) + (a * temp) / (b + temp);
  return (b * gamma) / (a - gamma);
}

/**
 * Condensation risk. The temperature margin between air and dew point
 * decides how quickly a lens fogs over.
 */
export function assessDewRisk(temperature, dewPoint, windSpeed = 0) {
  const margin = (Number(temperature) || 0) - (Number(dewPoint) || 0);
  const wind = Math.max(0, Number(windSpeed) || 0);
  let level = 'low';
  let label = 'Low dew risk';
  let detail = 'The lens should stay clear.';
  if (margin <= 1) {
    level = 'high';
    label = 'High condensation risk';
    detail = 'The lens will fog. Keep it capped or bring it into the bag.';
  } else if (margin <= 3) {
    level = 'moderate';
    label = 'Moderate condensation risk';
    detail = 'Expect a lens heater or periodic wiping.';
  } else if (margin <= 5) {
    level = 'watch';
    label = 'Watch for lens dew';
    detail = 'A lens heater is worth carrying.';
  }
  return { margin, level, label, detail, wind };
}

/**
 * Horizontal field of view in degrees for a sensor width and focal length.
 */
export function calculateFOV(sensorWidth, focalLength) {
  const width = Math.max(0.1, Number(sensorWidth) || 36);
  const focal = Math.max(1, Number(focalLength) || 20);
  return (2 * Math.atan(width / (2 * focal)) * 180) / Math.PI;
}

/**
 * Low precision NOAA solar position. Accurate to a fraction of a degree,
 * which is ample for planning twilight.
 */
export function sunAltitude(date, latitude, longitude) {
  const rad = Math.PI / 180;
  const julian = date.getTime() / 86400000 + 2440587.5;
  const century = (julian - 2451545) / 36525;
  const meanLong = (280.46646 + century * (36000.76983 + century * 0.0003032)) % 360;
  const meanAnomaly = 357.52911 + century * (35999.05029 - 0.0001537 * century);
  const eccentricity = 0.016708634 - century * (0.000042037 + 0.0000001267 * century);
  const equationCenter = Math.sin(meanAnomaly * rad) * (1.914602 - century * (0.004817 + 0.000014 * century))
    + Math.sin(2 * meanAnomaly * rad) * (0.019993 - 0.000101 * century)
    + Math.sin(3 * meanAnomaly * rad) * 0.000289;
  const trueLong = meanLong + equationCenter;
  const omega = 125.04 - 1934.136 * century;
  const apparentLong = trueLong - 0.00569 - 0.00478 * Math.sin(omega * rad);
  const obliquity = 23.439291 - 0.0130042 * century + 0.00256 * Math.cos(omega * rad);
  const declination = Math.asin(Math.sin(obliquity * rad) * Math.sin(apparentLong * rad)) / rad;
  const y = Math.tan((obliquity / 2) * rad) ** 2;
  const equationTime = 4 / rad * (
    y * Math.sin(2 * meanLong * rad)
    - 2 * eccentricity * Math.sin(meanAnomaly * rad)
    + 4 * eccentricity * y * Math.sin(meanAnomaly * rad) * Math.cos(2 * meanLong * rad)
    - 0.5 * y * y * Math.sin(4 * meanLong * rad)
    - 1.25 * eccentricity * eccentricity * Math.sin(2 * meanAnomaly * rad)
  );
  const utcMinutes = date.getUTCHours() * 60 + date.getUTCMinutes() + date.getUTCSeconds() / 60;
  const trueSolarTime = (utcMinutes + equationTime + 4 * longitude + 1440) % 1440;
  const hourAngle = trueSolarTime / 4 - 180;
  const cosZenith = Math.sin(latitude * rad) * Math.sin(declination * rad)
    + Math.cos(latitude * rad) * Math.cos(declination * rad) * Math.cos(hourAngle * rad);
  return 90 - Math.acos(clamp(cosZenith, -1, 1)) / rad;
}

function findCrossing(start, end, latitude, longitude, target, rising) {
  let before = start;
  let beforeAltitude = sunAltitude(before, latitude, longitude);
  const step = 10 * 60000;
  for (let time = start.getTime() + step; time <= end.getTime(); time += step) {
    const current = new Date(time);
    const altitude = sunAltitude(current, latitude, longitude);
    const crossed = rising
      ? beforeAltitude < target && altitude >= target
      : beforeAltitude >= target && altitude < target;
    if (crossed) {
      let low = before.getTime();
      let high = time;
      for (let iteration = 0; iteration < 12; iteration += 1) {
        const middle = (low + high) / 2;
        const middleAltitude = sunAltitude(new Date(middle), latitude, longitude);
        if ((rising && middleAltitude < target) || (!rising && middleAltitude >= target)) low = middle;
        else high = middle;
      }
      return new Date((low + high) / 2);
    }
    before = current;
    beforeAltitude = altitude;
  }
  return null;
}

/**
 * The astronomical night window for a location, along with the sunset time.
 */
export function getTwilightTimes(now, latitude, longitude) {
  const searchStart = new Date(now.getTime() - 30 * 3600000);
  const searchEnd = new Date(now.getTime() + 36 * 3600000);
  const altitude = sunAltitude(now, latitude, longitude);
  const isDark = altitude < -18;
  const start = isDark
    ? findCrossing(searchStart, now, latitude, longitude, -18, false)
    : findCrossing(now, searchEnd, latitude, longitude, -18, false);
  const end = isDark
    ? findCrossing(now, searchEnd, latitude, longitude, -18, true)
    : start
      ? findCrossing(start, new Date(start.getTime() + 20 * 3600000), latitude, longitude, -18, true)
      : null;
  const sunset = findCrossing(searchStart, searchEnd, latitude, longitude, -0.833, false);
  return { start, end, sunset, altitude, isDark };
}

/** Great-circle distance between two coordinates, in kilometres. */
export function haversineKm(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/**
 * Estimate a Bortle class at a distance from an origin site. This is a
 * distance-decay heuristic, not a measurement.
 */
export function estimateBortleFromDistance(distanceKm, originBortle = 5) {
  if (distanceKm < 5) return clamp(Math.round(originBortle), 1, 9);
  if (distanceKm < 15) return clamp(Math.round(originBortle - 0.7), 1, 9);
  if (distanceKm < 35) return clamp(Math.round(originBortle - 1.5), 1, 9);
  if (distanceKm < 70) return clamp(Math.round(originBortle - 2.3), 1, 9);
  return clamp(Math.round(originBortle - 3), 1, 9);
}

/** Convert square magnitudes per arcsecond to a Bortle class. */
export function sqmToBortle(sqm) {
  const value = Number(sqm) || 21.5;
  if (value >= 21.9) return 1;
  if (value >= 21.7) return 2;
  if (value >= 21.4) return 3;
  if (value >= 21.0) return 4;
  if (value >= 20.4) return 5;
  if (value >= 19.5) return 6;
  if (value >= 18.8) return 7;
  if (value >= 18.0) return 8;
  return 9;
}

/** Convert a Bortle class to a representative square magnitude. */
export function bortleToSQM(bortle) {
  const table = { 1: 22.0, 2: 21.8, 3: 21.6, 4: 21.2, 5: 20.6, 6: 19.8, 7: 19.0, 8: 18.2, 9: 17.5 };
  return table[clamp(Math.round(Number(bortle) || 5), 1, 9)] ?? 20.6;
}

/** Compatibility alias used by older call sites. */
export const nightWindow = getTwilightTimes;

/** Compatibility alias used by older call sites. */
export const moonPhase = calculateLunarIllumination;

/**
 * The full exposure calculation. This is the single source of truth for
 * what the console shows.
 */
export function calculateExposure({
  focalLength,
  aperture,
  pixelPitch,
  bortle = 3,
  moonIllumination = 0,
  lunarAltitude = 0,
  declination = 0,
  cloudCover = 0,
  crop = 1,
}) {
  const focal = Math.max(1, Number(focalLength) || 20);
  const fStop = Math.max(0.7, Number(aperture) || 2.8);
  const pitch = Math.max(0.3, Number(pixelPitch) || 5.94);

  const baseNpf = calculateNPFShutter(fStop, pitch, focal, declination);
  const fiveHundred = calculate500Rule(focal, crop);

  // Brighter skies and a bright moon both shorten the usable exposure.
  const skyFactor = clamp(1 - (clamp(Number(bortle), 1, 9) - 1) * 0.018, 0.7, 1);
  const moonPenalty = (Number(moonIllumination) || 0) ** 1.5
    * clamp(((Number(lunarAltitude) || 0) + 10) / 20, 0, 1) * 0.12;
  const npf = clamp(baseNpf * skyFactor * (1 - moonPenalty), 0.5, 600);

  const iso = calculateSuggestedISO(bortle, fStop, npf, 'full-frame');
  const skyBrightness = calculateSkyBrightness(bortle, moonIllumination, lunarAltitude, cloudCover);

  return {
    baseNpf,
    npf,
    fiveHundred,
    recommendedShutter: nearestShutter(npf),
    iso,
    skyFactor,
    skyBrightness,
    plateScale: calculatePlateScale(pitch, focal),
    backgroundWarning: clamp(Number(bortle), 1, 9) >= 7
      || (Number(moonIllumination) > 0.75 && clamp(Number(bortle), 1, 9) >= 5),
  };
}
