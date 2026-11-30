import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, LoaderCircle } from 'lucide-react';
import {
  DEVICE_SCALE, SNAPSHOT_HEIGHT, SNAPSHOT_WIDTH, SNAPSHOT_ZOOM_PRESETS, TILE_SIZE,
  classifyTileFailure, positionPercent, project, tileGridFor, tileUrl, unproject,
} from '../lib/snapshotGeometry.js';

/**
 * Static map snapshot mode.
 *
 * The live atlas streams a continuous grid of raster tiles, which is the
 * wrong trade on a weak or metered connection. This mode requests only the
 * handful of tiles needed to compose one 640 x 420 frame at a 2x device pixel
 * ratio, draws them onto a canvas, and then goes quiet. The result can be
 * saved for offline use.
 */

function loadImage(url, signal) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = 'async';
    const cleanup = () => {
      image.onload = null;
      image.onerror = null;
      if (signal) signal.removeEventListener('abort', onAbort);
    };
    const onAbort = () => {
      cleanup();
      image.src = '';
      reject(new DOMException('Aborted', 'AbortError'));
    };
    image.onload = () => {
      cleanup();
      resolve(image);
    };
    image.onerror = () => {
      cleanup();
      reject(new Error(`Tile ${url} could not be loaded.`));
    };
    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort);
    }
    image.src = url;
  });
}

export default function StaticMapSnapshot({
  latitude,
  longitude,
  zoom,
  tileTemplate,
  overlayTemplate,
  layerLabel,
  filter,
  onProbe,
  probe,
  siteName,
}) {
  const canvasRef = useRef(null);
  const controllerRef = useRef(null);
  const runRef = useRef(0);
  const [status, setStatus] = useState('loading');
  const [failure, setFailure] = useState(null);
  const [progress, setProgress] = useState(0);

  const render = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;

    // Each pass carries its own token. A superseded pass must not write to
    // the canvas or to the component state, which is what keeps React's
    // StrictMode double mount from flickering between two frames.
    const run = runRef.current + 1;
    runRef.current = run;
    const isCurrent = () => runRef.current === run && !controller.signal.aborted;

    setStatus('loading');
    setFailure(null);
    setProgress(0);

    const canvas = canvasRef.current;
    if (!canvas || !tileTemplate) return;

    const context = canvas.getContext('2d');
    if (!context) {
      setStatus('error');
      setFailure({ kind: 'network', message: 'The canvas surface is unavailable in this browser.' });
      return;
    }

    const width = SNAPSHOT_WIDTH * DEVICE_SCALE;
    const height = SNAPSHOT_HEIGHT * DEVICE_SCALE;
    canvas.width = width;
    canvas.height = height;

    context.fillStyle = '#09141b';
    context.fillRect(0, 0, width, height);

    // All projection maths is carried out in canvas device pixels so that
    // the tile grid, the drawing offsets, and the pointer mapping all share
    // one coordinate space.
    const { tiles, originX, originY, scale } = tileGridFor(
      latitude, longitude, zoom, width, height,
    );

    // The base imagery is always required. The label overlay is optional:
    // a frame without place names is still useful, and a label service
    // outage should not blank the whole snapshot.
    const layers = [{ template: tileTemplate, filter, alpha: 1, optional: false }];
    if (overlayTemplate) {
      layers.push({ template: overlayTemplate, filter: null, alpha: 0.85, optional: true });
    }

    let completed = 0;
    let firstError = null;

    // A small concurrency window keeps the request count predictable without
    // saturating a metered connection.
    const queue = [...tiles];
    const worker = async () => {
      while (queue.length) {
        if (!isCurrent()) return;
        const tile = queue.shift();
        try {
          // The origin is in world pixels and the canvas is in device
          // pixels, so the tile offset is converted once, here.
          const drawX = (tile.x * TILE_SIZE - originX) * scale;
          const drawY = (tile.y * TILE_SIZE - originY) * scale;

          // The base imagery is drawn first, then the label overlay on top
          // of it, so the frame matches what the live atlas shows.
          for (const layer of layers) {
            const url = tileUrl(layer.template, zoom, tile.x, tile.y);
            let image;
            try {
              const response = await fetch(url, { signal: controller.signal, mode: 'cors' });
              if (!response.ok) {
                const body = await response.text().catch(() => '');
                if (!firstError) firstError = classifyTileFailure(response.status, body);
                throw new Error(`Tile request failed with ${response.status}.`);
              }
              const blob = await response.blob();
              const objectUrl = URL.createObjectURL(blob);
              try {
                image = await loadImage(objectUrl, controller.signal);
              } finally {
                URL.revokeObjectURL(objectUrl);
              }
            } catch (error) {
              if (error.name === 'AbortError') throw error;
              if (!firstError) {
                firstError = { kind: 'network', message: 'The snapshot tiles could not be fetched.' };
              }
              // A missing overlay is not worth failing the whole frame over.
              if (layer.optional) continue;
              throw error;
            }
            if (!isCurrent()) return;

            // The tonal treatment is applied per tile as it lands, so the
            // frame is never briefly visible in its raw colours and no second
            // pass over the whole canvas is required.
            if (layer.filter) {
              const scratch = document.createElement('canvas');
              scratch.width = TILE_SIZE * scale;
              scratch.height = TILE_SIZE * scale;
              const scratchContext = scratch.getContext('2d');
              if (scratchContext) {
                scratchContext.filter = layer.filter;
                scratchContext.drawImage(image, 0, 0, scratch.width, scratch.height);
                context.globalAlpha = layer.alpha;
                context.drawImage(scratch, drawX, drawY);
                context.globalAlpha = 1;
              } else {
                context.drawImage(image, drawX, drawY, TILE_SIZE * scale, TILE_SIZE * scale);
              }
            } else {
              context.globalAlpha = layer.alpha;
              context.drawImage(image, drawX, drawY, TILE_SIZE * scale, TILE_SIZE * scale);
              context.globalAlpha = 1;
            }
          }

          completed += 1;
          if (isCurrent()) setProgress(Math.round((completed / tiles.length) * 100));
        } catch (error) {
          if (error.name === 'AbortError') return;
          if (!firstError) firstError = { kind: 'network', message: 'The snapshot tiles could not be fetched.' };
        }
      }
    };

    await Promise.all(Array.from({ length: Math.min(4, queue.length || 1) }, () => worker()));

    if (!isCurrent()) return;

    if (completed === 0) {
      setStatus('error');
      setFailure(firstError || { kind: 'network', message: 'No snapshot tiles could be loaded.' });
      return;
    }

    setStatus('ready');
  }, [latitude, longitude, zoom, tileTemplate, overlayTemplate, filter]);

  useEffect(() => {
    // The render pass is asynchronous, so the state updates it makes land
    // after the effect body has finished rather than during it.
    const timer = setTimeout(render, 0);
    return () => {
      clearTimeout(timer);
      controllerRef.current?.abort();
    };
  }, [render]);

  const handlePointer = (event) => {
    if (!onProbe) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const bounds = canvas.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    // The pointer is converted to device pixels, then to world pixels.
    const deviceX = ((event.clientX - bounds.left) / bounds.width) * canvas.width;
    const deviceY = ((event.clientY - bounds.top) / bounds.height) * canvas.height;
    const center = project(latitude, longitude, zoom);
    const originX = center.x - canvas.width / DEVICE_SCALE / 2;
    const originY = center.y - canvas.height / DEVICE_SCALE / 2;
    const point = unproject(originX + deviceX / DEVICE_SCALE, originY + deviceY / DEVICE_SCALE, zoom);
    onProbe({ lat: point.lat, lon: point.lon, name: 'Snapshot probe' });
  };

  const frameWidth = SNAPSHOT_WIDTH * DEVICE_SCALE;
  const frameHeight = SNAPSHOT_HEIGHT * DEVICE_SCALE;

  const probePoint = probe
    ? positionPercent(latitude, longitude, zoom, probe.lat, probe.lon, frameWidth, frameHeight)
    : null;
  const sitePoint = positionPercent(latitude, longitude, zoom, latitude, longitude, frameWidth, frameHeight);

  const download = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `nocturne-snapshot-${latitude.toFixed(3)}-${longitude.toFixed(3)}.png`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, 'image/png');
  };

  return (
    <div className="snapshot">
      <div className="snapshot-frame">
        <canvas
          ref={canvasRef}
          className="snapshot-canvas"
          width={frameWidth}
          height={frameHeight}
          onClick={handlePointer}
          role="img"
          aria-label={`Static map snapshot of ${layerLabel} around ${siteName}`}
        />

        {status === 'loading' && (
          <div className="snapshot-overlay" role="status">
            <LoaderCircle size={20} className="is-spinning" />
            <span>Composing snapshot…</span>
            <small>{progress}% of {layerLabel} tiles</small>
          </div>
        )}

        {status === 'error' && (
          <div className="snapshot-overlay is-error" role="alert">
            <AlertTriangle size={20} />
            <span>Snapshot unavailable</span>
            <small>{failure?.message}</small>
            {(failure?.kind === 'auth' || failure?.kind === 'quota') && (
              <p className="snapshot-hint">
                Hosted map APIs bill per request and refuse requests without a valid key.
                The keyless providers work without an account.
              </p>
            )}
            <button type="button" onClick={render}>Try again</button>
          </div>
        )}

        {status === 'ready' && (
          <>
            <span className="snapshot-site" style={sitePoint} aria-hidden="true">
              <span className="site-pin"><i /></span>
            </span>
            {probePoint && (
              <span className="snapshot-probe" style={probePoint} aria-hidden="true">
                <span className="probe-pin"><i /></span>
              </span>
            )}
            <div className="snapshot-meta">
              <span>{layerLabel}</span>
              <span>z{zoom}</span>
              <span>{SNAPSHOT_WIDTH}×{SNAPSHOT_HEIGHT} @2×</span>
            </div>
          </>
        )}

        {status !== 'ready' && (
          <div className="snapshot-meta is-loading">
            <span>{layerLabel}</span>
          </div>
        )}
      </div>

      <div className="snapshot-tools">
        <div className="snapshot-zooms" role="group" aria-label="Snapshot zoom preset">
          {SNAPSHOT_ZOOM_PRESETS.map((preset) => (
            <button
              type="button"
              key={preset.id}
              className={zoom === preset.zoom ? 'active' : ''}
              onClick={() => onProbe?.({ zoomOnly: true, zoom: preset.zoom })}
              aria-pressed={zoom === preset.zoom}
            >
              {preset.label}
            </button>
          ))}
        </div>
        <button type="button" className="snapshot-download" onClick={download} disabled={status !== 'ready'}>
          Save PNG
        </button>
      </div>
    </div>
  );
}
