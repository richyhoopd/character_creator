// Renders every entry with its picture at 48 and 96 pixels, name and kind below, 60 to a sheet,
// into .superpowers/pictures/sheets (git-ignored), to look at before shipping.
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { pictureFor } from '../../web/src/pictures/pictures';
import { importedEntries, PICTURES_DIR } from './check';

// --big shows each entry at 48 and 256 pixels instead of 48 and 96, into sheets-256.
const big = process.argv.includes('--big');
const PER_SHEET = big ? 20 : 60;
const SHOWN = big ? 256 : 96;
const COLUMNS = big ? 5 : 10;
const out = fileURLToPath(new URL(big ? '../../.superpowers/pictures/sheets-256/' : '../../.superpowers/pictures/sheets/', import.meta.url));
// Kinds to render, or all of them: npm run pictures:sheets -- spell weapon
const only = process.argv.slice(2).filter((a) => !a.startsWith('--'));

const escape = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
function dataUrl(id: string) {
  const [type, extension] = id.startsWith('art/') ? ['image/webp', 'webp'] : ['image/svg+xml', 'svg'];
  return `data:${type};base64,${readFileSync(join(PICTURES_DIR, `${id}.${extension}`)).toString('base64')}`;
}

const byKind = new Map<string, ReturnType<typeof importedEntries>>();
for (const e of importedEntries().sort((a, b) => a.name.localeCompare(b.name))) {
  if (!only.length || only.includes(e.kind)) byKind.set(e.kind, [...(byKind.get(e.kind) ?? []), e]);
}
// CHROMIUM names a browser to use when `npx playwright install chromium` has not been run.
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
try {
  const page = await browser.newPage({ viewport: { width: 1640, height: 100 } });
  if (!only.length) rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  for (const [kind, entries] of [...byKind].sort(([a], [b]) => a.localeCompare(b))) {
    for (let start = 0; start < entries.length; start += PER_SHEET) {
      const cells = entries.slice(start, start + PER_SHEET).map((e) => {
        const id = pictureFor(e);
        const src = dataUrl(id);
        return `<figure><img src="${src}" width="48" height="48"><img src="${src}" width="${SHOWN}" height="${SHOWN}">
          <figcaption>${escape(e.name)}<small>${escape(e.kind)} · ${escape(id)}</small></figcaption></figure>`;
      });
      await page.setContent(`<style>
        body { margin: 0; padding: 12px; background: #17120f; color: #f2e6d3; font: 14px/1.25 system-ui;
               display: grid; grid-template-columns: repeat(${COLUMNS}, 1fr); gap: 8px; }
        figure { margin: 0; padding: 6px; background: #231b16; text-align: center; overflow-wrap: anywhere; }
        img { object-fit: cover; vertical-align: bottom; } small { display: block; color: #bda98f; font-size: 11px; }
      </style>${cells.join('')}`, { waitUntil: 'load' });
      const path = join(out, `${kind}-${start / PER_SHEET + 1}.png`);
      await page.screenshot({ path, fullPage: true });
      console.log(path);
    }
  }
} finally {
  await browser.close();
}
