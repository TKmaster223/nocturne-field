import { useMemo, useState } from 'react';
import {
  Aperture, ArrowDownToLine, BookOpen, Camera, Check, ChevronDown,
  ClipboardList, Ruler, Table2, Telescope,
} from 'lucide-react';
import { actions, useStore } from '../lib/store.js';
import { SENSOR_PRESETS, calculateFOV, calculatePlateScale } from '../lib/astronomy.js';

/**
 * The optics reference.
 *
 * The tables describe sensor formats and common focal lengths in the terms an
 * astrophotographer actually uses: pixel pitch, crop factor, sampling, and
 * the field of view that results from pairing a lens with a body. Every
 * profile can be loaded straight into the exposure console.
 */

/** Representative focal lengths and their character. */
const LENS_PROFILES = [
  { id: 'wide-14', name: '14mm f/1.8', focalLength: 14, aperture: 1.8, kind: 'Prime wide', character: 'Milky Way and full-frame star fields' },
  { id: 'wide-20', name: '20mm f/1.8', focalLength: 20, aperture: 1.8, kind: 'Prime wide', character: 'Wide nebulae and clusters' },
  { id: 'zoom-24-70', name: '24–70mm f/2.8', focalLength: 35, aperture: 2.8, kind: 'Standard zoom', character: 'General purpose night work' },
  { id: 'telephoto-135', name: '135mm f/2', focalLength: 135, aperture: 2, kind: 'Telephoto prime', character: 'Bright nebula detail' },
  { id: 'telephoto-200', name: '200mm f/2.8', focalLength: 200, aperture: 2.8, kind: 'Telephoto prime', character: 'Globular clusters and small nebulae' },
  { id: 'telephoto-400', name: '400mm f/5.6', focalLength: 400, aperture: 5.6, kind: 'Telephoto prime', character: 'Lunar and planetary work' },
  { id: 'scope-80', name: '80mm refractor', focalLength: 480, aperture: 5, kind: 'Refractor', character: 'Wide-field nebulae and galaxies' },
  { id: 'scope-1000', name: '1000mm refractor', focalLength: 1000, aperture: 7, kind: 'Refractor', character: 'Small galaxies and planetary nebulae' },
];

const CHECKLIST = [
  {
    id: 'raw',
    title: 'Capture in the raw format',
    detail: 'A lossless raw file keeps the faint signal that a compressed JPEG throws away, which is the whole point of stacking later.',
    steps: ['Set the file format to raw plus a jpeg proof.', 'Disable in-camera noise reduction.', 'Keep the native resolution; do not downsample.'],
  },
  {
    id: 'manual',
    title: 'Work fully manual',
    detail: 'Every auto mode will chase a bright night sky and underexpose the stars that matter.',
    steps: ['Set focus to manual and focus on a bright star.', 'Switch the drive mode to a two second timer to remove shake.', 'Disable image stabilisation if the lens is on a tripod.'],
  },
  {
    id: 'exposure',
    title: 'Expose below the NPF limit',
    detail: 'A single long frame trails. Several shorter frames stack cleanly and recover more signal than one long one.',
    steps: ['Read the NPF limit for your pixel pitch and focal length.', 'Choose a shutter below it and take four to twelve of them.', 'Aim for the shortest exposure that still registers on the histogram.'],
  },
  {
    id: 'light',
    title: 'Give the sky no excuse',
    detail: 'The darkest frames are made before the session starts, and a bright moon cannot be outwaited during one.',
    steps: ['Shoot a dark frame at the same temperature and exposure.', 'Plan around the moon using the lunar readout in the console.', 'Leave the camera outside the tent for twenty minutes before opening it.'],
  },
  {
    id: 'compose',
    title: 'Compose before dark',
    detail: 'A wasted hour is a dark frame with no stars in it.',
    steps: ['Walk the site by daylight and note the north point.', 'Frame the foreground while there is still contrast.', 'Mark any obstacles that will block the horizon after midnight.'],
  },
  {
    id: 'checksum',
    title: 'Verify the frame before moving on',
    detail: 'A single bad frame among a hundred ruins a stack, and it is much cheaper to retake it now.',
    steps: ['Zoom to 100 percent and inspect the corners for vignetting.', 'Confirm the stars are round rather than elongated.', 'Check the histogram for a clean background with no clipping.'],
  },
];

/** A small table of sensor formats and their derived properties. */
function SensorTable() {
  const rows = useMemo(() => SENSOR_PRESETS.map((sensor) => {
    const diagonal = Math.hypot(sensor.width, sensor.height);
    return {
      ...sensor,
      crop: 43.27 / diagonal,
      scale: calculatePlateScale(sensor.pixelPitch, 1000),
    };
  }), []);

  return (
    <div className="table-wrap">
      <table className="data-table">
        <thead>
          <tr>
            <th>Format</th>
            <th>MP</th>
            <th>Pixel pitch</th>
            <th>Crop</th>
            <th>Sampling @1000mm</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td>{row.name}<small>{row.note}</small></td>
              <td className="font-mono">{row.megapixels}</td>
              <td className="font-mono">{row.pixelPitch} µm</td>
              <td className="font-mono">{row.crop.toFixed(2)}×</td>
              <td className="font-mono">{row.scale.toFixed(2)}″/px</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The lens table, showing the field of view on the current sensor. */
function LensTable({ sensor, onLoad }) {
  const width = sensor?.width || 36;
  const height = sensor?.height || 24;

  return (
    <div className="table-wrap">
      <table className="data-table">
        <thead>
          <tr>
            <th>Optic</th>
            <th>Character</th>
            <th>FOV</th>
            <th>Plate scale</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {LENS_PROFILES.map((lens) => {
            const fov = calculateFOV(width, lens.focalLength);
            const vertical = calculateFOV(height, lens.focalLength);
            const scale = calculatePlateScale(sensor?.pixelPitch || 5.94, lens.focalLength);
            return (
              <tr key={lens.id}>
                <td>{lens.name}<small>{lens.kind}</small></td>
                <td className="text-muted">{lens.character}</td>
                <td className="font-mono">{fov.toFixed(1)}° × {vertical.toFixed(1)}°</td>
                <td className="font-mono">{scale.toFixed(2)}″/px</td>
                <td>
                  <button className="btn btn-ghost btn-sm" onClick={() => onLoad(lens)}>
                    <ArrowDownToLine size={12} /> Load
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default function OpticsReference({ onToast }) {
  const sensor = useStore((s) => s.sensor);
  const customSensor = useStore((s) => s.customSensor);
  const focalLength = useStore((s) => s.focalLength);
  const aperture = useStore((s) => s.aperture);
  const [openStep, setOpenStep] = useState(CHECKLIST[0].id);
  const [section, setSection] = useState('sensors');

  const activeSensor = customSensor || sensor;
  const fov = calculateFOV(activeSensor?.width || 36, focalLength);
  const scale = calculatePlateScale(activeSensor?.pixelPitch || 5.94, focalLength);

  const loadLens = (lens) => {
    actions.loadOpticToCalculator({
      id: lens.id,
      sensor: sensor || SENSOR_PRESETS[0],
      focalLength: lens.focalLength,
      aperture: lens.aperture,
    });
    onToast?.(`${lens.name} loaded into the exposure console.`);
  };

  return (
    <div className="optics-view">
      <section className="view-head">
        <div>
          <span className="eyebrow"><i /> OPTICAL REFERENCE</span>
          <h1>Know the <em>hardware.</em></h1>
          <p>Sampling, field of view, and a raw workflow that survives the night.</p>
        </div>
        <div className="optics-current">
          <span className="badge badge-accent"><i /> LOADED</span>
          <div><Telescope size={13} /><strong>{focalLength}mm · ƒ/{aperture}</strong></div>
        </div>
      </section>

      <section className="metric-strip" aria-label="Current optical setup">
        <div className="metric">
          <Camera size={15} />
          <span>Sensor</span>
          <strong>{activeSensor?.name?.split('·')[0]?.trim() || 'Custom'}</strong>
          <small>{activeSensor?.pixelPitch || 5.94} µm pitch</small>
        </div>
        <div className="metric">
          <Aperture size={15} />
          <span>Aperture</span>
          <strong>ƒ/{aperture}</strong>
          <small>{activeSensor?.name?.split('·')[1]?.trim() || 'Active body'}</small>
        </div>
        <div className="metric">
          <Ruler size={15} />
          <span>Field of view</span>
          <strong>{fov.toFixed(1)}°</strong>
          <small>{focalLength}mm horizontal</small>
        </div>
        <div className="metric">
          <Table2 size={15} />
          <span>Sampling</span>
          <strong>{scale.toFixed(2)}″/px</strong>
          <small>{scale < 1 ? 'Oversampled' : scale < 2 ? 'Well matched' : 'Undersampled'}</small>
        </div>
      </section>

      <div className="optics-tabs" role="group" aria-label="Optics reference sections">
        {[['sensors', 'Sensors', Table2], ['lenses', 'Lenses', Telescope], ['workflow', 'Workflow', ClipboardList]].map(([id, label, Icon]) => (
          <button key={id} className={section === id ? 'active' : ''} onClick={() => setSection(id)} aria-pressed={section === id}>
            <Icon size={13} /> {label}
          </button>
        ))}
      </div>

      {section === 'sensors' && (
        <section className="panel optics-panel">
          <div className="card-kicker">
            <span><Table2 size={13} /> SENSOR FORMATS</span>
            <span className="font-mono text-dim">{SENSOR_PRESETS.length} PROFILES</span>
          </div>
          <p className="optics-intro">
            Pixel pitch drives the NPF rule. A smaller pixel tolerates a shorter
            exposure, which is why a high resolution body needs a shorter
            shutter than a low resolution one on the same lens.
          </p>
          <SensorTable />
        </section>
      )}

      {section === 'lenses' && (
        <section className="panel optics-panel">
          <div className="card-kicker">
            <span><Telescope size={13} /> LENS & SCOPE TABLE</span>
            <span className="font-mono text-dim">{activeSensor?.name}</span>
          </div>
          <p className="optics-intro">
            Field of view and plate scale are calculated against the sensor that
            is currently loaded in the console. Load any optic to carry it
            straight across.
          </p>
          <LensTable sensor={activeSensor} onLoad={loadLens} />
        </section>
      )}

      {section === 'workflow' && (
        <section className="panel optics-panel">
          <div className="card-kicker">
            <span><ClipboardList size={13} /> NIGHT WORKFLOW</span>
            <span className="font-mono text-dim">{CHECKLIST.length} STEPS</span>
          </div>
          <p className="optics-intro">
            A raw workflow in six parts. The order matters: most of it happens
            before the dark, not during it.
          </p>
          <div className="checklist">
            {CHECKLIST.map((step, index) => {
              const open = openStep === step.id;
              return (
                <div key={step.id} className={`checklist-item ${open ? 'is-open' : ''}`}>
                  <button className="checklist-head" onClick={() => setOpenStep(open ? '' : step.id)} aria-expanded={open}>
                    <span className="checklist-index">{String(index + 1).padStart(2, '0')}</span>
                    <span className="checklist-title">
                      <strong>{step.title}</strong>
                      <small>{step.detail}</small>
                    </span>
                    <ChevronDown size={16} className={open ? 'is-open' : ''} />
                  </button>
                  {open && (
                    <ul className="checklist-steps">
                      {step.steps.map((line) => (
                        <li key={line}><Check size={12} /> {line}</li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      <p className="data-note">
        <BookOpen size={11} /> Field of view assumes a rectilinear lens with no
        distortion correction. Sampling figures use the 206.265 arcsecond per
        radian plate-scale relation. Always verify against a focus-check frame.
      </p>
    </div>
  );
}

export { LENS_PROFILES, CHECKLIST };
