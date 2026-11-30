import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Aperture, BookOpen, Camera, Cloud, LocateFixed, Map, MoonStar,
  NotebookPen, Orbit, RefreshCw, Sparkles, Wifi, WifiOff, X,
} from 'lucide-react';
import { actions, useStore } from './lib/store.js';
import SkyWorkbench from './components/SkyWorkbench.jsx';
import LightPollutionMap from './components/LightPollutionMap.jsx';
import CelestialTimers from './components/CelestialTimers.jsx';
import Logbook from './components/Logbook.jsx';
import OpticsReference from './components/OpticsReference.jsx';
import CameraCapture from './components/CameraCapture.jsx';

const TABS = [
  { id: 'sky', label: 'Sky / NPF', short: 'Sky', icon: Sparkles },
  { id: 'map', label: 'LP Map', short: 'Map', icon: Map },
  { id: 'timers', label: 'Timers', short: 'Timers', icon: Orbit },
  { id: 'logbook', label: 'Logbook', short: 'Log', icon: NotebookPen },
  { id: 'optics', label: 'Optics', short: 'Optics', icon: Aperture },
];

/** Desktop top bar. */
function DesktopTopBar({ weather, weatherSource, weatherLoading, onRefreshWeather, onLocate, locating }) {
  const location = useStore((s) => s.location);
  const now = useMemo(() => new Date(), []);
  const time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' }).format(now);
  const date = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' }).format(now);

  return (
    <header className="desktop-topbar">
      <div className="topbar-context">
        <Map size={14} />
        <span>{location.name}</span>
        <i />
        <span className="font-mono text-dim">
          {Math.abs(location.lat).toFixed(3)}°{location.lat >= 0 ? 'N' : 'S'} {Math.abs(location.lon).toFixed(3)}°{location.lon >= 0 ? 'E' : 'W'}
        </span>
      </div>
      <div className="topbar-right">
        <button className="topbar-chip" onClick={onRefreshWeather} title="Refresh Open-Meteo telemetry">
          <Cloud size={13} />
          <span>{Math.round(weather.temperature)}°</span>
          <i />
          <span>{Math.round(weather.cloud)}% cloud</span>
          <RefreshCw size={11} className={weatherLoading ? 'is-spinning' : ''} />
          {weatherSource !== 'live' && <em>{weatherSource}</em>}
        </button>
        <div className="topbar-clock">
          <strong>{time}</strong>
          <span>{date}</span>
        </div>
        <button className="btn btn-ghost btn-sm" onClick={onLocate} disabled={locating}>
          <LocateFixed size={14} className={locating ? 'is-spinning' : ''} />
          {locating ? 'Locating…' : 'Use my position'}
        </button>
      </div>
    </header>
  );
}

/** The narrow-screen tab bar. */
function MobileBottomNav({ activeTab, onSelect }) {
  return (
    <nav className="mobile-nav" aria-label="Primary">
      {TABS.map(({ id, short, icon: Icon }) => (
        <button
          key={id}
          className={activeTab === id ? 'active' : ''}
          onClick={() => onSelect(id)}
          aria-current={activeTab === id ? 'page' : undefined}
        >
          <Icon size={19} strokeWidth={1.6} />
          <span>{short}</span>
        </button>
      ))}
    </nav>
  );
}

/** A persistent strip of the numbers that matter most right now. */
function TelemetryRibbon() {
  const bortle = useStore((s) => s.bortleLevel);
  const npf = useStore((s) => s.npfShutter);
  const rule500 = useStore((s) => s.rule500Shutter);
  const iso = useStore((s) => s.suggestedISO);
  const moon = useStore((s) => s.lunarIllumination);
  const night = useStore((s) => s.nightWindow);

  const nightLabel = useMemo(() => {
    if (!night?.start || !night?.end) return '—';
    const total = Math.round((night.end - night.start) / 60000);
    return `${Math.floor(total / 60)}h ${String(total % 60).padStart(2, '0')}m`;
  }, [night]);

  return (
    <div className="telemetry-ribbon" aria-label="Current exposure summary">
      <div><span>NPF limit</span><strong>{npf.toFixed(1)}s</strong></div>
      <div><span>500 rule</span><strong>{rule500.toFixed(1)}s</strong></div>
      <div><span>Suggested ISO</span><strong>{iso}</strong></div>
      <div><span>Sky</span><strong>Bortle {bortle}</strong></div>
      <div><span>Moon</span><strong>{Math.round(moon * 100)}%</strong></div>
      <div><span>Dark window</span><strong>{nightLabel}</strong></div>
    </div>
  );
}

/** A help sheet explaining what each control does. */
function HelpModal({ onClose }) {
  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="modal-backdrop" onClick={onClose} role="presentation">
      <div className="modal" onClick={(event) => event.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="help-title">
        <div className="modal-head">
          <div>
            <span className="font-mono text-dim">FIELD MANUAL</span>
            <h2 id="help-title">How Nocturne Field works</h2>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close help"><X size={17} /></button>
        </div>
        <div className="modal-body">
          <section>
            <h3>The NPF rule</h3>
            <p>
              The NPF rule estimates the longest exposure before stars begin to elongate,
              using pixel pitch, aperture, focal length, and the declination of your target.
              It is compared side by side with the legacy 500 rule, which is more generous
              and will show visible trailing on most modern sensors.
            </p>
          </section>
          <section>
            <h3>Bortle class</h3>
            <p>
              The Bortle scale describes sky brightness from 1 (pristine) to 9 (inner city).
              Brighter skies shorten the usable exposure, so the calculator applies a
              correction and warns when the background may saturate before the NPF limit.
            </p>
          </section>
          <section>
            <h3>Red-light mode</h3>
            <p>
              The toggle in the top bar repaints the interface in a deep red palette that
              preserves your dark adaptation. It is remembered between sessions.
            </p>
          </section>
          <section>
            <h3>Offline by design</h3>
            <p>
              Weather readings are cached per location and fall back to a saved estimate.
              The logbook stores originals in IndexedDB, and the map offers a static
              snapshot mode that makes only the handful of tile requests it needs.
            </p>
          </section>
        </div>
        <div className="modal-foot">
          <button className="btn btn-primary" onClick={onClose}>Got it</button>
        </div>
      </div>
    </div>
  );
}

/**
 * Catch a failure in one tab so a single bad component cannot leave the
 * whole app blank.
 */
class TabBoundary extends Error {
  constructor(message) {
    super(message);
    this.name = 'TabBoundary';
  }
}

export default function App() {
  const activeTab = useStore((s) => s.activeTab);
  const redLight = useStore((s) => s.redLight);
  const weatherData = useStore((s) => s.weatherData);
  const weatherSource = useStore((s) => s.weatherSource);
  const weatherLoading = useStore((s) => s.weatherLoading);
  const cameraOpen = useStore((s) => s.modals.camera);
  const helpOpen = useStore((s) => s.modals.help);

  const [online, setOnline] = useState(() => navigator.onLine);
  const [locating, setLocating] = useState(false);
  const [toast, setToast] = useState(null);
  const [tabError, setTabError] = useState(null);

  const weather = weatherData || {
    temperature: 8, cloud: 0, cloudLow: 0, cloudMid: 0, cloudHigh: 0,
    dewPoint: 4, wind: 8, visibility: 24000, humidity: 70,
  };

  useEffect(() => {
    actions.initialize();
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = redLight ? 'red' : 'dark';
  }, [redLight]);

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  // Keep the moon and twilight in step with the clock.
  useEffect(() => {
    const timer = setInterval(() => actions.refreshAstronomy(), 60000);
    return () => clearInterval(timer);
  }, []);

  const notify = useCallback((message) => {
    setToast(message);
    setTimeout(() => setToast(null), 3600);
  }, []);

  const locate = useCallback(() => {
    if (!navigator.geolocation) {
      notify('Geolocation is not supported by this browser.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        actions.setLocation({
          name: 'Current field position',
          lat: coords.latitude,
          lon: coords.longitude,
        });
        actions.setLocationAccuracy(coords.accuracy);
        actions.refreshAstronomy();
        actions.fetchWeather();
        setLocating(false);
        notify('Field position updated.');
      },
      () => {
        setLocating(false);
        notify('Could not access your position. You can probe a site on the light map.');
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 300000 },
    );
  }, [notify]);

  // A wake lock keeps the screen alive while the camera is open in the field.
  useEffect(() => {
    let release = null;
    let cancelled = false;
    const request = async () => {
      if (!('wakeLock' in navigator)) return;
      try {
        const lock = await navigator.wakeLock.request('screen');
        if (cancelled) {
          await lock.release();
          return;
        }
        release = lock;
      } catch {
        // A denied wake lock is not worth reporting.
      }
    };
    if (cameraOpen) request();
    return () => {
      cancelled = true;
      release?.release?.();
    };
  }, [cameraOpen]);

  const selectTab = useCallback((id) => {
    setTabError(null);
    actions.setActiveTab(id);
  }, []);

  return (
    <div className="app-shell">
      <DesktopTopBar
        weather={weather}
        weatherSource={weatherSource}
        weatherLoading={weatherLoading}
        onRefreshWeather={() => actions.fetchWeather()}
        onLocate={locate}
        locating={locating}
      />

      <div className="app-body">
        <aside className="side-rail">
          <div className="brand">
            <MoonStar size={22} strokeWidth={1.4} />
            <span><strong>nocturne</strong><small>FIELD</small></span>
          </div>
          <nav className="side-nav" aria-label="Primary">
            {TABS.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                className={activeTab === id ? 'active' : ''}
                onClick={() => selectTab(id)}
                aria-current={activeTab === id ? 'page' : undefined}
              >
                <Icon size={17} strokeWidth={1.6} />
                <span>{label}</span>
              </button>
            ))}
          </nav>
          <div className="side-rail-spacer" />
          <button
            className={`red-toggle ${redLight ? 'is-on' : ''}`}
            role="switch"
            aria-checked={redLight}
            onClick={() => actions.toggleRedLight()}
          >
            <MoonStar size={16} />
            <span><strong>Red light</strong><small>{redLight ? 'On' : 'Off'}</small></span>
            <i />
          </button>
          <div className="offline-status">
            {online ? <Wifi size={12} /> : <WifiOff size={12} />}
            <span>{online ? 'Online' : 'Offline'}</span>
          </div>
        </aside>

        <main className="app-main">
          <TelemetryRibbon />

          {tabError && (
            <div className="panel tab-error" role="alert">
              <strong>This tab hit a problem.</strong>
              <span>{tabError}</span>
              <button className="btn btn-ghost btn-sm" onClick={() => setTabError(null)}>Dismiss</button>
            </div>
          )}

          <div className="tab-content" onError={() => setTabError('An unexpected error occurred in this view.')}>
            {activeTab === 'sky' && <SkyWorkbench onToast={notify} />}
            {activeTab === 'map' && <LightPollutionMap onToast={notify} />}
            {activeTab === 'timers' && <CelestialTimers onToast={notify} />}
            {activeTab === 'logbook' && <Logbook onToast={notify} />}
            {activeTab === 'optics' && <OpticsReference onToast={notify} />}
          </div>
        </main>
      </div>

      <MobileBottomNav activeTab={activeTab} onSelect={selectTab} />

      <CameraCapture
        open={cameraOpen}
        onClose={() => actions.closeModal('camera')}
        onToast={notify}
      />

      {helpOpen && <HelpModal onClose={() => actions.closeModal('help')} />}

      {toast && (
        <div className="toast" role="status">
          <span>{toast}</span>
          <button onClick={() => setToast(null)} aria-label="Dismiss"><X size={13} /></button>
        </div>
      )}

      <button
        className="help-fab"
        onClick={() => actions.openModal('help')}
        aria-label="Open the field manual"
        title="Field manual"
      >
        <BookOpen size={16} />
      </button>
    </div>
  );
}

export { TabBoundary, Camera };
