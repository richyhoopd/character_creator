// Makes the illustrations in web/public/pictures/art from art-sources.json, and writes who made each one
// into credits.json and which entry shows it into map.json.
//
// Originals live in .superpowers/pictures/art (git-ignored). A local original is used as it is;
// a missing one is downloaded, one at a time, with pauses, obeying Retry-After.
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { fallbackPictures } from '../../web/src/pictures/pictures';
import { type ArtSource, type Credit, jsonPath, MAX_BYTES, pictureFiles, PICTURES_DIR, readArtSources, readJson } from './check';

export const ORIGINALS = fileURLToPath(new URL('../../.superpowers/pictures/art/', import.meta.url));
const SIDE = 512;
const PAUSE_MS = 2500;
const TRIES = 5;
/** A generic name: no person, no address. */
const CLIENT = 'illustration-fetcher/1.0';

// The tone map: dark ground, earth, bone.
const CAVE = [0x17, 0x12, 0x0f];
const EARTH = [0x8a, 0x6c, 0x4c];
const BONE = [0xf2, 0xe6, 0xd3];
/** A picture whose average tone is below this is lifted until it reaches it, so it reads at 48 px. */
const MEAN_FLOOR = 0.4;

/** The square to cut, in pixels, kept inside the picture. */
export function cropBox(width: number, height: number, crop: ArtSource['crop']) {
  const side = Math.max(1, Math.min(Math.round(crop.size * width), width, height));
  const left = Math.min(Math.max(0, Math.round(crop.x * width)), width - side);
  const top = Math.min(Math.max(0, Math.round(crop.y * height)), height - side);
  return { left, top, width: side, height: side };
}

/** How long to wait after a 429 or 503: the full Retry-After time (seconds or a date); only the guess used without a header is capped. */
export function waitAfter(header: string | null, attempt: number, now = Date.now()): number {
  const seconds = header !== null && /^\d+$/.test(header.trim()) ? Number(header) * 1000 : NaN;
  const date = header !== null ? Date.parse(header) - now : NaN;
  const asked = Number.isFinite(seconds) ? seconds : Number.isFinite(date) ? date : null;
  if (asked !== null) return Math.max(asked, PAUSE_MS);
  return Math.min(PAUSE_MS * 2 ** attempt, 120_000);
}

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** The original on disk, downloaded first when it is not there yet. */
export async function original(s: ArtSource, folder = ORIGINALS): Promise<string> {
  const path = join(folder, s.local);
  if (existsSync(path)) return path;
  mkdirSync(folder, { recursive: true });
  for (let attempt = 0; attempt < TRIES; attempt++) {
    await sleep(PAUSE_MS);
    const res = await fetch(s.file, { headers: { 'User-Agent': CLIENT, Accept: 'image/*' } });
    if (res.ok && (res.headers.get('content-type') ?? '').startsWith('image/')) {
      writeFileSync(`${path}.part`, Buffer.from(await res.arrayBuffer()));
      renameSync(`${path}.part`, path);
      console.log(`downloaded ${s.local}`);
      return path;
    }
    if (res.status !== 429 && res.status !== 503) throw new Error(`${s.file}: ${res.status} ${res.headers.get('content-type')}`);
    const wait = waitAfter(res.headers.get('retry-after'), attempt);
    if (wait > 120_000) console.log(`${s.file}: the server asked for ${Math.round(wait / 1000)} s, waiting`);
    await sleep(wait);
  }
  throw new Error(`${s.file}: still busy after ${TRIES} tries`);
}

const mix = (a: number[], b: number[], t: number) => a.map((v, i) => v + (b[i] - v) * t);
const tone = (t: number) => (t < 0.5 ? mix(CAVE, EARTH, t * 2) : mix(EARTH, BONE, (t - 0.5) * 2));

/** Grey levels stretched to the full range, lifted when dark, then run through the tone map. */
export function toneMap(grey: Uint8Array): Buffer {
  const hist = new Array<number>(256).fill(0);
  for (const g of grey) hist[g]++;
  const at = (share: number) => { let sum = 0; for (let i = 0; i < 256; i++) { sum += hist[i]; if (sum >= share * grey.length) return i; } return 255; };
  const low = at(0.01);
  const high = Math.max(at(0.99), low + 1);
  const stretched = Float32Array.from(grey, (g) => Math.min(1, Math.max(0, (g - low) / (high - low))));
  const mean = stretched.reduce((a, b) => a + b, 0) / stretched.length;
  // mean ** gamma = floor, so a dark picture is lifted just enough.
  const gamma = mean < MEAN_FLOOR && mean > 0 ? Math.log(MEAN_FLOOR) / Math.log(mean) : 1;
  const ramp = Array.from({ length: 256 }, (_, i) => tone(i / 255));
  const out = Buffer.alloc(grey.length * 3);
  stretched.forEach((v, i) => {
    const c = ramp[Math.round(v ** gamma * 255)];
    out[i * 3] = c[0]; out[i * 3 + 1] = c[1]; out[i * 3 + 2] = c[2];
  });
  return out;
}

/** The finished illustration: a square of up to 512 px, never enlarged, under the size limit. */
export async function illustrate(path: string, crop: ArtSource['crop']): Promise<Buffer> {
  const upright = await sharp(path).rotate().toBuffer();
  const { width, height } = await sharp(upright).metadata();
  const box = cropBox(width!, height!, crop);
  // Full size at the best quality that fits; a very busy picture is made a little smaller instead of blurrier.
  const first = Math.min(SIDE, box.width);
  for (let side = first; side >= Math.min(first, 256); side = Math.round(side * 0.9)) {
    const { data } = await sharp(upright).extract(box).resize(side, side, { kernel: 'lanczos3' }).greyscale().raw().toBuffer({ resolveWithObject: true });
    const rgb = toneMap(new Uint8Array(data));
    for (let quality = 84; quality >= 56; quality -= 4) {
      const webp = await sharp(rgb, { raw: { width: side, height: side, channels: 3 } }).webp({ quality, effort: 6 }).toBuffer();
      if (webp.length < MAX_BYTES) return webp;
    }
  }
  throw new Error(`${path} does not fit in ${MAX_BYTES} bytes`);
}

const yearOf = (s: ArtSource) => s.dateText ?? (Array.isArray(s.published) ? `${s.published[0]}–${s.published[1]}` : String(s.published));

async function main() {
  const sources = readArtSources();
  const dir = join(PICTURES_DIR, 'art');
  mkdirSync(dir, { recursive: true });
  let bytes = 0;
  for (const s of sources) {
    const webp = await illustrate(await original(s), s.crop);
    writeFileSync(join(dir, `${s.id.slice('art/'.length)}.webp`), webp);
    bytes += webp.length;
  }
  const ids = new Set(sources.map((s) => s.id));
  for (const id of pictureFiles(PICTURES_DIR).filter((p) => p.startsWith('art/') && !ids.has(p))) rmSync(join(PICTURES_DIR, `${id}.webp`), { force: true });

  const map = readJson<Record<string, string>>('map');
  for (const s of sources) for (const e of s.entries) map[e] = s.id;
  writeFileSync(jsonPath('map'), `${JSON.stringify(Object.fromEntries(Object.entries(map).sort(([a], [b]) => (a < b ? -1 : 1))), null, 1)}\n`);

  // Icons that no entry shows any more go, with their credits.
  const used = new Set([...Object.values(map), ...fallbackPictures]);
  for (const id of pictureFiles(PICTURES_DIR).filter((p) => p.startsWith('icons/') && !used.has(p))) rmSync(join(PICTURES_DIR, `${id}.svg`), { force: true });
  const credits = Object.fromEntries(Object.entries(readJson<Record<string, Credit>>('credits')).filter(([id]) => used.has(id) && !id.startsWith('art/')));
  for (const s of sources) credits[s.id] = { title: s.title, author: s.anonymous ? 'Anonymous' : s.artist, year: yearOf(s), source: s.page, licence: s.licence };
  writeFileSync(jsonPath('credits'), `${JSON.stringify(Object.fromEntries(Object.entries(credits).sort(([a], [b]) => (a < b ? -1 : 1))), null, 1)}\n`);
  console.log(`${sources.length} illustrations, ${(bytes / 1024).toFixed(0)} KB in all`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
