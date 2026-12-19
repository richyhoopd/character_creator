// Copies the icons named in map.json from a clone of https://github.com/game-icons/icons
// into web/public/pictures/icons, and writes who made each one into credits.json.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fallbackPictures } from '../../web/src/pictures/pictures';
import { BACKGROUND, jsonPath, pictureFiles, PICTURES_DIR, readJson, type Credit } from './check';

const REPO = 'https://github.com/game-icons/icons';
const COMMIT = '82d948812bfe3f269ef8f731dcdb07b08160edc4';
const FILL = '#f2e6d3'; // bone

const clone = fileURLToPath(new URL('../../.superpowers/pictures/game-icons/', import.meta.url));
const head = execFileSync('git', ['-C', clone, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
if (head !== COMMIT) throw new Error(`${clone} is at ${head}, expected ${COMMIT}`);

// "- Lorc, http://lorcblog.blogspot.com" or "- Zeromancer - CC0"
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const FOLDER_OF: Record<string, string> = { lucas: 'lucasms' };
const authors = new Map<string, { author: string; licence: string }>();
for (const line of readFileSync(join(clone, 'license.txt'), 'utf8').split('\n')) {
  const m = /^- ([^,]+?)(?:,.*?)?( - CC0)?\s*$/.exec(line);
  if (m) authors.set(FOLDER_OF[slug(m[1])] ?? slug(m[1]), { author: m[1], licence: m[2] ? 'CC0 1.0' : 'CC BY 3.0' });
}

// Some names exist more than once: the two authors who drew most of the set come first.
const FIRST = ['lorc', 'delapouite'];
const rank = (folder: string) => (FIRST.includes(folder) ? FIRST.indexOf(folder) : FIRST.length);
const folders = readdirSync(clone, { withFileTypes: true })
  .filter((d) => d.isDirectory() && authors.has(slug(d.name))).map((d) => d.name)
  .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
const folderOf = new Map<string, string>();
for (const folder of folders) {
  for (const file of readdirSync(join(clone, folder))) {
    const name = file.replace(/\.svg$/, '');
    if (name !== file && !folderOf.has(name)) folderOf.set(name, folder);
  }
}

const used = new Set([...Object.values(readJson<Record<string, string>>('map')), ...fallbackPictures]);
const wanted = [...used].filter((p) => p.startsWith('icons/')).map((p) => p.slice('icons/'.length)).sort();
const missing = wanted.filter((name) => !folderOf.has(name));
if (missing.length) throw new Error(`Not in the icon set: ${missing.join(', ')}`);

mkdirSync(join(PICTURES_DIR, 'icons'), { recursive: true });
const credits = Object.fromEntries(Object.entries(readJson<Record<string, Credit>>('credits')).filter(([id]) => !id.startsWith('icons/')));
for (const name of wanted) {
  const folder = folderOf.get(name)!;
  const svg = readFileSync(join(clone, folder, `${name}.svg`), 'utf8')
    .replace(BACKGROUND, '')
    .replace(/ (fill|stroke|style)="[^"]*"/g, '')
    .replace('<svg ', `<svg fill="${FILL}" `);
  writeFileSync(join(PICTURES_DIR, 'icons', `${name}.svg`), `${svg.trim()}\n`);
  credits[`icons/${name}`] = {
    title: name.replaceAll('-', ' ').replace(/^./, (c) => c.toUpperCase()),
    author: authors.get(slug(folder))!.author,
    source: `${REPO}/blob/${COMMIT}/${folder}/${name}.svg`,
    licence: authors.get(slug(folder))!.licence,
  };
}
for (const id of pictureFiles(PICTURES_DIR).filter((p) => p.startsWith('icons/') && !used.has(p))) {
  rmSync(join(PICTURES_DIR, `${id}.svg`), { force: true });
}
const sorted = Object.fromEntries(Object.entries(credits).sort(([a], [b]) => (a < b ? -1 : 1)));
writeFileSync(jsonPath('credits'), `${JSON.stringify(sorted, null, 1)}\n`);
console.log(`${wanted.length} icons written`);
