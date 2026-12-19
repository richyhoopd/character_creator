import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mapDocuments } from '../../server/import/foundry';
import { readPacks, VENDOR_DIR } from '../../server/import/run';
import { fallbackPictures } from '../../web/src/pictures/pictures';

export type Credit = { title: string; author: string; source: string; licence: string };

const root = fileURLToPath(new URL('../../', import.meta.url));
export const PICTURES_DIR = join(root, 'web/public/pictures');
export const jsonPath = (name: 'map' | 'credits') => join(root, `web/src/pictures/${name}.json`);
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

const complete = (c: Credit | undefined) =>
  !!c && [c.title, c.author, c.licence].every((v) => typeof v === 'string' && v.trim() !== '')
  && /^https:\/\/[^\s/]+\/\S+$/.test(c.source);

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
    ...[...files].filter((p) => !complete(credits[p])).map((p) => `${p} has no complete credit`),
    ...[...files].filter((p) => p.startsWith('icons/') && existsSync(join(dir, `${p}.svg`))).flatMap((p) => {
      const problem = svgProblem(readFileSync(join(dir, `${p}.svg`), 'utf8'));
      return problem ? [`${p} ${problem}`] : [];
    }),
  ];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const map = readJson<Record<string, string>>('map');
  const entries = importedEntries();
  const problems = pictureProblems(entries.map((e) => e.id), map, readJson('credits'), PICTURES_DIR);
  for (const p of problems) console.error(p);
  console.log(`${entries.length} entries, ${new Set(Object.values(map)).size} pictures in the map, ${problems.length} problems`);
  if (problems.length) process.exitCode = 1;
}
