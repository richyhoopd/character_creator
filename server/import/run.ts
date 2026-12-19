import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isNull, sql } from 'drizzle-orm';
import { validateContent, type Content } from '../../shared/content';
import type { Db } from '../db/client';
import { content } from '../db/schema';
import { mapDocuments, type FoundryDoc, type Source, type Warning } from './foundry';

export const VENDOR_DIR = fileURLToPath(new URL('../../vendor', import.meta.url));

const SKIPPED_PACKS = /pregen|monster|macro|document|quickstart|journal/;
const ROWS_PER_INSERT = 200;

export type ImportReport = { total: number; counts: Record<Source, Record<string, number>>; warnings: Warning[] };

/** Every document of one source, except the packs the app has no use for. */
export function readPacks(vendorDir: string, source: Source): FoundryDoc[] {
  const packs = path.join(vendorDir, `foundryvtt-${source}`, 'data', 'packs');
  if (!existsSync(packs)) throw new Error(`${packs} is missing. Run npm run content:fetch first`);
  return readdirSync(packs).filter((dir) => dir.endsWith('.db') && !SKIPPED_PACKS.test(dir)).sort().flatMap((dir) =>
    readdirSync(path.join(packs, dir)).filter((file) => file.endsWith('.json')).sort().map((file) => ({
      ...JSON.parse(readFileSync(path.join(packs, dir, file), 'utf8')),
      pack: dir.slice(0, -'.db'.length),
    })));
}

const countKinds = (contents: { kind: string }[]) => {
  const counts: Record<string, number> = {};
  for (const { kind } of contents) counts[kind] = (counts[kind] ?? 0) + 1;
  return counts;
};

/** Everything of both sources, as the app stores it. */
export function readSources(vendorDir: string): ImportReport & { contents: Content[] } {
  const coreDocs = readPacks(vendorDir, 'shadowdark');
  const usDocs = readPacks(vendorDir, 'unnatural-selection');
  const core = mapDocuments('shadowdark', coreDocs, usDocs);
  const us = mapDocuments('unnatural-selection', usDocs, coreDocs);
  const contents = [...core.contents, ...us.contents];
  return {
    contents,
    total: contents.length,
    counts: { shadowdark: countKinds(core.contents), 'unnatural-selection': countKinds(us.contents) },
    warnings: [...core.warnings, ...us.warnings],
  };
}

/** Writes all of it, or nothing if any entry is invalid. Content made at the table is never touched. */
export async function saveContents(db: Db, contents: Content[]): Promise<void> {
  const byId = new Map(contents.map((c) => [c.id, c]));
  const problems = contents.flatMap((c) => {
    const result = validateContent(c, (id) => byId.get(id));
    return result.ok ? [] : result.errors.map((e) => `${c.id} (${c.name}) ${e.path}: ${e.message}`);
  });
  if (problems.length) throw new Error(`Nothing was imported. Invalid entries:\n${problems.join('\n')}`);

  await db.transaction(async (tx) => {
    for (let i = 0; i < contents.length; i += ROWS_PER_INSERT) {
      const rows = contents.slice(i, i + ROWS_PER_INSERT)
        .map((c) => ({ id: c.id, kind: c.kind, name: c.name, source: c.source, tags: c.tags, data: c }));
      await tx.insert(content).values(rows).onConflictDoUpdate({
        target: content.id,
        set: {
          kind: sql`excluded.kind`, name: sql`excluded.name`, source: sql`excluded.source`,
          tags: sql`excluded.tags`, data: sql`excluded.data`,
        },
        setWhere: isNull(content.ownerId),
      });
    }
  });
}

export async function runImport(db: Db, vendorDir: string): Promise<ImportReport> {
  const { contents, ...report } = readSources(vendorDir);
  await saveContents(db, contents);
  return report;
}
