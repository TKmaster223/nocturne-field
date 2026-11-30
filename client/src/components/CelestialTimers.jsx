import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownToLine, CalendarDays, Clock3, Eclipse, Globe2, Moon, Orbit, Sparkles, Sun,
} from 'lucide-react';

/**
 * Celestial events worth planning a trip around.
 *
 * Times are the greatest eclipse for solar events and the maximum for lunar
 * events. Apophis uses the published close approach time.
 */
const EVENTS = [
  {
    id: 'apophis',
    kind: 'encounter',
    type: 'EARTH FLYBY',
    title: '99942 Apophis',
    date: '2029-04-13T21:46:00Z',
    visibility: 'Europe, Africa and western Asia',
    duration: 'Naked-eye encounter',
    description: 'A mountain of ancient stone passes roughly 31,600 km above Earth, closer than geostationary satellites.',
    guidance: 'Scout a clear southern horizon and begin 90 minutes before closest approach. Use short exposures; Apophis moves quickly against the stars.',
    featured: true,
  },
  {
    id: '2027-solar-annular',
    kind: 'solar',
    type: 'ANNULAR SOLAR',
    title: 'Ring over two continents',
    date: '2027-02-06T16:00:00Z',
    visibility: 'South America, Atlantic, West Africa',
    duration: 'Up to 7m 51s annularity',
    guidance: 'Use a certified solar filter for every phase. Annularity never permits unfiltered viewing.',
  },
  {
    id: '2027-lunar-feb',
    kind: 'lunar',
    type: 'PENUMBRAL LUNAR',
    title: 'A subtle lunar shading',
    date: '2027-02-20T23:13:00Z',
    visibility: 'Americas, Europe, Africa, Asia',
    duration: 'Penumbral eclipse',
    guidance: 'A fast lens is unnecessary. Bracket around 1/125s at f/8 and adapt as the shading develops.',
  },
  {
    id: '2027-lunar-jul',
    kind: 'lunar',
    type: 'PENUMBRAL LUNAR',
    title: 'July penumbral eclipse',
    date: '2027-07-18T16:03:00Z',
    visibility: 'Africa, Asia, Australia',
    duration: 'Penumbral eclipse',
    guidance: 'Penumbral shading is faint. A sequence at fixed settings makes the change easier to compare.',
  },
  {
    id: '2027-solar-total',
    kind: 'solar',
    type: 'TOTAL SOLAR',
    title: 'The great North African eclipse',
    date: '2027-08-02T10:07:49Z',
    visibility: 'Spain, North Africa, Middle East',
    duration: 'Up to 6m 23s totality',
    guidance: 'Scout the centreline early. Filters stay on until totality and return immediately as the diamond ring appears.',
  },
  {
    id: '2027-lunar-aug',
    kind: 'lunar',
    type: 'PENUMBRAL LUNAR',
    title: 'Pacific lunar passage',
    date: '2027-08-17T07:14:00Z',
    visibility: 'Pacific, Americas',
    duration: 'Penumbral eclipse',
    guidance: 'Use a stable telephoto setup and keep exposure fixed throughout the observing sequence.',
  },
  {
    id: '2028-lunar-jan',
    kind: 'lunar',
    type: 'PARTIAL LUNAR',
    title: 'A shallow partial eclipse',
    date: '2028-01-12T04:13:00Z',
    visibility: 'Americas, Europe, Africa',
    duration: 'Shallow umbral passage',
    guidance: 'Expose for the uneclipsed limb, then preserve that baseline for comparison.',
  },
  {
    id: '2028-solar-jan',
    kind: 'solar',
    type: 'ANNULAR SOLAR',
    title: 'Atlantic ring of fire',
    date: '2028-01-26T15:08:58Z',
    visibility: 'South America, Atlantic, Iberia',
    duration: 'Up to 10m 27s annularity',
    guidance: 'A long, careful annular sequence rewards a tracking mount and a certified solar filter.',
  },
  {
    id: '2028-lunar-jul',
    kind: 'lunar',
    type: 'PARTIAL LUNAR',
    title: 'July partial lunar eclipse',
    date: '2028-07-06T18:20:00Z',
    visibility: 'Europe, Africa, Asia, Australia',
    duration: 'Partial eclipse',
    guidance: 'Bracket as the umbral boundary advances. Avoid clipping the bright lunar limb.',
  },
  {
    id: '2028-solar-total',
    kind: 'solar',
    type: 'TOTAL SOLAR',
    title: 'Totality over Australia',
    date: '2028-07-22T02:55:00Z',
    visibility: 'Australia, New Zealand',
    duration: 'Up to 5m 10s totality',
    guidance: 'Rehearse filter removal and camera changes. Plan a wide corona frame alongside close-ups.',
  },
  {
    id: '2028-lunar-total',
    kind: 'lunar',
    type: 'TOTAL LUNAR',
    title: 'The New Year blood moon',
    date: '2028-12-31T16:52:00Z',
    visibility: 'Europe, Africa, Asia, Australia',
    duration: '1h 12m totality',
    guidance: 'During totality begin near ISO 800, 1–2s at f/5.6 and adjust to your lens and sky.',
  },
  {
    id: '2029-solar-jan',
    kind: 'solar',
    type: 'PARTIAL SOLAR',
    title: 'January partial solar eclipse',
    date: '2029-01-14T17:13:00Z',
    visibility: 'North and Central America',
    duration: 'Maximum magnitude 0.87',
    guidance: 'Certified solar filtration is mandatory for viewing and imaging every phase.',
  },
  {
    id: '2029-solar-jun',
    kind: 'solar',
    type: 'PARTIAL SOLAR',
    title: 'High-latitude solar eclipse',
    date: '2029-06-12T04:05:00Z',
    visibility: 'Arctic, Scandinavia, Northern Asia',
    duration: 'Partial eclipse',
    guidance: 'Check local sunrise geometry and keep a certified solar filter mounted throughout.',
  },
  {
    id: '2029-lunar-total-jun',
    kind: 'lunar',
    type: 'TOTAL LUNAR',
    title: 'A central total lunar eclipse',
    date: '2029-06-26T03:22:00Z',
    visibility: 'Americas, Europe, Africa, Middle East',
    duration: '1h 42m totality',
    guidance: 'The Moon passes centrally through the umbra and may become especially dark. Plan a broad exposure bracket.',
  },
  {
    id: '2029-solar-jul',
    kind: 'solar',
    type: 'PARTIAL SOLAR',
    title: 'Southern winter eclipse',
    date: '2029-07-11T15:36:00Z',
    visibility: 'Southern Chile and Argentina',
    duration: 'Partial eclipse',
    guidance: 'Use a tracked, filtered telephoto setup and confirm the local visible magnitude.',
  },
  {
    id: '2029-solar-dec',
    kind: 'solar',
    type: 'PARTIAL SOLAR',
    title: 'December southern eclipse',
    date: '2029-12-05T15:03:00Z',
    visibility: 'Southern South America, Antarctica',
    duration: 'Maximum magnitude 0.89',
    guidance: 'Keep solar filtration in place for the entire event and verify local contact times.',
  },
  {
    id: '2029-lunar-total-dec',
    kind: 'lunar',
    type: 'TOTAL LUNAR',
    title: 'The final blood moon',
    date: '2029-12-20T22:42:00Z',
    visibility: 'Americas, Europe, Africa, Asia',
    duration: '54m totality',
    guidance: 'Capture an unmoved sequence from first umbral contact through the end of totality.',
  },
].map((event) => ({ ...event, timestamp: Date.parse(event.date) }));

function downloadCalendar(event) {
  const start = new Date(event.timestamp);
  const end = new Date(event.timestamp + 60 * 60000);
  const stamp = (date) => date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const escape = (text) => String(text).replace(/([,;\\])/g, '\\$1').replace(/\n/g, '\\n');
  const ics = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Nocturne Field//Celestial Events//EN',
    'BEGIN:VEVENT', `UID:${event.id}@nocturne.field`, `DTSTAMP:${stamp(new Date())}`,
    `DTSTART:${stamp(start)}`, `DTEND:${stamp(end)}`, `SUMMARY:${escape(event.title)}`,
    `DESCRIPTION:${escape(`${event.type}. Greatest event at the start time. ${event.guidance}`)}`,
    `LOCATION:${escape(event.visibility)}`, 'END:VEVENT', 'END:VCALENDAR',
  ].join('\r\n');
  const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${event.id}.ics`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function countdown(timestamp, now) {
  const difference = Math.max(0, timestamp - now);
  return {
    days: Math.floor(difference / 86400000),
    hours: Math.floor(difference / 3600000) % 24,
    minutes: Math.floor(difference / 60000) % 60,
    seconds: Math.floor(difference / 1000) % 60,
  };
}

/** An SVG illustration of the Earth and the asteroid's path. */
function OrbitArtwork() {
  return (
    <svg className="orbit-art" viewBox="0 0 440 300" fill="none" aria-hidden="true">
      <defs>
        <radialGradient id="earthGlow">
          <stop stopColor="#a9c2b4" stopOpacity=".28" />
          <stop offset="1" stopColor="#76958d" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="earth" x1="175" y1="90" x2="260" y2="220" gradientUnits="userSpaceOnUse">
          <stop stopColor="#a3b9aa" />
          <stop offset=".5" stopColor="#334d49" />
          <stop offset="1" stopColor="#0c181b" />
        </linearGradient>
      </defs>
      <circle cx="218" cy="151" r="126" fill="url(#earthGlow)" />
      <ellipse cx="218" cy="151" rx="188" ry="66" transform="rotate(-24 218 151)" stroke="currentColor" strokeOpacity=".17" strokeDasharray="3 5" />
      <ellipse cx="218" cy="151" rx="140" ry="46" transform="rotate(-24 218 151)" stroke="currentColor" strokeOpacity=".12" />
      <path d="M31 234C142 230 288 157 398 52" stroke="var(--accent)" strokeOpacity=".55" strokeDasharray="3 5" />
      <circle cx="218" cy="151" r="55" fill="url(#earth)" stroke="#b6c9b8" strokeOpacity=".35" />
      <path d="m190 111 15 8 5 13-12 11-3 18-12 7-8-17-9-8 7-20 17-12Zm56 18 15 5 14 23-7 14-9-8-7 13-10-9-4-21 8-17Zm-18 56 19-1 4 15-16 8-11-9 4-13Z" fill="#b5c5a5" fillOpacity=".28" />
      <circle cx="359" cy="88" r="7" fill="var(--accent)" />
      <circle cx="359" cy="88" r="16" stroke="var(--accent)" strokeOpacity=".35" />
      <path d="M359 66v-9M359 119v-9M337 88h-9M390 88h-9" stroke="var(--accent)" strokeOpacity=".5" />
      <text x="331" y="51" fill="var(--accent)" fontSize="8" letterSpacing="1.5">APOPHIS</text>
      <text x="174" y="225" fill="currentColor" fillOpacity=".45" fontSize="8" letterSpacing="2">EARTH</text>
    </svg>
  );
}

export default function CelestialTimers({ onToast }) {
  const [now, setNow] = useState(() => Date.now());
  const [filter, setFilter] = useState('all');
  const [timeZone, setTimeZone] = useState('local');

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const featured = EVENTS.find((event) => event.id === 'apophis');
  const featureTime = countdown(featured.timestamp, now);

  const filtered = useMemo(() => EVENTS
    .filter((event) => event.timestamp > now - 86400000 && !event.featured)
    .filter((event) => filter === 'all' || event.kind === filter)
    .sort((a, b) => a.timestamp - b.timestamp), [now, filter]);

  const dateFormat = (event) => new Intl.DateTimeFormat(timeZone === 'utc' ? 'en-GB' : undefined, {
    month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit',
    timeZone: timeZone === 'utc' ? 'UTC' : undefined,
  }).format(new Date(event.timestamp));

  const saveEvent = (event) => {
    downloadCalendar(event);
    onToast?.(`Calendar reminder exported for ${event.title}.`);
  };

  return (
    <div className="timers-view">
      <section className="view-head">
        <div>
          <span className="eyebrow"><i /> CELESTIAL CALENDAR / 2027—2029</span>
          <h1>Worth looking <em>up for.</em></h1>
          <p>Quiet countdowns to rare alignments, with field notes for when the moment arrives.</p>
        </div>
        <div className="timezone-switch" role="group" aria-label="Event time display">
          <button className={timeZone === 'local' ? 'active' : ''} onClick={() => setTimeZone('local')}>Local</button>
          <button className={timeZone === 'utc' ? 'active' : ''} onClick={() => setTimeZone('utc')}>UTC</button>
        </div>
      </section>

      <section className="panel apophis-feature">
        <div className="apophis-copy">
          <span className="event-label"><Orbit size={13} /> ONCE-IN-A-LIFETIME ENCOUNTER</span>
          <h2>Apophis.<br /><em>Closer than satellites.</em></h2>
          <p>On April 13, 2029, a mountain of ancient stone slips silently between Earth and its most distant satellites.</p>
          <div className="feature-countdown" aria-label="Countdown to closest approach">
            {[['DAYS', featureTime.days], ['HRS', featureTime.hours], ['MIN', featureTime.minutes], ['SEC', featureTime.seconds]].map(([label, value]) => (
              <div key={label}><strong>{String(value).padStart(2, '0')}</strong><span>{label}</span></div>
            ))}
          </div>
          <div className="feature-meta">
            <span><Globe2 size={12} /> 31,600 km above Earth</span>
            <span><Sparkles size={12} /> Naked-eye potential</span>
          </div>
          <button className="btn btn-primary" onClick={() => saveEvent(featured)}>
            <CalendarDays size={14} /> Export encounter reminder <ArrowDownToLine size={13} />
          </button>
        </div>
        <div className="apophis-visual">
          <OrbitArtwork />
          <div className="orbit-caption"><span>13 APR 2029</span><strong>21:46 UTC</strong></div>
        </div>
      </section>

      <div className="event-toolbar">
        <div><h2>Upcoming alignments</h2><span>{filtered.length} field events</span></div>
        <div className="filter-tabs" role="group" aria-label="Filter events">
          {[['all', 'All events'], ['solar', 'Solar'], ['lunar', 'Lunar']].map(([id, label]) => (
            <button key={id} className={filter === id ? 'active' : ''} onClick={() => setFilter(id)}>{label}</button>
          ))}
        </div>
      </div>

      <div className="event-grid">
        {filtered.map((event) => {
          const remaining = countdown(event.timestamp, now);
          const Icon = event.kind === 'solar' ? Sun : event.kind === 'lunar' ? Moon : Eclipse;
          return (
            <article className="panel event-card" key={event.id}>
              <div className="event-card-top">
                <span className={`event-icon is-${event.kind}`}><Icon size={18} strokeWidth={1.4} /></span>
                <span>{event.type}</span>
                <button className="icon-button" onClick={() => saveEvent(event)} aria-label={`Export ${event.title} calendar reminder`}>
                  <ArrowDownToLine size={14} />
                </button>
              </div>
              <h3>{event.title}</h3>
              <div className="event-date">
                <CalendarDays size={12} />{dateFormat(event)}<small>{timeZone === 'utc' ? 'UTC' : 'LOCAL'}</small>
              </div>
              <div className="event-countdown">
                <Clock3 size={13} /><strong>{remaining.days}</strong> days <strong>{String(remaining.hours).padStart(2, '0')}</strong> hrs <strong>{String(remaining.minutes).padStart(2, '0')}</strong> min
              </div>
              <p className="event-visibility"><Globe2 size={12} />{event.visibility}</p>
              <p className="event-duration">{event.duration}</p>
              <details className="event-notes">
                <summary>Field guidance</summary>
                <p>{event.guidance}</p>
                <small>Greatest event: {new Date(event.timestamp).toISOString().slice(0, 16).replace('T', ' ')} UTC. Check local visibility and contact times before travelling.</small>
              </details>
            </article>
          );
        })}
      </div>

      <p className="data-note">Event anchors use published NASA eclipse predictions and JPL-based Apophis ephemeris data. Local weather, horizon and contact times still determine visibility.</p>
    </div>
  );
}
