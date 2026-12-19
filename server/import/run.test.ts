import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { content } from '../db/schema';
import { createTestDb } from '../test/test-db';
import { readPacks, runImport, VENDOR_DIR, type ImportReport } from './run';

describe('runImport', () => {
  const db = createTestDb();
  const custom = {
    id: 'custom:lucky-hat', kind: 'gear', name: 'Lucky Hat', source: 'custom', tags: ['hat'],
    data: { id: 'custom:lucky-hat', note: 'mine' },
  };
  let first: ImportReport;

  beforeAll(async () => {
    await db.insert(content).values(custom);
    first = await runImport(db, VENDOR_DIR);
  });
  afterAll(async () => { await db.$client.end(); });

  it('writes every entry of both sources', async () => {
    expect(first.total).toBe(816 + 279);
    expect(await db.$count(content)).toBe(first.total + 1);
    expect(first.warnings.length).toBeGreaterThan(0);
  });

  it('stores the content in data and repeats the columns used for searching', async () => {
    const [row] = await db.select().from(content).where(eq(content.name, 'Longsword'));
    expect(row).toMatchObject({ kind: 'weapon', source: 'shadowdark', ownerId: null, archived: false });
    expect(row.data).toMatchObject({ id: row.id, name: 'Longsword', item: { costCp: 900 } });
  });

  it('a second run repairs changed rows, adds none and leaves custom content alone', async () => {
    await db.update(content).set({ name: 'Changed' }).where(eq(content.name, 'Longsword'));
    const second = await runImport(db, VENDOR_DIR);
    expect(second).toEqual(first);
    expect(await db.$count(content)).toBe(first.total + 1);
    expect(await db.$count(content, eq(content.name, 'Longsword'))).toBe(1);
    const [row] = await db.select().from(content).where(eq(content.id, custom.id));
    expect(row).toMatchObject(custom);
  });

  it('writes nothing when one entry is invalid', async () => {
    const vendor = mkdtempSync(path.join(tmpdir(), 'vendor-'));
    const property = (id: string, name: string) =>
      JSON.stringify({ _id: id, _key: `!items!${id}`, type: 'Property', name, system: { description: '' } });
    for (const source of ['shadowdark', 'unnatural-selection']) {
      const pack = path.join(vendor, `foundryvtt-${source}`, 'data/packs/properties.db');
      mkdirSync(pack, { recursive: true });
      writeFileSync(path.join(pack, 'good.json'), property('aaaaaaaaaaaaaaaa', 'Good'));
      writeFileSync(path.join(pack, 'bad.json'), property('bbbbbbbbbbbbbbbb', ''));
    }
    const before = await db.$count(content);
    await expect(runImport(db, vendor)).rejects.toThrow('shadowdark:bbbbbbbbbbbbbbbb');
    expect(await db.$count(content)).toBe(before);
    rmSync(vendor, { recursive: true });
  });
});

describe('readPacks', () => {
  it('says what to run when vendor/ is missing', () => {
    const empty = mkdtempSync(path.join(tmpdir(), 'no-vendor-'));
    expect(() => readPacks(empty, 'shadowdark')).toThrow('Run npm run content:fetch first');
    rmSync(empty, { recursive: true });
  });
});
