import { useEffect, useMemo, useRef } from 'react';
import {
  Aperture, ArrowDownToLine, Cloud, Droplets, Eye, Gauge, Info, MapPin,
  Moon, Mountain, RefreshCw, Sparkles, Sunset, Telescope, Timer, Wind,
} from 'lucide-react';
import { actions, useStore } from '../lib/store.js';
import {
  BORTLE_LABELS, SENSOR_PRESETS, calculateFOV, formatDuration, formatShutter,
  formatTime, trailRisk,
} from '../lib/astronomy.js';

/**
 * The semicircular star-trail risk gauge.
 *
 * The dial spans 0× to 2× the NPF limit. Four colour zones mark how far past
 * the limit the exposure has been pushed, and two markers sit on the exact
 * NPF and 500-rule positions so they can be compared directly.
 */
export function TrailRiskGauge({ shutter, npf, fiveHundred, drift }) {
  const risk = trailRisk(shutter, npf);
  const center = { x: 120, y: 116 };
  const radius = 88;

  const point = (angle, r = radius) => {
    const radians = (angle * Math.PI) / 180;
    return { x: center.x + r * Math.cos(radians), y: center.y + r * Math.sin(radians) };
  };

  const arc = (start, end, r = radius) => {
    const a = point(start, r);
    const b = point(end, r);
    return `M ${a.x} ${a.y} A ${r} ${r} 0 0 1 ${b.x} ${b.y}`;
  };

  // The needle sweeps 0× to 2× across the top half of the dial.
  const needleAngle = 180 + Math.min(2, risk.ratio) / 2 * 180;
  const needle = point(needleAngle, 68);

  // Zone boundaries mirror the thresholds in `trailRisk`.
  const zones = [
    { label: 'Safe', from: 0, to: 0.72, color: '#789b78' },
    { label: 'Sweet Spot', from: 0.72, to: 1.05, color: 'var(--accent)' },
    { label: 'Marginal', from: 1.05, to: 1.5, color: '#d7a766' },
    { label: 'Danger', from: 1.5, to: 2, color: '#c66e60' },
  ];

  const npfMarker = point(180 + (1 / 2) * 180, 103);
  // The legacy marker compares two exposures against each other, so it is
  // the one place on the dial where a division can produce a non-finite
  // value. A zero or missing NPF limit falls back to the dial's centre.
  const legacyRatio = Number(npf) > 0 ? (Number(fiveHundred) || 0) / Number(npf) : 0;
  const legacyMarker = point(180 + (Math.min(2, Math.max(0, legacyRatio)) / 2) * 180, 103);

  return (
    <div className="gauge">
      <svg viewBox="0 0 240 143" role="img" aria-label={`${risk.label}: the selected exposure is ${risk.ratio.toFixed(2)} times the NPF limit`}>
        <path d={arc(180, 360)} fill="none" stroke="var(--line-soft)" strokeWidth="9" strokeLinecap="round" />
        <path d={arc(180, 246)} fill="none" stroke="#789b78" strokeWidth="7" strokeLinecap="round" />
        <path d={arc(250, 292)} fill="none" stroke="var(--accent)" strokeWidth="7" />
        <path d={arc(296, 328)} fill="none" stroke="#d7a766" strokeWidth="7" />
        <path d={arc(332, 360)} fill="none" stroke="#c66e60" strokeWidth="7" strokeLinecap="round" />

        {[180, 225, 270, 315, 360].map((tick) => {
          const inner = point(tick, 98);
          const outer = point(tick, 101);
          return <line key={tick} x1={inner.x} y1={inner.y} x2={outer.x} y2={outer.y} stroke="var(--text-dim)" strokeWidth="0.8" />;
        })}

        {zones.map((zone) => {
          const mid = 180 + ((zone.from + zone.to) / 2 / 2) * 180;
          const anchor = point(mid, 76);
          return (
            <text key={zone.label} x={anchor.x} y={anchor.y} textAnchor="middle" fill="var(--text-dim)" fontSize="5.4" letterSpacing="0.4">
              {zone.label.toUpperCase()}
            </text>
          );
        })}

        <circle cx={npfMarker.x} cy={npfMarker.y} r="3.2" fill="var(--accent)" stroke="var(--panel-solid)" strokeWidth="2" />
        <circle cx={legacyMarker.x} cy={legacyMarker.y} r="2.7" fill="var(--text-dim)" stroke="var(--panel-solid)" strokeWidth="1.5" />
        <line x1={center.x} y1={center.y} x2={needle.x} y2={needle.y} stroke="var(--text)" strokeWidth="1.4" strokeLinecap="round" />
        <circle cx={center.x} cy={center.y} r="5" fill="var(--panel-solid)" stroke="var(--text)" strokeWidth="1.4" />
        <text x="120" y="85" textAnchor="middle" fill="var(--text)" fontSize="24" fontWeight="500">{risk.ratio.toFixed(2)}×</text>
        <text x="120" y="101" textAnchor="middle" fill="var(--text-dim)" fontSize="7" letterSpacing="1.5">NPF LIMIT</text>
        <text x="24" y="136" textAnchor="middle" fill="var(--text-dim)" fontSize="7">0×</text>
        <text x="216" y="136" textAnchor="middle" fill="var(--text-dim)" fontSize="7">2×+</text>
      </svg>

      <div className={`gauge-caption risk-${risk.tone}`}>
        <i />
        <strong>{risk.label}</strong>
        <span>{risk.detail}</span>
      </div>

      <div className="gauge-readout">
        <div><span>Angular drift</span><strong>{drift.arcseconds.toFixed(1)}″</strong></div>
        <div><span>Sensor travel</span><strong>{drift.pixels.toFixed(2)} px</strong></div>
      </div>
    </div>
  );
}

/**
 * The live sky simulator.
 *
 * A canvas rendering of the star field under the current conditions. Cloud
 * layers drift, moonlight washes out the sky, and stars elongate in
 * proportion to the selected exposure.
 */
export function SkySimulator({ shutter, npf, bortle, moonIllumination, moonAltitude, cloud, cloudLow, cloudMid, cloudHigh, declination }) {
  const canvasRef = useRef(null);
  const frameRef = useRef(null);
  const timeRef = useRef(0);
  const starsRef = useRef(null);

  const stateRef = useRef({ shutter, npf, bortle, moonIllumination, moonAltitude, cloud, cloudLow, cloudMid, cloudHigh, declination });

  // The animation loop reads its inputs from a ref so that a new exposure
  // setting is picked up without tearing down the canvas and restarting the
  // animation.
  useEffect(() => {
    stateRef.current = { shutter, npf, bortle, moonIllumination, moonAltitude, cloud, cloudLow, cloudMid, cloudHigh, declination };
  }, [shutter, npf, bortle, moonIllumination, moonAltitude, cloud, cloudLow, cloudMid, cloudHigh, declination]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const context = canvas.getContext('2d');
    if (!context) return undefined;

    // A seeded star field keeps the sky stable between frames.
    let seed = 20240413;
    const random = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const stars = Array.from({ length: 240 }, (_, index) => ({
      x: random(),
      y: random() * 0.82,
      radius: index < 16 ? 1.0 + random() * 1.1 : 0.25 + random() * 0.7,
      alpha: 0.25 + random() * 0.7,
      color: random() > 0.82 ? '#ffd9b0' : random() > 0.6 ? '#cfe4ff' : '#ffffff',
    }));
    starsRef.current = stars;

    const clouds = Array.from({ length: 8 }, () => ({
      x: random(),
      y: 0.12 + random() * 0.6,
      width: 0.16 + random() * 0.26,
      height: 0.08 + random() * 0.18,
      speed: 0.00012 + random() * 0.0004,
      layer: random(),
    }));

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const width = parent.clientWidth;
      const height = Math.round(width * 0.5625);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    observer?.observe(canvas.parentElement);
    window.addEventListener('resize', resize);

    const draw = () => {
      const current = stateRef.current;
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (!width || !height) {
        frameRef.current = requestAnimationFrame(draw);
        return;
      }

      timeRef.current += 0.016;

      // A brighter sky washes the gradient out toward a pale blue.
      const skyLevel = Math.min(1, Math.max(0, (current.bortle - 1) / 8));
      const grade = context.createLinearGradient(0, 0, 0, height);
      grade.addColorStop(0, `rgba(8, 14, 32, ${0.92 - skyLevel * 0.35})`);
      grade.addColorStop(1, `rgba(16, 20, 44, ${0.88 - skyLevel * 0.3})`);
      context.fillStyle = grade;
      context.fillRect(0, 0, width, height);

      // Moonlight. The wash is stronger when the moon is high.
      if (current.moonIllumination > 0.02 && current.moonAltitude > -8) {
        const moonX = width * 0.82;
        const moonY = height * 0.2;
        const reach = height * (0.55 + current.moonIllumination * 0.5);
        const glow = context.createRadialGradient(moonX, moonY, 0, moonX, moonY, reach);
        const strength = current.moonIllumination * Math.min(1, (current.moonAltitude + 8) / 20);
        glow.addColorStop(0, `rgba(226, 232, 245, ${0.42 * strength})`);
        glow.addColorStop(0.45, `rgba(180, 198, 226, ${0.14 * strength})`);
        glow.addColorStop(1, 'rgba(160, 180, 220, 0)');
        context.fillStyle = glow;
        context.fillRect(0, 0, width, height);

        context.beginPath();
        context.arc(moonX, moonY, height * 0.055, 0, Math.PI * 2);
        context.fillStyle = `rgba(238, 242, 252, ${0.55 + current.moonIllumination * 0.4})`;
        context.fill();
      }

      // Stars, elongating in proportion to the exposure.
      const trailRatio = Math.min(2.2, (current.shutter || 0) / Math.max(current.npf || 0.5, 0.1));
      const elongation = Math.max(0, trailRatio - 0.72) * height * 0.022;
      const wash = Math.min(0.85, skyLevel * 0.8 + current.moonIllumination * 0.45);

      for (const star of stars) {
        const x = star.x * width;
        const y = star.y * height;
        const alpha = star.alpha * (1 - wash);
        if (alpha <= 0.02) continue;
        context.beginPath();
        context.fillStyle = star.color;
        context.globalAlpha = alpha;
        if (elongation > 0.4) {
          context.ellipse(x, y, star.radius, star.radius + elongation, -0.35, 0, Math.PI * 2);
        } else {
          context.arc(x, y, star.radius, 0, Math.PI * 2);
        }
        context.fill();
      }
      context.globalAlpha = 1;

      // Cloud layers, each at its own height and speed.
      const layers = [
        { value: current.cloudHigh, speed: 0.4, tint: 'rgba(190, 206, 224, 0.16)' },
        { value: current.cloudMid, speed: 0.7, tint: 'rgba(172, 190, 210, 0.2)' },
        { value: current.cloudLow, speed: 1.1, tint: 'rgba(150, 170, 194, 0.24)' },
      ];
      for (const layer of layers) {
        const amount = Math.min(1, Math.max(0, (layer.value || 0) / 100));
        if (amount <= 0.01) continue;
        for (const cloud of clouds) {
          const drift = (cloud.x + timeRef.current * cloud.speed * layer.speed * 0.06) % 1.4 - 0.2;
          const x = drift * width;
          const y = cloud.y * height;
          const w = cloud.width * width * (0.7 + amount * 0.6);
          const h = cloud.height * height * (0.7 + amount * 0.6);
          const blob = context.createRadialGradient(x + w / 2, y + h / 2, 0, x + w / 2, y + h / 2, w / 2);
          blob.addColorStop(0, layer.tint);
          blob.addColorStop(1, 'rgba(150, 170, 194, 0)');
          context.fillStyle = blob;
          context.beginPath();
          context.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
          context.fill();
        }
      }

      // A faint horizon gives the frame a sense of ground.
      const ground = context.createLinearGradient(0, height * 0.78, 0, height);
      ground.addColorStop(0, 'rgba(4, 8, 10, 0)');
      ground.addColorStop(1, 'rgba(3, 6, 8, 0.95)');
      context.fillStyle = ground;
      context.fillRect(0, height * 0.78, width, height * 0.22);

      frameRef.current = requestAnimationFrame(draw);
    };

    frameRef.current = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frameRef.current);
      observer?.disconnect();
      window.removeEventListener('resize', resize);
    };
  }, []);

  return (
    <div className="simulator-stage">
      <canvas ref={canvasRef} className="simulator-canvas" aria-label="Simulated sky preview" />
      <div className="simulator-overlay">
        <span><i /> LIVE LENS PREVIEW</span>
        <span>SIMULATED SENSOR OUTPUT</span>
      </div>
      <div className="simulator-compass north">N</div>
      <div className="simulator-compass east">E</div>
      <div className="simulator-reticle"><span /><i /></div>
      <div className="simulator-declination">
        <span>CELESTIAL EQUATOR</span>
        <strong>δ {declination >= 0 ? '+' : ''}{declination}°</strong>
      </div>
    </div>
  );
}

/** The main exposure console. */
export default function SkyWorkbench({ onToast }) {
  const sensor = useStore((s) => s.sensor);
  const customSensor = useStore((s) => s.customSensor);
  const focalLength = useStore((s) => s.focalLength);
  const aperture = useStore((s) => s.aperture);
  const declination = useStore((s) => s.declination);
  const bortleLevel = useStore((s) => s.bortleLevel);
  const lunarIllumination = useStore((s) => s.lunarIllumination);
  const lunarAltitude = useStore((s) => s.lunarAltitude);
  const cloudCover = useStore((s) => s.cloudCover);
  const cloudCoverLow = useStore((s) => s.cloudCoverLow);
  const cloudCoverMid = useStore((s) => s.cloudCoverMid);
  const cloudCoverHigh = useStore((s) => s.cloudCoverHigh);
  const temperature = useStore((s) => s.temperature);
  const dewPoint = useStore((s) => s.dewPoint);
  const windSpeed = useStore((s) => s.windSpeed);
  const selectedShutter = useStore((s) => s.selectedShutter);
  const npfShutter = useStore((s) => s.npfShutter);
  const rule500Shutter = useStore((s) => s.rule500Shutter);
  const suggestedISO = useStore((s) => s.suggestedISO);
  const starTrailData = useStore((s) => s.starTrailData);
  const skyBrightness = useStore((s) => s.skyBrightness);
  const dewRisk = useStore((s) => s.dewRisk);
  const location = useStore((s) => s.location);
  const nightWindow = useStore((s) => s.nightWindow);
  const weatherSource = useStore((s) => s.weatherSource);
  const weatherLoading = useStore((s) => s.weatherLoading);
  const weatherError = useStore((s) => s.weatherError);
  const weatherData = useStore((s) => s.weatherData);

  const pitch = customSensor?.pixelPitch ?? sensor?.pixelPitch ?? 5.94;
  const risk = trailRisk(selectedShutter, npfShutter);
  const fov = calculateFOV(sensor?.width || 36, focalLength);

  const nightDuration = useMemo(() => {
    if (!nightWindow?.start || !nightWindow?.end) return '—';
    return formatDuration(nightWindow.end - nightWindow.start);
  }, [nightWindow]);

  const applyRecommendation = () => {
    actions.setSelectedShutter(Math.min(30, Math.max(0.5, Math.round(npfShutter * 10) / 10)));
    actions.setIso(suggestedISO);
    onToast?.(`Applied ${formatShutter(npfShutter)} at ISO ${suggestedISO}.`);
  };

  return (
    <div className="workbench">
      <section className="workbench-head">
        <div>
          <span className="eyebrow"><i /> NPF EXPOSURE CONSOLE</span>
          <h1>Plan the <em>dark.</em></h1>
          <p>Longest clean exposure, side by side with the legacy 500 rule.</p>
        </div>
        <div className="workbench-site">
          <span className="badge badge-accent"><i />{weatherSource === 'live' ? 'LIVE TELEMETRY' : weatherSource.toUpperCase()}</span>
          <div><MapPin size={13} /><strong>{location.name}</strong></div>
        </div>
      </section>

      <section className="metric-strip" aria-label="Tonight's summary">
        <div className="metric">
          <Moon size={15} />
          <span>Lunar light</span>
          <strong>{Math.round(lunarIllumination * 100)}%</strong>
          <small>{lunarAltitude >= 0 ? 'Above the horizon' : 'Below the horizon'}</small>
        </div>
        <div className="metric">
          <Sparkles size={15} />
          <span>Sky quality</span>
          <strong>Bortle {bortleLevel}</strong>
          <small>{BORTLE_LABELS[bortleLevel]}</small>
        </div>
        <div className="metric">
          <Sunset size={15} />
          <span>Dark window</span>
          <strong>{nightDuration}</strong>
          <small>{nightWindow?.isDark ? `Ends ${formatTime(nightWindow.end)}` : `Begins ${formatTime(nightWindow?.start)}`}</small>
        </div>
        <div className="metric">
          <Cloud size={15} />
          <span>Total cloud</span>
          <strong>{Math.round(cloudCover)}%</strong>
          <small>{weatherSource === 'live' ? 'Open-Meteo now' : 'Best saved estimate'}</small>
        </div>
        <div className="metric">
          <Telescope size={15} />
          <span>Field of view</span>
          <strong>{fov.toFixed(1)}°</strong>
          <small>{focalLength}mm · {sensor?.name}</small>
        </div>
      </section>

      <div className="workbench-grid">
        <section className="panel simulator-card">
          <SkySimulator
            shutter={selectedShutter}
            npf={npfShutter}
            bortle={bortleLevel}
            moonIllumination={lunarIllumination}
            moonAltitude={lunarAltitude}
            cloud={cloudCover}
            cloudLow={cloudCoverLow}
            cloudMid={cloudCoverMid}
            cloudHigh={cloudCoverHigh}
            declination={declination}
          />

          <div className="scrubber">
            <div className="scrubber-head">
              <label htmlFor="shutter-scrubber"><Timer size={13} /> Exposure scrubber</label>
              <span>0.5s — 30s</span>
            </div>
            <input
              id="shutter-scrubber"
              type="range"
              min="0.5"
              max="30"
              step="0.1"
              value={selectedShutter}
              onChange={(event) => actions.setSelectedShutter(Number(event.target.value))}
              style={{ '--range-progress': `${((selectedShutter - 0.5) / 29.5) * 100}%` }}
            />
            <div className="scrubber-foot">
              <span className="font-mono text-dim">NPF {npfShutter.toFixed(1)}s</span>
              <span className={`risk-pill risk-${risk.tone}`}><i />{risk.label}</span>
              <span className="font-mono text-dim">500 {rule500Shutter.toFixed(1)}s</span>
            </div>
          </div>
        </section>

        <section className="panel exposure-card">
          <div className="card-kicker">
            <span><Aperture size={13} /> EXPOSURE ENGINE</span>
            <span className="badge badge-accent">CALIBRATED</span>
          </div>

          <div className="exposure-result">
            <span>Maximum clean exposure</span>
            <div><strong>{npfShutter.toFixed(1)}</strong><em>seconds</em></div>
          </div>

          <button className="btn btn-primary exposure-apply" onClick={applyRecommendation}>
            <ArrowDownToLine size={15} /> Apply prescription
            <span>{formatShutter(npfShutter)} · ISO {suggestedISO}</span>
          </button>

          <div className="rule-compare">
            <div className="rule-row">
              <div><span>NPF RULE <b>RECOMMENDED</b></span><strong>{npfShutter.toFixed(1)}s</strong></div>
              <div className="rule-track"><span style={{ width: `${Math.min(100, (npfShutter / Math.max(rule500Shutter, 0.1)) * 100)}%` }} /></div>
            </div>
            <div className="rule-row is-legacy">
              <div><span>LEGACY 500 RULE</span><strong>{rule500Shutter.toFixed(1)}s</strong></div>
              <div className="rule-track"><span style={{ width: '100%' }} /></div>
            </div>
          </div>

          <div className="input-grid">
            <label className="label input-wide">
              <span>Sensor</span>
              <select
                className="select"
                value={customSensor ? 'custom' : sensor?.id}
                onChange={(event) => {
                  if (event.target.value === 'custom') return;
                  const next = SENSOR_PRESETS.find((item) => item.id === event.target.value);
                  if (next) actions.setSensor(next);
                }}
              >
                {SENSOR_PRESETS.map((item) => (
                  <option key={item.id} value={item.id}>{item.name}</option>
                ))}
                {customSensor && <option value="custom">Custom · {customSensor.pixelPitch} µm</option>}
              </select>
            </label>

            <label className="label">
              <span>Focal length</span>
              <div className="unit-input">
                <input className="input" type="number" min="1" max="2000" value={focalLength}
                  onChange={(event) => actions.setFocalLength(Number(event.target.value))} />
                <i>mm</i>
              </div>
            </label>

            <label className="label">
              <span>Aperture</span>
              <div className="unit-input">
                <i>ƒ /</i>
                <input className="input" type="number" min="0.7" max="32" step="0.1" value={aperture}
                  onChange={(event) => actions.setAperture(Number(event.target.value))} />
              </div>
            </label>

            <label className="label">
              <span>Pixel pitch</span>
              <div className="unit-input">
                <input className="input" type="number" min="0.3" max="20" step="0.01" value={pitch}
                  onChange={(event) => actions.setCustomSensor({
                    name: 'Custom',
                    sensorType: sensor?.sensorType || 'full-frame',
                    pixelPitch: Number(event.target.value),
                    width: sensor?.width || 36,
                    height: sensor?.height || 24,
                    megapixels: sensor?.megapixels || 0,
                    binning: 1,
                  })} />
                <i>µm</i>
              </div>
            </label>

            <label className="label">
              <span>Declination</span>
              <div className="unit-input">
                <input className="input" type="number" min="-90" max="90" value={declination}
                  onChange={(event) => actions.setDeclination(Number(event.target.value))} />
                <i>°</i>
              </div>
            </label>

            <label className="label">
              <span>ISO</span>
              <input className="input" type="number" min="25" max="102400" step="1" value={suggestedISO}
                onChange={(event) => actions.setIso(Number(event.target.value))} />
            </label>
          </div>
        </section>
      </div>

      <div className="workbench-secondary">
        <section className="panel gauge-card">
          <div className="card-kicker">
            <span><Gauge size={13} /> STAR-TRAIL RISK</span>
            <span className="font-mono text-dim">{formatShutter(selectedShutter)} SELECTED</span>
          </div>
          <TrailRiskGauge
            shutter={selectedShutter}
            npf={npfShutter}
            fiveHundred={rule500Shutter}
            drift={starTrailData}
          />
          <div className="gauge-legend">
            <span><i className="is-npf" /> NPF {npfShutter.toFixed(1)}s</span>
            <span><i className="is-legacy" /> 500 rule {rule500Shutter.toFixed(1)}s</span>
            <span><i className="is-safe" /> Safe</span>
            <span><i className="is-sweet" /> Sweet</span>
            <span><i className="is-marginal" /> Marginal</span>
            <span><i className="is-danger" /> Danger</span>
          </div>
        </section>

        <section className="panel atmosphere-card">
          <div className="card-kicker">
            <span><Cloud size={13} /> ATMOSPHERE</span>
            <button className="icon-button" onClick={() => actions.fetchWeather()} disabled={weatherLoading} aria-label="Refresh sky telemetry">
              <RefreshCw size={13} className={weatherLoading ? 'is-spinning' : ''} />
            </button>
          </div>

          <div className="cloud-total">
            <strong>{Math.round(cloudCover)}<small>%</small></strong>
            <span>Total sky cover
              <small>{cloudCover < 20 ? 'Excellent transparency' : cloudCover < 55 ? 'Broken cloud likely' : 'Challenging observing'}</small>
            </span>
          </div>

          <div className="cloud-layers">
            {[['High', cloudCoverHigh], ['Mid', cloudCoverMid], ['Low', cloudCoverLow]].map(([label, value]) => (
              <div key={label}>
                <span>{label}</span>
                <div><i style={{ width: `${Math.min(100, value || 0)}%` }} /></div>
                <strong>{Math.round(value || 0)}%</strong>
              </div>
            ))}
          </div>

          <div className="atmosphere-readout">
            <span><Wind size={12} /><b>{Math.round(windSpeed)} km/h</b> wind</span>
            <span><Eye size={12} /><b>{Math.round((weatherData?.visibility || 24000) / 1000)} km</b> visibility</span>
          </div>

          {weatherError && <div className="inline-warning"><Info size={12} />{weatherError}</div>}
        </section>

        <section className="panel conditions-card">
          <div className="card-kicker">
            <span><Mountain size={13} /> FIELD CONDITIONS</span>
            <span className={dewRisk.level === 'high' || dewRisk.level === 'moderate' ? 'warn-text' : ''}>
              {dewRisk.level === 'high' ? 'DEW ALERT' : dewRisk.level === 'moderate' ? 'DEW WATCH' : 'LENS WATCH'}
            </span>
          </div>

          <div className="temperature-pair">
            <div><span>AIR</span><strong>{Math.round(temperature)}°</strong></div>
            <div><span>DEW POINT</span><strong>{Math.round(dewPoint)}°</strong></div>
            <Droplets size={26} strokeWidth={1} />
          </div>

          <div className={`dew-note risk-${dewRisk.level}`}>
            <Droplets size={12} />
            <span>{dewRisk.label}<small>{dewRisk.margin.toFixed(1)}°C temperature margin</small></span>
          </div>

          <label className="bortle-control">
            <span><b>Light pollution</b><strong>Bortle {bortleLevel}</strong></span>
            <input type="range" min="1" max="9" step="1" value={bortleLevel}
              onChange={(event) => actions.setBortleLevel(Number(event.target.value))}
              style={{ '--range-progress': `${((bortleLevel - 1) / 8) * 100}%` }} />
            <span className="bortle-scale"><i>Dark</i><i>{BORTLE_LABELS[bortleLevel]}</i><i>Urban</i></span>
          </label>

          <div className="sky-brightness">
            <span>Estimated sky brightness</span>
            <strong>{skyBrightness.toFixed(2)} mag/arcsec²</strong>
          </div>

          {npfShutter > 0 && rule500Shutter / npfShutter > 1.35 && (
            <div className="inline-warning">
              <Info size={12} /> The 500 rule allows {((rule500Shutter / npfShutter - 1) * 100).toFixed(0)}% more
              exposure than the NPF limit. Expect visible trailing.
            </div>
          )}

          {(bortleLevel >= 7 || (lunarIllumination > 0.75 && bortleLevel >= 5)) && (
            <div className="inline-warning is-warn">
              <Info size={12} /> Bright sky may saturate before the NPF limit. Test a shorter sub-exposure.
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
