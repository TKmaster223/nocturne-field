/*
 * Nocturne Field — browser smoke test.
 *
 * Drives a headless Chrome through every tab and records any console error,
 * page error, or failed request. Run it against a live dev server:
 *
 *   node scripts/smoke.mjs http://127.0.0.1:5190
 */

import puppeteer from 'puppeteer-core';

const URL = process.argv[2] || 'http://127.0.0.1:5190';
const CHROME = process.env.CHROME_PATH
  || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const problems = [];
const notes = [];

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--window-size=1440,960'],
});

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 960, deviceScaleFactor: 1 });

  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(`console.error: ${message.text()}`);
  });
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
  page.on('requestfailed', (request) => {
    const url = request.url();
    // Third-party map tiles and the weather API are allowed to fail in a
    // sandbox; everything the application itself owns must not.
    if (url.includes('127.0.0.1') || url.includes('localhost')) {
      problems.push(`requestfailed: ${url} ${request.failure()?.errorText}`);
    }
  });

  await page.goto(URL, { waitUntil: 'networkidle2', timeout: 45000 });
  await new Promise((resolve) => setTimeout(resolve, 1200));

  /* ---- The shell ---- */

  const title = await page.title();
  notes.push(`title: ${title}`);

  const tabs = await page.$$eval('.side-nav button', (nodes) => nodes.map((n) => n.textContent.trim()));
  notes.push(`desktop tabs: ${tabs.join(' | ')}`);
  if (tabs.length !== 5) problems.push(`expected 5 desktop tabs, found ${tabs.length}`);

  const ribbon = await page.$$eval('.telemetry-ribbon strong', (nodes) => nodes.map((n) => n.textContent.trim()));
  notes.push(`telemetry ribbon: ${ribbon.join(' | ')}`);
  if (ribbon.length !== 6) problems.push(`expected 6 ribbon figures, found ${ribbon.length}`);

  /* ---- The sky console ---- */

  const npfText = await page.$eval('.exposure-result strong', (n) => n.textContent.trim());
  notes.push(`NPF limit: ${npfText}s`);
  if (!Number.isFinite(Number(npfText))) problems.push(`NPF limit is not a number: ${npfText}`);

  const compare = await page.$$eval('.rule-row strong', (nodes) => nodes.map((n) => n.textContent.trim()));
  notes.push(`rule comparison: ${compare.join(' vs ')}`);
  if (compare.length !== 2) problems.push(`expected 2 rule rows, found ${compare.length}`);

  const gaugeZones = await page.$$eval('.gauge-legend span', (nodes) => nodes.map((n) => n.textContent.trim()));
  notes.push(`gauge legend: ${gaugeZones.join(' | ')}`);
  for (const zone of ['Safe', 'Sweet', 'Marginal', 'Danger']) {
    if (!gaugeZones.some((entry) => entry.includes(zone))) {
      problems.push(`gauge legend is missing the ${zone} zone`);
    }
  }

  const canvasPixels = await page.$eval('.simulator-canvas', (canvas) => {
    const context = canvas.getContext('2d');
    const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
    const colours = new Set();
    for (let i = 0; i < data.length; i += 4 * 97) {
      colours.add(`${data[i]},${data[i + 1]},${data[i + 2]}`);
    }
    return colours.size;
  });
  notes.push(`sky simulator distinct colours: ${canvasPixels}`);
  if (canvasPixels < 12) problems.push(`the sky simulator looks blank (${canvasPixels} colours)`);

  // The shutter scrubber must move the drift figure and the risk caption.
  const before = await page.evaluate(() => ({
    drift: document.querySelector('.gauge-readout strong')?.textContent,
    risk: document.querySelector('.risk-pill')?.textContent,
  }));

  await page.$eval('#shutter-scrubber', (input) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, '30');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await new Promise((resolve) => setTimeout(resolve, 400));

  const after = await page.evaluate(() => ({
    drift: document.querySelector('.gauge-readout strong')?.textContent,
    risk: document.querySelector('.risk-pill')?.textContent,
  }));
  notes.push(`scrubber 30s: drift ${before.drift} -> ${after.drift}, risk "${before.risk}" -> "${after.risk}"`);
  if (before.drift === after.drift) problems.push('the scrubber did not change the drift figure');
  if (before.risk === after.risk) problems.push('the scrubber did not change the risk caption');

  /* ---- The map ---- */

  await page.evaluate(() => {
    const buttons = [...document.querySelectorAll('.side-nav button')];
    buttons.find((b) => b.textContent.includes('LP Map'))?.click();
  });
  await new Promise((resolve) => setTimeout(resolve, 2500));

  const leafletReady = await page.evaluate(() => Boolean(document.querySelector('.leaflet-container')));
  notes.push(`leaflet container: ${leafletReady}`);
  if (!leafletReady) problems.push('the live map did not initialise');

  const rings = await page.$$eval('.ring-label', (nodes) => nodes.map((n) => n.textContent.trim()));
  notes.push(`bortle rings: ${rings.join(' | ')}`);
  for (const km of ['5 KM', '15 KM', '35 KM', '70 KM']) {
    if (!rings.includes(km)) problems.push(`the ${km} ring is missing`);
  }

  // The three map surfaces must all be selectable.
  const modes = await page.$$eval('.mode-switch button', (nodes) => nodes.map((n) => n.textContent.trim()));
  notes.push(`map modes: ${modes.join(' | ')}`);
  if (modes.length !== 3) problems.push(`expected 3 map modes, found ${modes.length}`);

  await page.evaluate(() => {
    [...document.querySelectorAll('.mode-switch button')]
      .find((b) => b.textContent.includes('Snapshot'))?.click();
  });

  // The snapshot compositor downloads its tiles asynchronously, so the
  // frame is polled until it reports that it is no longer loading.
  const snapshot = await page.evaluate(async () => {
    const deadline = performance.now() + 25000;
    let result = { present: false };
    while (performance.now() < deadline) {
      const canvas = document.querySelector('.snapshot-canvas');
      if (canvas) {
        const context = canvas.getContext('2d');
        const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
        const colours = new Set();
        for (let i = 0; i < data.length; i += 4 * 97) {
          colours.add(`${data[i]},${data[i + 1]},${data[i + 2]}`);
        }
        const loading = Boolean(document.querySelector('.snapshot-overlay:not(.is-error)'));
        const error = Boolean(document.querySelector('.snapshot-overlay.is-error'));
        result = {
          present: true,
          colours: colours.size,
          width: canvas.width,
          height: canvas.height,
          loading,
          error,
        };
        if (!loading && !error) break;
      }
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
    return result;
  });
  notes.push(`snapshot: ${snapshot.width}x${snapshot.height}, ${snapshot.colours} colours`);
  if (!snapshot.present) problems.push('the snapshot canvas is missing');
  if (snapshot.width !== 1280 || snapshot.height !== 840) {
    problems.push(`the snapshot canvas should be 1280x840, found ${snapshot.width}x${snapshot.height}`);
  }
  if (snapshot.error) problems.push('the snapshot surface reported an error');
  if (snapshot.colours < 8) {
    problems.push(`the snapshot looks blank (${snapshot.colours} colours)`);
  }

  await page.evaluate(() => {
    [...document.querySelectorAll('.mode-switch button')]
      .find((b) => b.textContent.includes('Schematic'))?.click();
  });
  await new Promise((resolve) => setTimeout(resolve, 600));

  const schematic = await page.evaluate(() => Boolean(document.querySelector('.map-schematic')));
  notes.push(`schematic surface: ${schematic}`);
  if (!schematic) problems.push('the schematic surface is missing');

  /* ---- The timers ---- */

  await page.evaluate(() => {
    [...document.querySelectorAll('.side-nav button')]
      .find((b) => b.textContent.includes('Timers'))?.click();
  });
  await new Promise((resolve) => setTimeout(resolve, 900));

  const countdown = await page.$$eval('.feature-countdown strong', (nodes) => nodes.map((n) => n.textContent.trim()));
  notes.push(`apophis countdown: ${countdown.join(' ')}`);
  if (countdown.length !== 4) problems.push(`expected 4 countdown figures, found ${countdown.length}`);

  const eventCount = await page.$$eval('.event-card', (nodes) => nodes.length);
  notes.push(`event cards: ${eventCount}`);
  if (eventCount < 10) problems.push(`expected at least 10 eclipse events, found ${eventCount}`);

  /* ---- The logbook ---- */

  await page.evaluate(() => {
    [...document.querySelectorAll('.side-nav button')]
      .find((b) => b.textContent.includes('Logbook'))?.click();
  });
  await new Promise((resolve) => setTimeout(resolve, 900));

  const logEmpty = await page.evaluate(() => Boolean(document.querySelector('.log-empty')));
  notes.push(`logbook empty state: ${logEmpty}`);
  if (!logEmpty) problems.push('the logbook empty state is missing');

  const exportButtons = await page.$$eval('.log-export button', (nodes) => nodes.map((n) => n.textContent.trim()));
  notes.push(`logbook exports: ${exportButtons.join(' | ')}`);
  for (const format of ['CSV', 'JSON']) {
    if (!exportButtons.some((entry) => entry.includes(format))) {
      problems.push(`the logbook ${format} export is missing`);
    }
  }

  /* ---- The optics reference ---- */

  await page.evaluate(() => {
    [...document.querySelectorAll('.side-nav button')]
      .find((b) => b.textContent.includes('Optics'))?.click();
  });
  await new Promise((resolve) => setTimeout(resolve, 900));

  const sensorRows = await page.$$eval('.data-table tbody tr', (nodes) => nodes.length);
  notes.push(`sensor table rows: ${sensorRows}`);
  if (sensorRows < 10) problems.push(`expected at least 10 sensor rows, found ${sensorRows}`);

  const lensLoad = await page.evaluate(() => {
    const tabs = [...document.querySelectorAll('.optics-tabs button')];
    tabs.find((b) => b.textContent.includes('Lenses'))?.click();
    return true;
  });
  await new Promise((resolve) => setTimeout(resolve, 500));
  const lensRows = await page.$$eval('.data-table tbody tr', (nodes) => nodes.length);
  notes.push(`lens table rows: ${lensRows}`);
  if (!lensLoad || lensRows < 5) problems.push(`expected at least 5 lens rows, found ${lensRows}`);

  /* ---- The red light toggle ---- */

  await page.evaluate(() => {
    [...document.querySelectorAll('.side-nav button')]
      .find((b) => b.textContent.includes('Sky'))?.click();
  });
  await new Promise((resolve) => setTimeout(resolve, 500));

  await page.click('.red-toggle');
  await new Promise((resolve) => setTimeout(resolve, 400));

  const redTheme = await page.evaluate(() => document.documentElement.dataset.theme);
  notes.push(`red light theme: ${redTheme}`);
  if (redTheme !== 'red') problems.push(`the red light toggle did not apply the theme (${redTheme})`);

  const persisted = await page.evaluate(() => {
    const raw = localStorage.getItem('nocturne-field.state.v1');
    return raw ? JSON.parse(raw).redLight : null;
  });
  notes.push(`red light persisted: ${persisted}`);
  if (persisted !== true) problems.push('the red light setting was not persisted');

  await page.click('.red-toggle');
  await new Promise((resolve) => setTimeout(resolve, 300));

  /* ---- The mobile layout ---- */

  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await new Promise((resolve) => setTimeout(resolve, 700));

  const mobileNav = await page.evaluate(() => {
    const nav = document.querySelector('.mobile-nav');
    if (!nav) return null;
    const style = getComputedStyle(nav);
    return {
      display: style.display,
      tabs: [...nav.querySelectorAll('button')].map((b) => b.textContent.trim()),
      sideRailHidden: getComputedStyle(document.querySelector('.side-rail')).display === 'none',
    };
  });
  notes.push(`mobile nav: ${JSON.stringify(mobileNav)}`);
  if (!mobileNav || mobileNav.display === 'none') problems.push('the mobile bottom nav is not visible');
  if (mobileNav?.tabs.length !== 5) problems.push(`expected 5 mobile tabs, found ${mobileNav?.tabs.length}`);
  if (!mobileNav?.sideRailHidden) problems.push('the desktop side rail is still visible on a phone');

  await page.setViewport({ width: 1440, height: 960, deviceScaleFactor: 1 });
} finally {
  await browser.close();
}

console.log('--- observations ---');
for (const note of notes) console.log(' ', note);

if (problems.length) {
  console.log('\n--- problems ---');
  for (const problem of problems) console.log(' !', problem);
  process.exitCode = 1;
} else {
  console.log('\nNo problems found.');
}
