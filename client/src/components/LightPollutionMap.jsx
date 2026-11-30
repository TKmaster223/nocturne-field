import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine, BookOpen, Camera, Crosshair, Info, Layers, MapPin,
  Minus, Moon, Mountain, Navigation, Plus, Satellite, WifiOff,
} from 'lucide-react';
import { actions, useStore } from '../lib/store.js';
import { calculateSuggestedISO } from '../lib/astronomy.js';
import StaticMapSnapshot from './StaticMapSnapshot.jsx';
import { SNAPSHOT_ZOOM_PRESETS } from '../lib/snapshotGeometry.js';

const RINGS = [
  { km: 5, label: 'Core glow', color: '#efb47d' },
  { km: 15, label: 'Inner transition', color: '#d6f59b' },
  { km: 35, label: 'Outer transition', color: '#83c8b4' },
  { km: 70, label: 'Dark-sky reach', color: '#789bb4' },
];

/**
 * The base map layers.
 *
 * Every provider here is keyless and served over plain HTTPS. CARTO's
 * endpoints answer with an "API KEY REQUIRED" watermark tile rather than
 * imagery, and the OpenStreetMap tile servers return a blank placeholder to
 * some networks, so neither is used for the imagery.
 *
 * Esri's ArcGIS Online services need no account and are used throughout:
 * the dark canvas for the night surface, the topographic map for terrain,
 * and the imagery service for the satellite and hybrid surfaces. The tile
 * path is ordered `{z}/{y}/{x}`, which is the reverse of the OSM convention.
 */
const ESRI_ATTRIBUTION
  = 'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community';

const BASE_LAYERS = {
  dark: {
    label: 'Dark',
    icon: Moon,
    // The dark gray canvas is the closest keyless match to a night surface.
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
    attribution: ESRI_ATTRIBUTION,
    maxZoom: 16,
    overlay: {
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
      maxZoom: 19,
    },
  },
  terrain: {
    label: 'Terrain',
    icon: Mountain,
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
    attribution: ESRI_ATTRIBUTION,
    maxZoom: 19,
  },
  satellite: {
    label: 'Satellite',
    icon: Satellite,
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: ESRI_ATTRIBUTION,
    maxZoom: 19,
  },
  hybrid: {
    label: 'Hybrid',
    icon: Layers,
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: ESRI_ATTRIBUTION,
    maxZoom: 19,
    overlay: {
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
      maxZoom: 19,
    },
  },
};

const MAP_MODES = [
  { id: 'live', label: 'Live', icon: Layers },
  { id: 'snapshot', label: 'Snapshot', icon: Camera },
  { id: 'schematic', label: 'Schematic', icon: WifiOff },
];

/**
 * The schematic surface is drawn in a fixed user-space viewBox. Keeping it
 * as a constant means the geometry can never be missing, which would put a
 * NaN radius into the SVG.
 */
const SCHEMATIC_SIZE = Object.freeze({ width: 1000, height: 620 });

function clamp(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value));
}

function normalizeLatitude(value) {
  return clamp(Number(value) || 0, -85.0511, 85.0511);
}

function normalizeLongitude(value) {
  const longitude = Number(value) || 0;
  return ((longitude + 180) % 360 + 360) % 360 - 180;
}

function distanceKm(aLat, aLon, bLat, bLon) {
  const toRadians = Math.PI / 180;
  const deltaLat = (bLat - aLat) * toRadians;
  const deltaLon = (bLon - aLon) * toRadians;
  const a = Math.sin(deltaLat / 2) ** 2
    + Math.cos(aLat * toRadians) * Math.cos(bLat * toRadians) * Math.sin(deltaLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Estimate the Bortle class at a distance from the active site. This is a
 * distance-decay heuristic, not a measurement.
 */
function estimatedBortleAt(baseBortle, distance) {
  const base = clamp(Number(baseBortle) || 5, 1, 9);
  const lift = Math.min(3, Math.log1p(distance / 18) * 0.8);
  return clamp(base - lift, 1, 9);
}

function formatCoordinate(value, positive, negative) {
  return `${Math.abs(value).toFixed(4)}° ${value >= 0 ? positive : negative}`;
}

function formatDistance(distance) {
  if (distance < 0.1) return 'Active site';
  if (distance < 1) return `${Math.round(distance * 1000)} m away`;
  if (distance < 100) return `${distance.toFixed(1)} km away`;
  return `${Math.round(distance).toLocaleString()} km away`;
}

/** Web Mercator helpers used by the schematic surface. */
function project(lat, lon, zoom) {
  const scale = 256 * 2 ** zoom;
  const latitude = normalizeLatitude(lat) * Math.PI / 180;
  const sine = Math.sin(latitude);
  return {
    x: (normalizeLongitude(lon) + 180) / 360 * scale,
    y: (0.5 - Math.log((1 + sine) / (1 - sine)) / (4 * Math.PI)) * scale,
  };
}

function unproject(x, y, zoom) {
  const scale = 256 * 2 ** zoom;
  const longitude = x / scale * 360 - 180;
  const latitude = Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / scale))) * (180 / Math.PI);
  return { lat: normalizeLatitude(latitude), lon: normalizeLongitude(longitude) };
}

function wrappedDelta(value, scale) {
  if (value > scale / 2) return value - scale;
  if (value < -scale / 2) return value + scale;
  return value;
}

function entryCoordinates(entry) {
  const source = entry?.location ?? entry ?? {};
  const lat = Number(source.lat ?? source.latitude);
  const lon = Number(source.lon ?? source.lng ?? source.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat, lon };
}

export default function LightPollutionMap({ onToast }) {
  const location = useStore((s) => s.location);
  const bortleLevel = useStore((s) => s.bortleLevel);
  const focalLength = useStore((s) => s.focalLength);
  const aperture = useStore((s) => s.aperture);
  const sensor = useStore((s) => s.sensor);
  const customSensor = useStore((s) => s.customSensor);
  const logEntries = useStore((s) => s.logEntries);
  const mapLayer = useStore((s) => s.mapLayer);
  const mapProbe = useStore((s) => s.mapProbe);

  const mapNodeRef = useRef(null);
  const mapRef = useRef(null);
  const leafletRef = useRef(null);
  const [mapMode, setMapMode] = useState('live');
  const [probe, setProbe] = useState(null);
  const [tileFailed, setTileFailed] = useState(false);
  const [schematicZoom, setSchematicZoom] = useState(8);
  // The schematic is drawn in a fixed user-space viewBox, so the size never
  // has to be measured. It is a plain constant rather than state, which keeps
  // the geometry stable across hot reloads.
  const schematicSize = SCHEMATIC_SIZE;
  const [snapshotZoom, setSnapshotZoom] = useState(8);

  const activeLat = normalizeLatitude(location?.lat);
  const activeLon = normalizeLongitude(location?.lon);
  const activeName = location?.name || 'Active field site';
  const activeBortle = clamp(Number(bortleLevel) || 5, 1, 9);

  const pitch = customSensor?.pixelPitch ?? sensor?.pixelPitch ?? 5.94;

  const mappedEntries = useMemo(() => logEntries.map((entry, index) => {
    const coordinates = entryCoordinates(entry);
    if (!coordinates) return null;
    return {
      ...coordinates,
      id: entry.id ?? `${coordinates.lat}-${coordinates.lon}-${index}`,
      title: entry.title || 'Field note',
      date: entry.date,
      notes: entry.notes || '',
    };
  }).filter(Boolean), [logEntries]);

  // The store keeps the last probe that was synced into the console, so
  // returning to this tab shows the same site the calculator is working on.
  const activeProbe = probe ?? mapProbe;
  const selectedLat = activeProbe?.lat ?? activeLat;
  const selectedLon = activeProbe?.lon ?? activeLon;
  const selectedName = activeProbe?.name ?? activeName;
  const selectedDistance = distanceKm(activeLat, activeLon, selectedLat, selectedLon);
  const selectedBortle = estimatedBortleAt(activeBortle, selectedDistance);

  const baseNpf = (35 * aperture + 30 * pitch) / Math.max(focalLength, 1);
  const skyPenalty = 1 + Math.max(0, selectedBortle - 4) * 0.025;
  const adjustedNpf = baseNpf / skyPenalty;
  // The ISO suggestion comes from the same engine the console uses, so the
  // two views can never disagree about the same site.
  const suggestedISO = calculateSuggestedISO(
    Math.round(selectedBortle), aperture, adjustedNpf, sensor?.sensorType,
  );

  // Load Leaflet only when the live atlas is actually needed.
  useEffect(() => {
    if (mapMode !== 'live') {
      return undefined;
    }
    let cancelled = false;

    const start = async () => {
      const L = await import('leaflet');
      if (cancelled || !mapNodeRef.current) return;
      const leaflet = L.default ?? L;
      leafletRef.current = leaflet;
      await import('leaflet/dist/leaflet.css');

      const node = mapNodeRef.current;
      // React's StrictMode mounts effects twice in development. Leaflet
      // refuses to initialise a container twice, so detach any stale
      // instance that survived the first pass.
      if (node._leaflet_id) {
        const stale = mapRef.current;
        mapRef.current = null;
        if (stale) {
          stale.stop();
          stale.off();
          stale.remove();
        } else {
          delete node._leaflet_id;
        }
      }

      const map = leaflet.map(node, {
        center: [activeLat, activeLon],
        zoom: 8,
        minZoom: 2,
        maxZoom: 19,
        zoomControl: false,
        attributionControl: true,
        worldCopyJump: true,
      });
      mapRef.current = map;

      let disposed = false;
      const invalidate = () => {
        if (disposed || mapRef.current !== map || !node.isConnected) return;
        map.invalidateSize({ pan: false, animate: false });
      };
      const frame = requestAnimationFrame(invalidate);
      const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(invalidate) : null;
      observer?.observe(node);
      window.addEventListener('resize', invalidate);

      map.on('click', (event) => {
        setProbe({
          lat: normalizeLatitude(event.latlng.lat),
          lon: normalizeLongitude(event.latlng.lng),
          name: 'Map probe',
        });
      });

      // The base imagery sits in the default tile pane. A separate pane
      // carries the label overlay, so the place names are not darkened along
      // with the map beneath them.
      const overlayPaneName = 'hybridOverlay';
      let overlayPane = map.getPane(overlayPaneName);
      if (!overlayPane) {
        overlayPane = map.createPane(overlayPaneName);
        overlayPane.style.zIndex = 450;
        overlayPane.style.pointerEvents = 'none';
      }

      const tileLayer = leaflet.tileLayer('', { attribution: '' });
      const overlayLayer = leaflet.tileLayer('', {
        pane: overlayPaneName,
        attribution: '',
        opacity: 0.85,
      });

      const updateLayer = () => {
        const definition = BASE_LAYERS[mapLayer] || BASE_LAYERS.dark;
        tileLayer.setUrl(definition.url, {
          attribution: definition.attribution,
          maxZoom: definition.maxZoom,
          crossOrigin: true,
        });
        if (definition.overlay) {
          overlayLayer.setUrl(definition.overlay.url, {
            attribution: '',
            maxZoom: definition.overlay.maxZoom,
            crossOrigin: true,
          });
          if (!map.hasLayer(overlayLayer)) overlayLayer.addTo(map);
        } else if (map.hasLayer(overlayLayer)) {
          map.removeLayer(overlayLayer);
        }
        const pane = map.getPane('tilePane');
        if (pane) pane.style.filter = definition.filter || '';
      };
      updateLayer();

      const rings = leaflet.layerGroup().addTo(map);
      const drawRings = () => {
        rings.clearLayers();
        [...RINGS].reverse().forEach((ring) => {
          leaflet.circle([activeLat, activeLon], {
            radius: ring.km * 1000,
            color: ring.color,
            weight: ring.km === 5 ? 1.5 : 1,
            opacity: 0.75,
            fillColor: ring.color,
            fillOpacity: ring.km === 5 ? 0.055 : 0.025,
            dashArray: ring.km === 70 ? '3 7' : '6 7',
            interactive: false,
          }).addTo(rings);
          const labelLat = normalizeLatitude(activeLat + ring.km / 111.32);
          leaflet.marker([labelLat, activeLon], {
            interactive: false,
            keyboard: false,
            icon: leaflet.divIcon({
              className: 'map-icon',
              html: `<span class="ring-label" style="color:${ring.color}">${ring.km} KM</span>`,
              iconSize: [54, 18],
              iconAnchor: [27, 9],
            }),
          }).addTo(rings);
        });
        leaflet.marker([activeLat, activeLon], {
          title: `${activeName}`,
          keyboard: true,
          zIndexOffset: 500,
          icon: leaflet.divIcon({
            className: 'map-icon',
            html: '<span class="site-pin"><i /></span>',
            iconSize: [30, 30],
            iconAnchor: [15, 15],
          }),
        }).addTo(rings);
        mappedEntries.forEach((entry) => {
          leaflet.marker([entry.lat, entry.lon], {
            title: entry.title,
            keyboard: true,
            zIndexOffset: 250,
            icon: leaflet.divIcon({
              className: 'map-icon',
              html: '<span class="entry-pin"><i /></span>',
              iconSize: [24, 24],
              iconAnchor: [12, 12],
            }),
          }).on('click', () => setProbe({ lat: entry.lat, lon: entry.lon, name: entry.title })).addTo(rings);
        });
      };
      drawRings();

      tileLayer.on('tileerror', () => setTileFailed(true));
      tileLayer.on('tileload', () => setTileFailed(false));
      tileLayer.addTo(map);

      map.panTo([activeLat, activeLon], { animate: false });

      // Re-apply the layer and rings when the source or the site changes.
      const observerOptions = { layer: updateLayer, rings: drawRings };
      observerOptions.layer();
      window.__nfMapObserver = observerOptions;

      return () => {
        disposed = true;
        cancelAnimationFrame(frame);
        observer?.disconnect();
        window.removeEventListener('resize', invalidate);
        mapRef.current = null;
        map.stop();
        map.off();
        map.remove();
      };
    };

    let cleanup = null;
    start().then((fn) => { cleanup = fn; }).catch(() => {
      setTileFailed(true);
    });

    return () => {
      cancelled = true;
      cleanup?.();
      window.__nfMapObserver = null;
    };
  }, [mapMode, mapLayer, activeLat, activeLon, activeName, mappedEntries]);

  const chooseLayer = (id) => {
    actions.setMapLayer(id);
    window.__nfMapObserver?.layer();
    setTileFailed(false);
  };

  const syncProbe = () => {
    actions.setMapProbe({
      lat: selectedLat,
      lon: selectedLon,
      name: selectedName,
      bortle: selectedBortle,
    });
    actions.syncProbeToCalculator();
    onToast?.(`Probe synced to the console · Bortle ${Math.round(selectedBortle)}.`);
  };

  const zoom = (direction) => {
    if (mapMode === 'live') {
      if (direction > 0) mapRef.current?.zoomIn();
      else mapRef.current?.zoomOut();
    } else if (mapMode === 'snapshot') {
      setSnapshotZoom((value) => clamp(value + direction * 2, 3, 16));
    } else {
      setSchematicZoom((value) => clamp(value + direction, 3, 18));
    }
  };

  const recenter = () => {
    if (mapMode === 'live') mapRef.current?.setView([activeLat, activeLon], 8, { animate: false });
    else if (mapMode === 'snapshot') setSnapshotZoom(8);
    else setSchematicZoom(8);
  };

  const schematicCenter = project(activeLat, activeLon, schematicZoom);
  const schematicScale = 256 * 2 ** schematicZoom;
  const staticPoint = (lat, lon) => {
    const point = project(lat, lon, schematicZoom);
    return {
      x: schematicSize.width / 2 + wrappedDelta(point.x - schematicCenter.x, schematicScale),
      y: schematicSize.height / 2 + point.y - schematicCenter.y,
    };
  };
  const staticProbePoint = probe ? staticPoint(probe.lat, probe.lon) : null;
  const isVisible = (point) => point.x > -30 && point.y > -30
    && point.x < schematicSize.width + 30 && point.y < schematicSize.height + 30;

  const probeSchematic = (x, y, width, height) => {
    const center = project(activeLat, activeLon, schematicZoom);
    const point = unproject(center.x + x - width / 2, center.y + y - height / 2, schematicZoom);
    setProbe({ ...point, name: 'Schematic probe' });
  };

  return (
    <div className="map-view">
      <section className="map-head">
        <div>
          <span className="eyebrow"><i /> LIGHT POLLUTION ATLAS</span>
          <h1>Find <em>darker sky.</em></h1>
          <p>Probe a field point, read its estimated Bortle class, and send it to the console.</p>
        </div>
        <div className="map-site">
          <span className="badge badge-accent"><i /> DISTANCE MODEL</span>
          <div><MapPin size={13} /><strong>{activeName}</strong></div>
        </div>
      </section>

      <div className="map-layout">
        <section className="panel map-card">
          <div className="map-toolbar">
            <div className="layer-switch" role="group" aria-label="Base map layer">
              <span><Layers size={13} /> BASE MAP</span>
              {Object.entries(BASE_LAYERS).map(([id, layer]) => {
                const Icon = layer.icon;
                return (
                  <button key={id} className={mapLayer === id ? 'active' : ''} onClick={() => chooseLayer(id)} aria-pressed={mapLayer === id}>
                    <Icon size={12} /> {layer.label}
                  </button>
                );
              })}
            </div>

            <div className="mode-switch" role="group" aria-label="Map surface">
              {MAP_MODES.map((mode) => {
                const Icon = mode.icon;
                return (
                  <button key={mode.id} className={mapMode === mode.id ? 'active' : ''}
                    onClick={() => { setTileFailed(false); setMapMode(mode.id); }}
                    aria-pressed={mapMode === mode.id}>
                    <Icon size={12} /> {mode.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="map-stage">
            {mapMode === 'live' && (
              <div ref={mapNodeRef} className="map-canvas" role="region" aria-label="Interactive light pollution map" />
            )}

            {mapMode === 'snapshot' && (
              <StaticMapSnapshot
                latitude={activeLat}
                longitude={activeLon}
                zoom={snapshotZoom}
                tileTemplate={BASE_LAYERS[mapLayer]?.url}
                overlayTemplate={BASE_LAYERS[mapLayer]?.overlay?.url}
                layerLabel={BASE_LAYERS[mapLayer]?.label}
                filter={BASE_LAYERS[mapLayer]?.filter}
                probe={probe}
                siteName={activeName}
                onProbe={(next) => {
                  if (next?.zoomOnly) {
                    setSnapshotZoom(next.zoom);
                    return;
                  }
                  setProbe(next);
                }}
              />
            )}

            {mapMode === 'schematic' && (
              <div
                className="map-schematic"
                role="application"
                tabIndex={0}
                aria-label="Schematic map. Click, tap, or use arrow keys to move the probe."
                onClick={(event) => {
                  const bounds = event.currentTarget.getBoundingClientRect();
                  probeSchematic(event.clientX - bounds.left, event.clientY - bounds.top, bounds.width, bounds.height);
                }}
                onKeyDown={(event) => {
                  if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return;
                  event.preventDefault();
                  const { width, height } = schematicSize;
                  let x = width / 2;
                  let y = height / 2;
                  if (probe) {
                    const center = project(activeLat, activeLon, schematicZoom);
                    const selected = project(probe.lat, probe.lon, schematicZoom);
                    const scale = 256 * 2 ** schematicZoom;
                    x += wrappedDelta(selected.x - center.x, scale);
                    y += selected.y - center.y;
                  }
                  const step = event.shiftKey ? 64 : 24;
                  if (event.key === 'ArrowUp') y -= step;
                  if (event.key === 'ArrowDown') y += step;
                  if (event.key === 'ArrowLeft') x -= step;
                  if (event.key === 'ArrowRight') x += step;
                  probeSchematic(x, y, width, height);
                }}
              >
                <svg className="schematic-svg" viewBox={`0 0 ${schematicSize.width} ${schematicSize.height}`} aria-hidden="true">
                  <path className="contour" d={`M-40 ${schematicSize.height * 0.72} C ${schematicSize.width * 0.18} ${schematicSize.height * 0.38}, ${schematicSize.width * 0.36} ${schematicSize.height * 0.92}, ${schematicSize.width + 40} ${schematicSize.height * 0.46}`} />
                  <path className="contour is-secondary" d={`M-40 ${schematicSize.height * 0.24} C ${schematicSize.width * 0.24} ${schematicSize.height * 0.58}, ${schematicSize.width * 0.72} ${schematicSize.height * 0.04}, ${schematicSize.width + 40} ${schematicSize.height * 0.35}`} />
                  {[...RINGS].reverse().map((ring) => {
                    const north = project(activeLat + ring.km / 111.32, activeLon, schematicZoom);
                    // The radius is guarded so a projection edge case can
                    // never place a NaN into the SVG attributes.
                    const raw = Math.abs(north.y - schematicCenter.y);
                    const radius = Number.isFinite(raw) ? raw : 0;
                    return (
                      <g key={ring.km}>
                        <circle cx={schematicSize.width / 2} cy={schematicSize.height / 2} r={radius}
                          fill={ring.color} fillOpacity={ring.km === 5 ? 0.055 : 0.025}
                          stroke={ring.color} strokeOpacity="0.72" strokeWidth={ring.km === 5 ? 1.5 : 1}
                          strokeDasharray={ring.km === 70 ? '3 7' : '6 7'} />
                        <text x={schematicSize.width / 2} y={schematicSize.height / 2 - radius - 7} fill={ring.color} textAnchor="middle">
                          {ring.km} KM
                        </text>
                      </g>
                    );
                  })}
                </svg>

                {mappedEntries.map((entry) => {
                  const point = staticPoint(entry.lat, entry.lon);
                  if (!isVisible(point)) return null;
                  return (
                    <button key={entry.id} className="schematic-entry" style={{ left: point.x, top: point.y }}
                      aria-label={`Probe logbook entry: ${entry.title}`}
                      onClick={(event) => { event.stopPropagation(); setProbe({ lat: entry.lat, lon: entry.lon, name: entry.title }); }}>
                      <span className="entry-pin"><i /></span>
                    </button>
                  );
                })}

                {staticProbePoint && isVisible(staticProbePoint) && (
                  <span className="schematic-probe" style={{ left: staticProbePoint.x, top: staticProbePoint.y }} aria-hidden="true">
                    <span className="probe-pin"><i /></span>
                  </span>
                )}

                <span className="schematic-site" style={{ left: schematicSize.width / 2, top: schematicSize.height / 2 }} aria-hidden="true">
                  <span className="site-pin"><i /></span>
                </span>
              </div>
            )}

            <div className="map-instruction">
              <Crosshair size={12} />
              <span>
                {mapMode === 'live' && 'CLICK ANY POINT TO PROBE THE SKY'}
                {mapMode === 'snapshot' && 'CLICK THE SNAPSHOT TO PROBE THE SKY'}
                {mapMode === 'schematic' && 'TAP OR USE ARROW KEYS TO PROBE'}
              </span>
            </div>

            <div className="map-controls" aria-label="Map controls">
              <button type="button" onClick={() => zoom(1)} aria-label="Zoom in"><Plus size={16} /></button>
              <button type="button" onClick={() => zoom(-1)} aria-label="Zoom out"><Minus size={16} /></button>
              <span />
              <button type="button" onClick={recenter} aria-label="Re-centre on the active site"><Navigation size={15} /></button>
            </div>

            {mapMode === 'schematic' && <div className="map-badge"><WifiOff size={11} /> ZERO TILE DATA</div>}
            {mapMode === 'snapshot' && <div className="map-badge"><Camera size={11} /> STATIC SNAPSHOT</div>}

            {tileFailed && mapMode === 'live' && (
              <div className="map-network-note" role="status">
                <WifiOff size={14} />
                <span>Raster tiles are unavailable.</span>
                <button type="button" onClick={() => setMapMode('schematic')}>Use schematic</button>
              </div>
            )}
          </div>

          <div className="map-legend">
            <span>ESTIMATED SKYGLOW</span>
            <div>
              {RINGS.map((ring) => <span key={ring.km}><i style={{ backgroundColor: ring.color }} />{ring.km} km</span>)}
            </div>
            <span className="legend-count"><BookOpen size={11} /> {mappedEntries.length} logged sites</span>
          </div>
        </section>

        <aside className="map-sidebar">
          <section className="panel probe-card">
            <div className="card-kicker">
              <span><Crosshair size={13} /> FIELD PROBE</span>
              <span>{probe ? 'SAMPLED' : 'ACTIVE SITE'}</span>
            </div>

            <div className="probe-place">
              <span>{selectedName}</span>
              <h2>{formatCoordinate(selectedLat, 'N', 'S')}<br />{formatCoordinate(selectedLon, 'E', 'W')}</h2>
              <p><Navigation size={11} /> {formatDistance(selectedDistance)}</p>
            </div>

            <div className="probe-sky">
              <div><span>ESTIMATED SKY</span><strong>Bortle {selectedBortle.toFixed(1)}</strong></div>
              <div className="bortle-track" aria-hidden="true">
                {Array.from({ length: 9 }, (_, index) => <i key={index} className={index < Math.round(selectedBortle) ? 'active' : ''} />)}
              </div>
              <p>Baseline B{activeBortle} · distance-adjusted estimate</p>
            </div>

            <div className="probe-exposure">
              <div>
                <span>SKY-ADJUSTED NPF</span>
                <strong>{adjustedNpf.toFixed(1)}<small>s</small></strong>
                <em>Base {baseNpf.toFixed(1)}s · {Math.max(0, Math.round((1 - 1 / skyPenalty) * 100))}% sky penalty</em>
              </div>
              <div>
                <span>STARTING ISO</span>
                <strong><small>ISO</small> {suggestedISO}</strong>
                <em>Test and refine in the field</em>
              </div>
            </div>

            <button className="btn btn-primary probe-sync" onClick={syncProbe}>
              <ArrowDownToLine size={15} /> Sync probe to console
              <span>{selectedLat.toFixed(3)}, {selectedLon.toFixed(3)} · B{Math.round(selectedBortle)}</span>
            </button>
            <p className="probe-note">Updates the active coordinates and Bortle class. Your optics settings stay unchanged.</p>
          </section>

          <section className="panel model-card">
            <div className="model-title"><Info size={14} /><h2>A planning model, not a survey</h2></div>
            <p>Rings and probe classes are heuristics based on distance from your active site. They do not represent measured sky brightness.</p>
            <div className="ring-key">
              {RINGS.map((ring) => (
                <div key={ring.km}><i style={{ borderColor: ring.color }} /><span>{ring.label}</span><strong>{ring.km} km</strong></div>
              ))}
            </div>
            <div className="model-formula">NPF = (35 × ƒ/{aperture} + 30 × {pitch} µm) ÷ {focalLength} mm</div>
          </section>
        </aside>
      </div>
    </div>
  );
}

export { RINGS, BASE_LAYERS, SNAPSHOT_ZOOM_PRESETS };
