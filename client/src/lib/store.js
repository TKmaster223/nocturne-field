/**
 * Nocturne Field — application store.
 *
 * A small hand-rolled store built on `useSyncExternalStore`. State updates
 * are plain object spreads, selectors are plain functions, and every derived
 * value is computed in one place so the console, the map, and the logbook
 * can never disagree about the same number.
 */

import { useCallback, useMemo, useSyncExternalStore } from 'react';
import {
  BORTLE_LABELS,
  SENSOR_PRESETS,
  assessDewRisk,
  calculate500Rule,
  calculateExposure,
  calculateLunarIllumination,
  calculateLunarPosition,
  calculateNPFShutter,
  calculateStarTrailArcseconds,
  calculateSuggestedISO,
  cropFactor,
  getTwilightTimes,
  nearestShutter,
} from './astronomy.js';
import { listFieldEntries, saveFieldEntry, deleteFieldEntry, readSetting } from './storage.js';
import { fetchAstronomyWeather, getCachedWeather, estimateWeather, processWeatherForAstronomy } from './weather.js';

const STORAGE_KEY = 'nocturne-field.state.v1';

const DEFAULT_LOCATION = {
  name: 'Teide National Park',
  lat: 28.2723,
  lon: -16.6425,
};

const DEFAULT_STATE = {
  activeTab: 'sky',
  redLight: false,
  location: DEFAULT_LOCATION,
  locationAccuracy: null,
  sensor: SENSOR_PRESETS[0],
  focalLength: 20,
  aperture: 1.8,
  declination: 0,
  bortleLevel: 3,
  selectedShutter: 8,
  iso: 1600,
  customSensor: null,
  lunarIllumination: 0,
  lunarAltitude: 0,
  cloudCover: 0,
  cloudCoverLow: 0,
  cloudCoverMid: 0,
  cloudCoverHigh: 0,
  temperature: 8,
  dewPoint: 4,
  windSpeed: 8,
  npfShutter: 0,
  rule500Shutter: 0,
  suggestedISO: 1600,
  starTrailData: { arcseconds: 0, pixels: 0, pixelScale: 0 },
  skyBrightness: 21,
  dewRisk: { margin: 4, level: 'low', label: 'Low dew risk', detail: '' },
  weatherData: null,
  weatherSource: 'estimate',
  weatherLoading: false,
  weatherError: null,
  lastWeatherUpdate: null,
  nightWindow: null,
  logEntries: [],
  logFilter: 'all',
  logSort: 'date-desc',
  selectedLogEntry: null,
  mapCenter: { lat: DEFAULT_LOCATION.lat, lon: DEFAULT_LOCATION.lon },
  mapZoom: 8,
  mapProbe: null,
  mapLayer: 'dark',
  showBortleRings: true,
  showLogPins: true,
  staticMapMode: false,
  selectedOptic: 'full-frame',
  modals: { camera: false, help: false, settings: false },
  initialized: false,
};

function loadPersisted() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * The derived exposure values are part of the initial state rather than
 * being filled in later by `recompute`. A zero placeholder would be read by
 * the very first render, and a division by zero there would put a NaN into
 * the SVG geometry of the trail risk gauge.
 */
function deriveInitialExposure(state) {
  const sensor = state.sensor;
  const pitch = state.customSensor?.pixelPitch ?? sensor?.pixelPitch ?? 5.94;
  const crop = state.customSensor ? 1 : cropFactor(sensor);
  const npf = calculateNPFShutter(state.aperture, pitch, state.focalLength, state.declination);
  const rule500 = calculate500Rule(state.focalLength, crop);
  const trail = calculateStarTrailArcseconds(state.selectedShutter, state.focalLength, pitch, state.declination);
  const exposure = calculateExposure({
    focalLength: state.focalLength,
    aperture: state.aperture,
    pixelPitch: pitch,
    bortle: state.bortleLevel,
    moonIllumination: state.lunarIllumination,
    lunarAltitude: state.lunarAltitude,
    declination: state.declination,
    cloudCover: state.cloudCover,
    crop,
  });
  return {
    npfShutter: npf,
    rule500Shutter: rule500,
    suggestedISO: calculateSuggestedISO(state.bortleLevel, state.aperture, state.selectedShutter, sensor?.sensorType),
    starTrailData: trail,
    skyBrightness: exposure.skyBrightness,
    dewRisk: assessDewRisk(state.temperature, state.dewPoint, state.windSpeed),
    cropFactor: crop,
  };
}

let state = { ...DEFAULT_STATE, ...loadPersisted() };
state = { ...state, ...deriveInitialExposure(state) };
const listeners = new Set();

function persist() {
  try {
    const snapshot = {
      redLight: state.redLight,
      location: state.location,
      sensor: state.sensor,
      focalLength: state.focalLength,
      aperture: state.aperture,
      declination: state.declination,
      bortleLevel: state.bortleLevel,
      selectedShutter: state.selectedShutter,
      iso: state.iso,
      mapLayer: state.mapLayer,
      selectedOptic: state.selectedOptic,
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // A failed preference write should never interrupt the session.
  }
}

function setState(patch) {
  const next = typeof patch === 'function' ? patch(state) : patch;
  state = { ...state, ...next };
  persist();
  listeners.forEach((listener) => listener());
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getState() {
  return state;
}

/** Recompute every derived exposure value from the current inputs. */
function recompute() {
  const sensor = state.sensor;
  const pitch = state.customSensor?.pixelPitch ?? sensor?.pixelPitch ?? 5.94;
  const crop = state.customSensor ? 1 : cropFactor(sensor);
  const npf = calculateNPFShutter(state.aperture, pitch, state.focalLength, state.declination);
  const rule500 = calculate500Rule(state.focalLength, crop);
  const trail = calculateStarTrailArcseconds(state.selectedShutter, state.focalLength, pitch, state.declination);
  const iso = calculateSuggestedISO(state.bortleLevel, state.aperture, state.selectedShutter, sensor?.sensorType);
  const exposure = calculateExposure({
    focalLength: state.focalLength,
    aperture: state.aperture,
    pixelPitch: pitch,
    bortle: state.bortleLevel,
    moonIllumination: state.lunarIllumination,
    lunarAltitude: state.lunarAltitude,
    declination: state.declination,
    cloudCover: state.cloudCover,
    crop,
  });
  setState({
    npfShutter: npf,
    rule500Shutter: rule500,
    suggestedISO: iso,
    starTrailData: trail,
    skyBrightness: exposure.skyBrightness,
    dewRisk: assessDewRisk(state.temperature, state.dewPoint, state.windSpeed),
    cropFactor: crop,
  });
}

const actions = {
  setActiveTab: (activeTab) => setState({ activeTab }),
  toggleRedLight: () => setState({ redLight: !state.redLight }),
  setRedLight: (redLight) => setState({ redLight }),

  setLocation: (location) => setState({ location, mapCenter: { lat: location.lat, lon: location.lon } }),
  setLocationAccuracy: (locationAccuracy) => setState({ locationAccuracy }),

  setSensor: (sensor) => { setState({ sensor, customSensor: null }); recompute(); },
  setCustomSensor: (customSensor) => { setState({ customSensor, sensor: null }); recompute(); },
  setFocalLength: (focalLength) => { setState({ focalLength }); recompute(); },
  setAperture: (aperture) => { setState({ aperture }); recompute(); },
  setDeclination: (declination) => { setState({ declination }); recompute(); },
  setBortleLevel: (bortleLevel) => { setState({ bortleLevel }); recompute(); },
  setSelectedShutter: (selectedShutter) => { setState({ selectedShutter }); recompute(); },
  setIso: (iso) => setState({ iso }),
  recalculate: recompute,

  setCloudData: (cloudCover, cloudCoverLow, cloudCoverMid, cloudCoverHigh) => {
    setState({ cloudCover, cloudCoverLow, cloudCoverMid, cloudCoverHigh });
  },
  setWeatherConditions: (temperature, dewPoint, windSpeed) => {
    setState({ temperature, dewPoint, windSpeed });
  },
  setLunarData: (lunarIllumination, lunarAltitude) => {
    setState({ lunarIllumination, lunarAltitude });
  },

  setMapCenter: (mapCenter) => setState({ mapCenter }),
  setMapZoom: (mapZoom) => setState({ mapZoom }),
  setMapProbe: (mapProbe) => setState({ mapProbe }),
  setMapLayer: (mapLayer) => setState({ mapLayer }),
  toggleBortleRings: () => setState({ showBortleRings: !state.showBortleRings }),
  toggleLogPins: () => setState({ showLogPins: !state.showLogPins }),
  setStaticMapMode: (staticMapMode) => setState({ staticMapMode }),

  /** Send a map probe into the console as the new working site. */
  syncProbeToCalculator: () => {
    const probe = state.mapProbe;
    if (!probe) return;
    setState({
      location: { name: probe.name || 'Map probe', lat: probe.lat, lon: probe.lon },
      mapCenter: { lat: probe.lat, lon: probe.lon },
      bortleLevel: Math.round(probe.bortle ?? state.bortleLevel),
    });
    recompute();
  },

  setSelectedOptic: (selectedOptic) => setState({ selectedOptic }),
  /** Load an optics profile straight into the calculator. */
  loadOpticToCalculator: (profile) => {
    if (!profile) return;
    setState({
      selectedOptic: profile.id,
      sensor: profile.sensor,
      focalLength: profile.focalLength,
      aperture: profile.aperture,
      customSensor: null,
    });
    recompute();
  },

  openModal: (name) => setState((current) => ({ modals: { ...current.modals, [name]: true } })),
  closeModal: (name) => setState((current) => ({ modals: { ...current.modals, [name]: false } })),
  closeAllModals: () => setState({ modals: { camera: false, help: false, settings: false } }),

  setLogFilter: (logFilter) => setState({ logFilter }),
  setLogSort: (logSort) => setState({ logSort }),
  setSelectedLogEntry: (selectedLogEntry) => setState({ selectedLogEntry }),

  async loadLogEntries() {
    const entries = await listFieldEntries();
    setState({ logEntries: entries });
    return entries;
  },

  async addLogEntry(entry) {
    const saved = await saveFieldEntry(entry);
    setState((current) => ({ logEntries: [saved, ...current.logEntries] }));
    return saved;
  },

  async removeLogEntry(id) {
    await deleteFieldEntry(id);
    setState((current) => ({ logEntries: current.logEntries.filter((entry) => entry.id !== id) }));
  },

  /**
   * Refresh the atmospheric readout. Falls back to the cached reading, then
   * to an offline estimate, so the console is never blank.
   */
  async fetchWeather() {
    const { location } = state;
    setState({ weatherLoading: true, weatherError: null });
    try {
      const payload = await fetchAstronomyWeather(location.lat, location.lon);
      const processed = processWeatherForAstronomy(payload, location.lat, location.lon);
      const data = processed.data;
      setState({
        weatherData: data,
        weatherSource: 'live',
        lastWeatherUpdate: processed.savedAt,
        weatherLoading: false,
      });
      actions.setCloudData(data.cloud, data.cloudLow, data.cloudMid, data.cloudHigh);
      actions.setWeatherConditions(data.temperature, data.dewPoint, data.wind);
    } catch {
      const cached = getCachedWeather(location.lat, location.lon);
      const fallback = cached || estimateWeather(location.lat, location.lon);
      setState({
        weatherData: fallback.data,
        weatherSource: cached ? 'cached' : 'estimate',
        lastWeatherUpdate: fallback.savedAt,
        weatherLoading: false,
        weatherError: 'Live weather unavailable — showing the best saved field estimate.',
      });
      actions.setCloudData(fallback.data.cloud, fallback.data.cloudLow, fallback.data.cloudMid, fallback.data.cloudHigh);
      actions.setWeatherConditions(fallback.data.temperature, fallback.data.dewPoint, fallback.data.wind);
    }
  },

  /** Recompute the moon and twilight for the current site and time. */
  refreshAstronomy(now = new Date()) {
    const { location } = state;
    const moon = calculateLunarIllumination(now);
    const position = calculateLunarPosition(now, location.lat, location.lon);
    setState({
      lunarIllumination: moon.illumination,
      lunarAltitude: position.altitude,
      nightWindow: getTwilightTimes(now, location.lat, location.lon),
    });
    recompute();
  },

  /** One-time startup: load persisted entries and prime the derived values. */
  async initialize() {
    if (state.initialized) return;
    try {
      const entries = await listFieldEntries();
      setState({ logEntries: entries });
    } catch {
      // A failed archive read should not stop the console from working.
    }
    const saved = await readSetting('lastLocation', null).catch(() => null);
    if (saved?.lat != null) setState({ location: saved });
    actions.refreshAstronomy();
    setState({ initialized: true });
  },
};

const boundActions = Object.fromEntries(
  Object.entries(actions).map(([key, value]) => [key, (...args) => value(...args)]),
);

export const store = { getState, setState, subscribe, actions: boundActions };

/**
 * Subscribe to a slice of the store.
 *
 * The whole state object is the stable snapshot handed to
 * `useSyncExternalStore`, and the selector is applied during render. That
 * avoids both a stale selector and a ref write during render, and it keeps
 * the subscription itself from tearing down on every render.
 */
export function useStore(selector) {
  const subscribeToStore = useCallback((listener) => subscribe(listener), []);
  const state = useSyncExternalStore(subscribeToStore, getState, getState);
  return useMemo(() => selector(state), [selector, state]);
}

export { actions, DEFAULT_STATE, BORTLE_LABELS, SENSOR_PRESETS, nearestShutter };
