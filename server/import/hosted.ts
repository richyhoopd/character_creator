// The file with the stripped content: written on this computer, loaded by the hosted copy at every start.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { and, inArray, isNull, notInArray, sql } from 'drizzle-orm';
import { SEE_BOOK } from '../../shared/content';
import type { Db } from '../db/client';
import { content } from '../db/schema';
import { readSources, saveContents } from './run';
import { checkHosted, stripContents } from './strip';

export const HOSTED_FILE = fileURLToPath(new URL('../../hosted-content.json', import.meta.url));

/** Reads the fetched sources, never the database: what players made or wrote cannot get into the file. */
export function exportHosted(vendorDir: string, file: string): number {
  const contents = stripContents(readSources(vendorDir).contents);
  writeFileSync(file, `${JSON.stringify(contents)}\n`);
  return contents.length;
}

/** Safe to repeat. Only rows of imported content that nobody owns are written. */
export async function loadHosted(db: Db, file: string): Promise<number> {
  if (!existsSync(file)) throw new Error(`${file} is missing. Run npm run content:export-hosted before uploading`);
  const contents = checkHosted(JSON.parse(readFileSync(file, 'utf8')));
  const [full] = await db.select({ id: content.id }).from(content).where(and(
    isNull(content.ownerId), inArray(content.source, ['shadowdark', 'unnatural-selection']),
    notInArray(sql`${content.data}->>'text'`, ['', SEE_BOOK]),
  )).limit(1);
  if (full) throw new Error('This database has the full texts of the books. Nothing was loaded: the hosted content would replace them');
  await saveContents(db, contents);
  return contents.length;
}
