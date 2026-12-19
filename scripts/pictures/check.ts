import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mapDocuments } from '../../server/import/foundry';
import { readPacks, VENDOR_DIR } from '../../server/import/run';
import { fallbackPictures } from '../../web/src/pictures/pictures';

/** `year` is told for illustrations only: a year, a range such as 1600–1699, or the page's own wording such as "c. 1480–1490". */
export type Credit = { title: string; author: string; year?: string; source: string; licence: string };

/** An illustration must stay under this many bytes. */
export const MAX_BYTES = 60_000;

/** One illustration: where it comes from, what the page says about it, and how it is cropped. */
export type ArtSource = {
  id: string;
  entries: string[];
  page: string;
  file: string;
  local: string;
  title: string;
  artist: string;
  /** The artist's year of death; null only for a work marked `anonymous`. */
  died: number | null;
  anonymous?: boolean;
  /** The year it was published, or the first and last year when only a span is known. */
  published: number | [number, number];
  /** The date as the work's page words it, when that is not a plain year or range ("c. 1480–1490", "18th century"). Shown in Credits. */
  dateText?: string;
  licence: string;
  /** `x` and `size` are fractions of the width, `y` a fraction of the height. */
  crop: { x: number; y: number; size: number };
};

const root = fileURLToPath(new URL('../../', import.meta.url));
export const PICTURES_DIR = join(root, 'web/public/pictures');
export const jsonPath = (name: 'map' | 'credits') => join(root, `web/src/pictures/${name}.json`);
export const SOURCES_PATH = join(root, 'scripts/pictures/art-sources.json');
export const readArtSources = () => JSON.parse(readFileSync(SOURCES_PATH, 'utf8')) as ArtSource[];
export const readJson = <T>(name: 'map' | 'credits') => JSON.parse(readFileSync(jsonPath(name), 'utf8')) as T;

/** Every entry the importer makes from the pinned sources. */
export function importedEntries() {
  const core = readPacks(VENDOR_DIR, 'shadowdark');
  const us = readPacks(VENDOR_DIR, 'unnatural-selection');
  return [
    ...mapDocuments('shadowdark', core, us).contents,
    ...mapDocuments('unnatural-selection', us, core).contents,
  ];
}

const EXTENSIONS = { icons: '.svg', art: '.webp' } as const;

/** The picture ids that have a file. */
export const pictureFiles = (dir: string): string[] =>
  Object.entries(EXTENSIONS).flatMap(([folder, extension]) => {
    const path = join(dir, folder);
    if (!existsSync(path)) return [];
    return readdirSync(path).filter((f) => !f.startsWith('.')).map((f) => `${folder}/${f.endsWith(extension) ? f.slice(0, -extension.length) : f}`);
  });

const complete = (c: Credit | undefined, id: string) =>
  !!c && [c.title, c.author, c.licence].every((v) => typeof v === 'string' && v.trim() !== '')
  && (!id.startsWith('art/') || (c.year ?? '').trim() !== '')
  && /^https:\/\/[^\s/]+\/\S+$/.test(c.source);

const text = (v: unknown) => typeof v === 'string' && v.trim() !== '';
const https = (v: unknown) => typeof v === 'string' && /^https:\/\/[^\s/]+\/\S+$/.test(v);
const year = (v: unknown): v is number => Number.isInteger(v);

/** The last year of a publication date. */
export const latestYear = (published: ArtSource['published']) => (Array.isArray(published) ? Math.max(...published) : published);

/** What is wrong with the illustrations' licences, dates and crops, one line each. */
export function sourceProblems(sources: ArtSource[]): string[] {
  return sources.flatMap((s) => {
    const bad: string[] = [];
    if (![s.title, s.artist, s.local].every(text) || !https(s.page) || !https(s.file)) bad.push('is missing a field, a page or a file link');
    if (!text(s.licence) || !/^public domain|^cc0/i.test(s.licence.trim())) bad.push(`is not public domain or CC0 (${s.licence})`);
    const last = Array.isArray(s.published) ? (s.published.length === 2 && s.published[0] <= s.published[1] ? latestYear(s.published) : NaN)
      : s.published;
    if (s.dateText !== undefined && !text(s.dateText)) bad.push('has an empty date text');
    if (!year(last)) bad.push('has no usable year of publication');
    else if (last >= 1931) bad.push(`was published in ${last}, not before 1931`);
    if (s.died === null) {
      // The one exception: a work marked anonymous, published before 1850.
      if (s.anonymous !== true) bad.push('has no year of death and is not marked anonymous');
      else if (year(last) && last >= 1850) bad.push('is anonymous but was not published before 1850');
    } else if (!year(s.died) || s.died >= 1944) bad.push(`has an artist who died in ${s.died}, not before 1944`);
    const { x, y, size } = s.crop ?? { x: NaN, y: NaN, size: NaN };
    if (!(size > 0 && x >= 0 && y >= 0 && x + size <= 1.0001)) bad.push('has a crop outside the picture');
    return bad.map((b) => `${s.id} ${b}`);
  });
}

const OWN_KINDS = ['class', 'ancestry', 'deity', 'patron'];
const MOST_BACKGROUNDS = 3;

/** What breaks "one each, not shared": classes, ancestries, deities and patrons have a picture to themselves. */
export function sharingProblems(sources: ArtSource[], kindOf: (entryId: string) => string | undefined): string[] {
  const owner = new Map<string, string>();
  return sources.flatMap((s) => {
    const kinds = s.entries.map((e) => kindOf(e));
    const bad: string[] = [];
    if (kinds.some((k) => k === undefined)) bad.push('names an entry that does not exist');
    if (s.entries.length > 1 && kinds.some((k) => OWN_KINDS.includes(k!))) bad.push('is shared by an entry that must have its own');
    if (s.entries.length > MOST_BACKGROUNDS) bad.push(`is shared by more than ${MOST_BACKGROUNDS} entries`);
    for (const e of s.entries) {
      if (owner.has(e)) bad.push(`and ${owner.get(e)} both belong to ${e}`);
      owner.set(e, s.id);
    }
    return bad.map((b) => `${s.id} ${b}`);
  });
}

/** The path game-icons.net draws as a black square behind every icon. */
export const BACKGROUND = /<path d="M0 0h512v512H0z"[^>]*\/>/g;

function svgProblem(svg: string): string | undefined {
  if (/<script|\son\w+\s*=|<foreignObject|<style/i.test(svg)) return 'contains script or style';
  const links = svg.replace('xmlns="http://www.w3.org/2000/svg"', '');
  if (/href|url\(|https?:|<image|<!/i.test(links)) return 'contains a link';
  if (svg.search(BACKGROUND) >= 0 || /<rect/i.test(svg)) return 'has a background rectangle';
  if (!/^<svg [^>]*viewBox="0 0 512 512"[^>]*>.*<path [^>]*d="/s.test(svg)) return 'is not an icon';
  return undefined;
}

/** Everything wrong with the pictures, one line each; empty when all is well. */
export function pictureProblems(entryIds: string[], map: Record<string, string>, credits: Record<string, Credit>, dir: string): string[] {
  const ids = new Set(entryIds);
  const used = new Set([...Object.values(map), ...fallbackPictures]);
  const files = new Set(pictureFiles(dir));
  return [
    ...entryIds.filter((id) => !Object.hasOwn(map, id)).map((id) => `${id} has no picture`),
    ...Object.keys(map).filter((id) => !ids.has(id)).map((id) => `${id} is mapped but is not an entry`),
    ...[...used].filter((p) => !files.has(p)).map((p) => `${p} has no file`),
    ...[...files].filter((p) => !used.has(p)).map((p) => `${p} has a file but is not used`),
    ...Object.keys(credits).filter((p) => !used.has(p)).map((p) => `${p} has a credit but is not used`),
    ...[...files].filter((p) => !complete(credits[p], p)).map((p) => `${p} has no complete credit`),
    ...[...files].filter((p) => p.startsWith('art/') && statSync(join(dir, `${p}.webp`)).size > MAX_BYTES).map((p) => `${p} is over the size limit`),
    ...[...files].filter((p) => p.startsWith('icons/') && existsSync(join(dir, `${p}.svg`))).flatMap((p) => {
      const problem = svgProblem(readFileSync(join(dir, `${p}.svg`), 'utf8'));
      return problem ? [`${p} ${problem}`] : [];
    }),
  ];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const map = readJson<Record<string, string>>('map');
  const entries = importedEntries();
  const kindOf = new Map(entries.map((e) => [e.id, e.kind]));
  const sources = readArtSources();
  const problems = [
    ...pictureProblems(entries.map((e) => e.id), map, readJson('credits'), PICTURES_DIR),
    ...sourceProblems(sources),
    ...sharingProblems(sources, (id) => kindOf.get(id)),
  ];
  for (const p of problems) console.error(p);
  console.log(`${entries.length} entries, ${new Set(Object.values(map)).size} pictures in the map, ${problems.length} problems`);
  if (problems.length) process.exitCode = 1;
}
