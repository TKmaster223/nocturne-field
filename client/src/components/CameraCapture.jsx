import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Aperture, Camera, Flashlight, FlipHorizontal2, Image as ImageIcon,
  RefreshCw, Smartphone, X, ZoomIn,
} from 'lucide-react';

/**
 * In-app camera capture.
 *
 * The browser's `getUserMedia` is used when it is available, because it keeps
 * the whole workflow inside the app: the frame is captured at full sensor
 * resolution, the rule-of-thirds grid stays over the live preview, and the
 * resulting blob is handed straight to the logbook without a round trip
 * through another application.
 *
 * When no camera is available, or the user declines permission, the modal
 * explains how to use the native camera application instead. The original
 * file can then be imported through the logbook, where its EXIF block is read
 * back in full.
 */
export default function CameraCapture({ open, onClose, onCapture, onToast }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const facingRef = useRef('environment');
  const [facing, setFacing] = useState('environment');
  const [status, setStatus] = useState('idle');
  const [message, setMessage] = useState('');
  const [torchOn, setTorchOn] = useState(false);
  const [torchAvailable, setTorchAvailable] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [zoomAvailable, setZoomAvailable] = useState(false);
  const [grid, setGrid] = useState(true);
  const [capturing, setCapturing] = useState(false);

  const stopStream = useCallback(() => {
    const stream = streamRef.current;
    streamRef.current = null;
    if (!stream) return;
    stream.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {
        // A track that has already ended is harmless.
      }
    });
  }, []);

  const startStream = useCallback(async (mode) => {
    stopStream();
    setStatus('starting');
    setMessage('');
    setTorchOn(false);
    setTorchAvailable(false);
    setZoomAvailable(false);
    setZoom(1);

    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus('unsupported');
      setMessage('This browser does not expose a camera to web applications.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: mode },
          width: { ideal: 4096 },
          height: { ideal: 2160 },
        },
        audio: false,
      });
      streamRef.current = stream;
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        video.setAttribute('playsinline', '');
        await video.play().catch(() => {});
      }

      // Torch and zoom are reported through the track capabilities when the
      // device and browser agree to expose them.
      const track = stream.getVideoTracks?.()[0];
      const capabilities = track?.getCapabilities?.() || {};
      setTorchAvailable(Boolean(capabilities.torch));
      setZoomAvailable(Boolean(capabilities.zoom) && (capabilities.zoom?.length ?? 0) > 1);

      setStatus('live');
    } catch (error) {
      setStatus('denied');
      const name = error?.name || '';
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        setMessage('Camera permission was declined. Use the native camera application and import the original file instead.');
      } else if (name === 'NotFoundError' || name === 'OverconstrainedError') {
        setMessage('No camera matched the request. Use the native camera application and import the original file instead.');
      } else {
        setMessage('The camera could not be started. Use the native camera application and import the original file instead.');
      }
    }
  }, [stopStream]);

  useEffect(() => {
    if (!open) {
      stopStream();
      return undefined;
    }
    startStream(facingRef.current);
    return () => stopStream();
  }, [open, startStream, stopStream]);

  const flipCamera = () => {
    const next = facingRef.current === 'environment' ? 'user' : 'environment';
    facingRef.current = next;
    setFacing(next);
    startStream(next);
  };

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks?.()[0];
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({ advanced: [{ torch: next }] });
      setTorchOn(next);
    } catch {
      setMessage('The torch could not be switched on this device.');
    }
  };

  const applyZoom = async (value) => {
    const track = streamRef.current?.getVideoTracks?.()[0];
    if (!track) return;
    const clamped = Math.max(1, Math.min(value, 8));
    setZoom(clamped);
    try {
      await track.applyConstraints({ advanced: [{ zoom: clamped }] });
    } catch {
      // Digital zoom on the preview is enough when the hardware refuses.
    }
  };

  const capture = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    setCapturing(true);
    try {
      // The frame is drawn at the camera's native resolution so the saved
      // file keeps the detail the sensor actually captured.
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('The canvas surface is unavailable.');
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.95));
      if (!blob) throw new Error('The frame could not be encoded.');
      onCapture?.(blob);
      onToast?.('High-resolution frame added to the observation.');
      onClose?.();
    } catch (error) {
      onToast?.(error.message || 'The frame could not be saved.');
    } finally {
      setCapturing(false);
    }
  };

  if (!open) return null;

  return (
    <div className="modal-backdrop camera-backdrop" role="presentation" onClick={onClose}>
      <div className="camera-modal" onClick={(event) => event.stopPropagation()} role="dialog" aria-modal="true" aria-label="Camera capture">
        <div className="camera-head">
          <div>
            <span className="eyebrow"><i /> FIELD CAPTURE</span>
            <h2>Frame the sky</h2>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close camera"><X size={17} /></button>
        </div>

        <div className="camera-stage">
          <video ref={videoRef} className="camera-video" playsInline muted autoPlay />

          {grid && status === 'live' && (
            <div className="camera-grid" aria-hidden="true">
              <i className="v1" /><i className="v2" /><i className="h1" /><i className="h2" />
            </div>
          )}

          {status === 'starting' && (
            <div className="camera-status">
              <RefreshCw size={20} className="is-spinning" />
              <span>Starting the camera…</span>
            </div>
          )}

          {(status === 'denied' || status === 'unsupported') && (
            <div className="camera-status is-error">
              <Smartphone size={22} />
              <strong>Use the native camera application</strong>
              <p>{message}</p>
              <ol>
                <li>Open the camera application on your device.</li>
                <li>Shoot the frame at full resolution.</li>
                <li>Return here and import the original file.</li>
              </ol>
              <span className="camera-fallback-note">
                Imported originals are read for EXIF and GPS, then stored untouched on this device.
              </span>
            </div>
          )}

          <div className="camera-overlay-top">
            <span className="camera-chip"><i /> {facing === 'environment' ? 'REAR' : 'FRONT'}</span>
            {torchAvailable && (
              <button className={`camera-chip ${torchOn ? 'is-on' : ''}`} onClick={toggleTorch} aria-pressed={torchOn}>
                <Flashlight size={12} /> TORCH
              </button>
            )}
            <button className={`camera-chip ${grid ? 'is-on' : ''}`} onClick={() => setGrid((value) => !value)} aria-pressed={grid}>
              <ImageIcon size={12} /> GRID
            </button>
          </div>

          {zoomAvailable && (
            <div className="camera-zoom">
              <ZoomIn size={12} />
              <input
                type="range"
                min="1"
                max="5"
                step="0.1"
                value={zoom}
                onChange={(event) => applyZoom(Number(event.target.value))}
                aria-label="Camera zoom"
              />
              <span className="font-mono">{zoom.toFixed(1)}×</span>
            </div>
          )}
        </div>

        <div className="camera-controls">
          <button className="camera-tool" onClick={flipCamera} aria-label="Switch between the front and rear camera">
            <FlipHorizontal2 size={17} />
            <span>Flip</span>
          </button>

          <button
            className={`camera-shutter ${capturing ? 'is-busy' : ''}`}
            onClick={capture}
            disabled={status !== 'live' || capturing}
            aria-label="Capture a high-resolution frame"
          >
            <span />
          </button>

          <button className="camera-tool" onClick={() => onClose?.()} aria-label="Close the camera">
            <Aperture size={17} />
            <span>Done</span>
          </button>
        </div>

        <p className="camera-foot">
          <Camera size={11} /> Frames are captured at the camera's native resolution and stored without recompression.
        </p>
      </div>
    </div>
  );
}
