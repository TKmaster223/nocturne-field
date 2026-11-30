/*
 * Locate any SVG element with a non-finite numeric attribute.
 * Run with: node scripts/find-nan.mjs http://127.0.0.1:5190
 */

import puppeteer from 'puppeteer-core';

const URL = process.argv[2] || 'http://127.0.0.1:5190';
const CHROME = process.env.CHROME_PATH
  || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 960 });
  await page.goto(URL, { waitUntil: 'networkidle2', timeout: 45000 });
  await new Promise((resolve) => setTimeout(resolve, 1200));

  const scan = async (label) => {
    const bad = await page.evaluate(() => {
      const out = [];
      for (const node of document.querySelectorAll('svg *')) {
        for (const attribute of node.attributes) {
          const value = Number(attribute.value);
          if (attribute.value !== '' && Number.isNaN(value) && /^-?[\d.e+-]+$/i.test(attribute.value)) {
            out.push({
              tag: node.tagName,
              attribute: attribute.name,
              value: attribute.value,
              parent: node.parentElement?.className?.baseVal ?? node.parentElement?.getAttribute('class') ?? '',
            });
          }
        }
      }
      return out;
    });
    console.log(label, JSON.stringify(bad, null, 2));
  };

  await scan('sky:');

  await page.evaluate(() => {
    [...document.querySelectorAll('.side-nav button')]
      .find((b) => b.textContent.includes('LP Map'))?.click();
  });
  await new Promise((resolve) => setTimeout(resolve, 2000));
  await scan('map:');

  await page.evaluate(() => {
    [...document.querySelectorAll('.mode-switch button')]
      .find((b) => b.textContent.includes('Schematic'))?.click();
  });
  await new Promise((resolve) => setTimeout(resolve, 600));
  await scan('schematic:');

  // Dump the actual ring values.
  const rings = await page.evaluate(() => [...document.querySelectorAll('.schematic-svg circle')].map((c) => ({
    cx: c.getAttribute('cx'), cy: c.getAttribute('cy'), r: c.getAttribute('r'),
  })));
  console.log('schematic rings:', JSON.stringify(rings));

  const gauge = await page.evaluate(() => [...document.querySelectorAll('.gauge circle')].map((c) => ({
    cx: c.getAttribute('cx'), cy: c.getAttribute('cy'), r: c.getAttribute('r'),
  })));
  console.log('gauge circles:', JSON.stringify(gauge));
} finally {
  await browser.close();
}
