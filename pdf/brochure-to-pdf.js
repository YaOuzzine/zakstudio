#!/usr/bin/env node
/**
 * brochure-to-pdf.js
 *
 * Renders HTML brochures to pixel-perfect A4-landscape PDFs using headless Chromium.
 *
 * Usage:
 *   node brochure-to-pdf.js                      # builds both default brochures
 *   node brochure-to-pdf.js ../Brochure.html     # builds a specific file
 *   node brochure-to-pdf.js file1.html file2.html
 */

import { chromium } from 'playwright';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import fs from 'node:fs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');

// Default set — run from the `pdf/` folder with `npm run build`
const defaults = [
  path.join(projectRoot, 'Brochure.html'),
  path.join(projectRoot, 'Brochure AR.html'),
];

const inputs = process.argv.slice(2).length
  ? process.argv.slice(2).map((p) => path.resolve(p))
  : defaults;

async function renderOne(browser, inputPath) {
  if (!fs.existsSync(inputPath)) {
    console.error(`  ✗ not found: ${inputPath}`);
    return;
  }

  const outPath = inputPath.replace(/\.html?$/i, '.pdf');
  const name = path.basename(inputPath);

  const ctx = await browser.newContext({
    viewport: { width: 1123, height: 794 }, // A4 landscape @ 96dpi
    deviceScaleFactor: 2,
  });
  const page = await ctx.newPage();

  page.on('pageerror', (err) => console.error(`  ! page error in ${name}:`, err.message));

  await page.goto(pathToFileURL(inputPath).href, { waitUntil: 'networkidle' });

  // Make sure webfonts have actually finished loading before we capture
  await page.evaluate(() => document.fonts && document.fonts.ready);

  // Force print media so @media print rules apply (pgLabel hidden, fold hidden, etc.)
  await page.emulateMedia({ media: 'print' });

  await page.pdf({
    path: outPath,
    format: 'A4',
    landscape: true,
    printBackground: true,
    preferCSSPageSize: true,
    margin: { top: 0, right: 0, bottom: 0, left: 0 },
  });

  await ctx.close();
  console.log(`  ✓ ${path.basename(outPath)}`);
}

(async () => {
  console.log('Launching Chromium…');
  const browser = await chromium.launch();
  console.log(`Rendering ${inputs.length} file(s):`);
  for (const input of inputs) {
    await renderOne(browser, input);
  }
  await browser.close();
  console.log('Done.');
})();
