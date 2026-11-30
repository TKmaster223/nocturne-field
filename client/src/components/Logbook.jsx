import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Aperture, Camera, Check, Clock, Download, FileImage, FileJson, Focus, MapPin,
  NotebookPen, Plus, Search, Share2, Sparkles, Trash2, TreePine, Upload, X,
} from 'lucide-react';
import { actions, useStore } from '../lib/store.js';
import CameraCapture from './CameraCapture.jsx';
import { buildTelemetryCaption, describeCamera, formatCoordinates, readImageMetadata } from '../lib/exif.js';

const TYPES = [
  { id: 'astro', label: 'Astrophotography', icon: Sparkles },
  { id: 'wildlife', label: 'Wildlife', icon: TreePine },
  { id: 'scout', label: 'Site scout', icon: MapPin },
  { id: 'other', label: 'Field note', icon: NotebookPen },
];

function uid() {
  return globalThis.crypto?.randomUUID?.() ?? `field-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function numberOr(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function formatBytes(bytes) {
  if (!bytes) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function csvCell(value) {
  return `"${String(value ?? '').replace(/"/g, '""')}"`;
}

/** A thumbnail preview of a stored attachment. */
function AttachmentPreview({ attachment }) {
  const url = useMemo(() => {
    if (!attachment.blob || !String(attachment.type || '').startsWith('image/')) return null;
    return URL.createObjectURL(attachment.blob);
  }, [attachment.blob, attachment.type]);

  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url);
  }, [url]);

  if (!url) return <div className="file-icon"><FileImage size={18} /></div>;
  return <div className="thumbnail"><img src={url} alt={attachment.name} /></div>;
}

function EmptyState({ onCreate, onImport }) {
  return (
    <div className="log-empty">
      <div className="log-empty-mark"><NotebookPen size={28} strokeWidth={1.2} /></div>
      <span className="eyebrow">YOUR FIELD ARCHIVE</span>
      <h2>The page is still open.</h2>
      <p>Record the conditions, the frame, and the lesson. Everything stays on this device until you choose to export it.</p>
      <div>
        <button className="btn btn-primary" onClick={onCreate}><Plus size={14} /> New observation</button>
        <button className="btn btn-ghost" onClick={onImport}><Upload size={13} /> Import photos</button>
      </div>
    </div>
  );
}

function EntryCard({ entry, onToast }) {
  const [expanded, setExpanded] = useState(false);
  const type = TYPES.find((item) => item.id === entry.type) ?? TYPES[3];
  const Icon = type.icon;

  const download = () => {
    const attachment = entry.attachments?.[0];
    if (!attachment?.blob) return;
    const url = URL.createObjectURL(attachment.blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = attachment.name || `nocturne-${entry.id}.jpg`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    onToast?.('Original file downloaded without recompression.');
  };

  const share = async () => {
    const attachment = entry.attachments?.[0];
    if (!attachment?.blob) return;
    const file = new File([attachment.blob], attachment.name || 'nocturne-field.jpg', {
      type: attachment.type || 'image/jpeg',
    });
    const caption = buildTelemetryCaption(entry);
    if (navigator.share && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: entry.title, text: caption });
      } catch {
        // A dismissed share sheet is not an application error.
      }
    } else if (navigator.share) {
      try {
        await navigator.share({ title: entry.title, text: caption });
      } catch {
        // The user dismissed the sheet.
      }
    } else {
      download();
    }
  };

  const remove = async () => {
    if (!window.confirm(`Delete "${entry.title}"? This cannot be undone.`)) return;
    await actions.removeLogEntry(entry.id);
    onToast?.('Observation removed from this device.');
  };

  return (
    <article className="log-entry">
      <div className="log-entry-media">
        {entry.attachments?.[0]
          ? <AttachmentPreview attachment={entry.attachments[0]} />
          : <div className="file-icon"><Icon size={20} /></div>}
        <span className="log-type"><Icon size={10} /> {type.label}</span>
        {entry.attachments?.length > 1 && <span className="attachment-count">+{entry.attachments.length - 1}</span>}
      </div>

      <div className="log-entry-body">
        <div className="log-entry-title">
          <div>
            <span>{new Intl.DateTimeFormat(undefined, { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(entry.date))}</span>
            <h3>{entry.title}</h3>
          </div>
          <button className="icon-button" onClick={() => setExpanded((value) => !value)} aria-label="Toggle observation details">
            <X size={14} className={expanded ? 'is-open' : ''} />
          </button>
        </div>

        <div className="log-entry-meta">
          <span><Clock size={10} /> {new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' }).format(new Date(entry.date))}</span>
          {entry.lat != null && <span><MapPin size={10} /> {Number(entry.lat).toFixed(4)}, {Number(entry.lon).toFixed(4)}</span>}
        </div>

        {entry.notes && <p className="log-notes">{entry.notes}</p>}

        <div className="log-exposure-row">
          <span><Clock size={10} /> {entry.shutter}s</span>
          <span><Aperture size={10} /> ƒ/{entry.aperture}</span>
          <span>ISO {entry.iso}</span>
          <span><Focus size={10} /> {entry.focalLength}mm</span>
        </div>

        {expanded && (
          <div className="log-expanded">
            <p>{entry.notes || 'No additional field notes.'}</p>
            <div>
              <button onClick={download} disabled={!entry.attachments?.[0]}><Download size={12} /> Original</button>
              <button onClick={share} disabled={!entry.attachments?.[0]}><Share2 size={12} /> Share</button>
              <button className="is-danger" onClick={remove}><Trash2 size={12} /> Delete</button>
            </div>
          </div>
        )}
      </div>
    </article>
  );
}

export default function Logbook({ onToast }) {
  const location = useStore((s) => s.location);
  const logEntries = useStore((s) => s.logEntries);
  const logFilter = useStore((s) => s.logFilter);
  const logSort = useStore((s) => s.logSort);
  const focalLength = useStore((s) => s.focalLength);
  const aperture = useStore((s) => s.aperture);
  const selectedShutter = useStore((s) => s.selectedShutter);
  const suggestedISO = useStore((s) => s.suggestedISO);

  const [creating, setCreating] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [attachments, setAttachments] = useState([]);
  const importRef = useRef(null);
  const [form, setForm] = useState({
    title: '', type: 'astro', notes: '', shutter: 8, iso: 1600,
    focalLength: 20, aperture: 1.8, lat: 0, lon: 0,
  });

  useEffect(() => {
    actions.loadLogEntries().catch(() => {
      onToast?.('The on-device archive could not be opened.');
    });
    // The archive is read once when the view opens. `onToast` is stable
    // enough in practice and re-reading the archive on every render would be
    // wasteful.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const resetForm = () => {
    setForm({
      title: '', type: 'astro', notes: '', shutter: selectedShutter, iso: suggestedISO,
      focalLength, aperture, lat: location.lat, lon: location.lon,
    });
    setAttachments([]);
  };

  const update = (patch) => setForm((current) => ({ ...current, ...patch }));

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    const result = logEntries.filter((entry) => {
      const matchesType = logFilter === 'all' || entry.type === logFilter;
      const matchesSearch = !term
        || (entry.title || '').toLowerCase().includes(term)
        || (entry.notes || '').toLowerCase().includes(term);
      return matchesType && matchesSearch;
    });
    return result.sort((a, b) => {
      switch (logSort) {
        case 'date-asc': return new Date(a.date) - new Date(b.date);
        case 'name': return (a.title || '').localeCompare(b.title || '');
        default: return new Date(b.date) - new Date(a.date);
      }
    });
  }, [logEntries, logFilter, logSort, search]);

  const addFiles = async (files) => {
    const incoming = Array.from(files || []);
    if (!incoming.length) return;
    const parsed = await Promise.all(incoming.map(async (file) => {
      const { metadata, latitude, longitude } = await readImageMetadata(file);
      const patch = {};
      if (metadata?.ExposureTime != null) patch.shutter = Number(Number(metadata.ExposureTime).toFixed(3));
      if (metadata?.FNumber != null) patch.aperture = metadata.FNumber;
      if (metadata?.ISO != null) patch.iso = metadata.ISO;
      if (metadata?.FocalLength != null) patch.focalLength = metadata.FocalLength;
      if (latitude != null && longitude != null) { patch.lat = latitude; patch.lon = longitude; }
      if (Object.keys(patch).length) update(patch);
      return {
        id: uid(), name: file.name || `field-${Date.now()}.jpg`, type: file.type || 'image/jpeg',
        size: file.size, blob: file, exif: metadata || null,
        camera: describeCamera(metadata),
        coordinates: formatCoordinates(latitude, longitude),
      };
    }));
    setAttachments((current) => [...current, ...parsed]);
    onToast?.(`${parsed.length} file${parsed.length === 1 ? '' : 's'} added. Metadata checked.`);
  };

  const capture = async (blob) => {
    const file = new File([blob], `nocturne-${Date.now()}.jpg`, { type: blob.type || 'image/jpeg' });
    await addFiles([file]);
  };

  const submit = async (event) => {
    event.preventDefault();
    if (!form.title.trim()) {
      onToast?.('Give this observation a short title first.');
      return;
    }
    setSaving(true);
    const entry = {
      id: uid(),
      title: form.title.trim(),
      type: form.type,
      notes: form.notes.trim(),
      date: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      lat: numberOr(form.lat, location.lat),
      lon: numberOr(form.lon, location.lon),
      location: { name: location.name, lat: numberOr(form.lat, location.lat), lon: numberOr(form.lon, location.lon) },
      shutter: numberOr(form.shutter, 1),
      iso: numberOr(form.iso, 400),
      focalLength: numberOr(form.focalLength, 20),
      aperture: numberOr(form.aperture, 1.8),
      attachments,
    };
    try {
      await actions.addLogEntry(entry);
      setCreating(false);
      resetForm();
      onToast?.('Observation saved offline.');
    } catch (error) {
      onToast?.(error.message || 'This observation could not be saved.');
    } finally {
      setSaving(false);
    }
  };

  const exportLogbook = (format) => {
    let data;
    let mime;
    if (format === 'json') {
      data = JSON.stringify({ exported: new Date().toISOString(), entries: logEntries }, null, 2);
      mime = 'application/json';
    } else {
      const headers = ['Title', 'Type', 'Date', 'Latitude', 'Longitude', 'Shutter', 'Aperture', 'ISO', 'Focal length', 'Notes', 'Files'];
      const rows = logEntries.map((entry) => [
        entry.title, entry.type, entry.date, entry.lat, entry.lon, entry.shutter,
        entry.aperture, entry.iso, entry.focalLength, entry.notes,
        entry.attachments?.map((file) => file.name).join('; '),
      ]);
      data = [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
      mime = 'text/csv';
    }
    const url = URL.createObjectURL(new Blob([data], { type: mime }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `nocturne-logbook-${new Date().toISOString().slice(0, 10)}.${format}`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    onToast?.(`${format.toUpperCase()} logbook exported.`);
  };

  return (
    <div className="log-view">
      <section className="view-head">
        <div>
          <span className="eyebrow"><i /> FIELD ARCHIVE / ON THIS DEVICE</span>
          <h1>Remember what <em>the light showed.</em></h1>
          <p>Observations, original frames, and the small details that make the next session better.</p>
        </div>
        <button className="btn btn-primary" onClick={() => { resetForm(); setCreating(true); }}>
          <Plus size={14} /> New observation
        </button>
      </section>

      <section className="panel log-toolbar">
        <div className="log-search">
          <Search size={13} />
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search the field archive…" aria-label="Search observations" />
        </div>
        <div className="log-filters">
          {TYPES.map((type) => (
            <button key={type.id} className={logFilter === type.id ? 'active' : ''} onClick={() => actions.setLogFilter(type.id)}>
              {type.label}
            </button>
          ))}
        </div>
        <div className="log-export">
          <button onClick={() => exportLogbook('csv')} title="Export CSV"><FileJson size={13} /> CSV</button>
          <button onClick={() => exportLogbook('json')} title="Export JSON"><Download size={13} /> JSON</button>
        </div>
      </section>

      {filtered.length === 0 ? (
        <section className="panel">
          <EmptyState
            onCreate={() => { resetForm(); setCreating(true); }}
            onImport={() => importRef.current?.click()}
          />
        </section>
      ) : (
        <div className="log-entry-grid">
          {filtered.map((entry) => <EntryCard key={entry.id} entry={entry} onToast={onToast} />)}
        </div>
      )}

      <input
        ref={importRef}
        className="hidden-input"
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp,image/tiff,.dng,.heic"
        onChange={(event) => { addFiles(event.target.files); event.target.value = ''; }}
      />

      {creating && (
        <div className="modal-backdrop" role="presentation" onClick={() => setCreating(false)}>
          <form className="panel log-form" onSubmit={submit} onClick={(event) => event.stopPropagation()}>
            <div className="modal-head">
              <div><span className="eyebrow">NEW FIELD RECORD</span><h2>Capture the context.</h2></div>
              <button type="button" className="icon-button" onClick={() => setCreating(false)} aria-label="Close observation form"><X size={15} /></button>
            </div>

            <div className="log-form-grid">
              <label className="label input-wide">
                <span>Title</span>
                <input className="input" autoFocus value={form.title} onChange={(event) => update({ title: event.target.value })}
                  placeholder="Cygnus over the northern ridge" required />
              </label>
              <label className="label input-wide">
                <span>Type</span>
                <select className="select" value={form.type} onChange={(event) => update({ type: event.target.value })}>
                  {TYPES.map((type) => <option key={type.id} value={type.id}>{type.label}</option>)}
                </select>
              </label>
              <label className="label">
                <span>Shutter</span>
                <div className="unit-input">
                  <input className="input" type="number" min="0.001" step="0.001" value={form.shutter}
                    onChange={(event) => update({ shutter: event.target.value })} />
                  <i>sec</i>
                </div>
              </label>
              <label className="label">
                <span>Aperture</span>
                <div className="unit-input">
                  <i>ƒ /</i>
                  <input className="input" type="number" min="0.7" max="32" step="0.1" value={form.aperture}
                    onChange={(event) => update({ aperture: event.target.value })} />
                </div>
              </label>
              <label className="label">
                <span>ISO</span>
                <input className="input" type="number" min="25" max="102400" step="1" value={form.iso}
                  onChange={(event) => update({ iso: event.target.value })} />
              </label>
              <label className="label">
                <span>Focal length</span>
                <div className="unit-input">
                  <input className="input" type="number" min="1" max="2000" step="0.1" value={form.focalLength}
                    onChange={(event) => update({ focalLength: event.target.value })} />
                  <i>mm</i>
                </div>
              </label>
              <label className="label">
                <span>Latitude</span>
                <input className="input" type="number" min="-90" max="90" step="0.000001" value={form.lat}
                  onChange={(event) => update({ lat: event.target.value })} />
              </label>
              <label className="label">
                <span>Longitude</span>
                <input className="input" type="number" min="-180" max="180" step="0.000001" value={form.lon}
                  onChange={(event) => update({ lon: event.target.value })} />
              </label>
              <label className="label input-wide">
                <span>Field notes</span>
                <textarea className="textarea" rows="3" value={form.notes} onChange={(event) => update({ notes: event.target.value })}
                  placeholder="Sky clarity, wildlife, foreground, what to try next time…" />
              </label>
            </div>

            <div className="attachments">
              <div className="attachments-head">
                <span>ORIGINAL FILES <small>{attachments.length} attached</small></span>
                <div>
                  <label className="file-button"><Upload size={12} /> Choose files
                    <input type="file" multiple accept="image/jpeg,image/png,image/webp,image/tiff,.dng,.heic"
                      onChange={(event) => { addFiles(event.target.files); event.target.value = ''; }} />
                  </label>
                  <button type="button" className="file-button" onClick={() => setCameraOpen(true)}><Camera size={12} /> Use camera</button>
                </div>
              </div>
              {attachments.length > 0 ? (
                <div className="file-list">
                  {attachments.map((file) => (
                    <div key={file.id}>
                      <FileImage size={14} />
                      <span>{file.name}<small>{formatBytes(file.size)}{file.camera ? ` · ${file.camera}` : ''}</small></span>
                      <button type="button" onClick={() => setAttachments((current) => current.filter((item) => item.id !== file.id))} aria-label={`Remove ${file.name}`}>
                        <X size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <button type="button" className="dropzone" onClick={() => setCameraOpen(true)}>
                  <Camera size={17} />
                  <span>Capture with the camera or import original files</span>
                </button>
              )}
            </div>

            <div className="modal-foot">
              <button type="button" className="btn btn-ghost" onClick={() => setCreating(false)}>Cancel</button>
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? 'Saving offline…' : <><Check size={13} /> Save observation</>}
              </button>
            </div>
          </form>
        </div>
      )}

      {cameraOpen && (
        <CameraCapture
          open={cameraOpen}
          onClose={() => setCameraOpen(false)}
          onCapture={capture}
        />
      )}
    </div>
  );
}
