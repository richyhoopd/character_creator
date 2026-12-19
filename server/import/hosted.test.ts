import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { accounts, content } from '../db/schema';
import { createTestDb, truncateAll } from '../test/test-db';
import { exportHosted, loadHosted } from './hosted';
import { runImport, VENDOR_DIR } from './run';

const dir = mkdtempSync(path.join(tmpdir(), 'hosted-'));
const file = path.join(dir, 'hosted-content.json');
const db = createTestDb();
beforeEach(() => truncateAll(db));
afterAll(async () => { rmSync(dir, { recursive: true }); await db.$client.end(); });

describe('the content of the hosted copy', () => {
  it('is loaded again and again without touching what players made', async () => {
    const [owner] = await db.insert(accounts).values({ name: 'Ana', pinHash: 'x' }).returning();
    const hat = { id: 'custom:lucky-hat', kind: 'gear', name: 'Lucky Hat', source: 'custom', tags: [], ownerId: owner!.id, data: { text: 'Mine' } };
    await db.insert(content).values(hat);

    expect(exportHosted(VENDOR_DIR, file)).toBe(816 + 279);
    expect(readFileSync(file, 'utf8')).not.toContain('Lucky Hat');
    await loadHosted(db, file);
    const rows = () => db.select().from(content).orderBy(content.id);
    const first = await rows();
    expect(first).toHaveLength(816 + 279 + 1);
    await db.update(content).set({ name: 'Changed' }).where(eq(content.name, 'Longsword'));
    await loadHosted(db, file);
    expect((await rows()).map(({ id, name, data }) => ({ id, name, data }))).toEqual(first.map(({ id, name, data }) => ({ id, name, data })));
    expect((await rows()).find((r) => r.id === hat.id)).toMatchObject(hat);
  });

  it('never replaces the full texts of a local database', async () => {
    await runImport(db, VENDOR_DIR);
    exportHosted(VENDOR_DIR, file);
    await expect(loadHosted(db, file)).rejects.toThrow('full texts');
  });

  it('is checked again when it is loaded', async () => {
    const [one] = JSON.parse(readFileSync(file, 'utf8'));
    writeFileSync(file, JSON.stringify([{ ...one, text: 'Something out of a book' }]));
    await expect(loadHosted(db, file)).rejects.toThrow('Not allowed');
    expect(await db.$count(content)).toBe(0);
    await expect(loadHosted(db, path.join(dir, 'none.json'))).rejects.toThrow('content:export-hosted');
  });
});

it('only what .railwayignore names is sent', () => {
  const root = path.join(dir, 'tree');
  const sent = [
    '.railwayignore', 'Dockerfile', 'hosted-content.json', 'package-lock.json', 'package.json', 'server/db/migrations/0000_a.sql',
    'server/main.ts', 'shared/content.ts', 'tsconfig.json', 'vite.config.ts', 'web/index.html', 'web/public/art/a.webp', 'web/src/credits.json',
  ];
  const kept = [
    '.env', '.env.local', '.env.example', '.git-old/config', '.superpowers/a.md', '.claude/settings.json', 'CLAUDE.local.md', 'README.md', 'docs/a.md',
    'vendor/foundryvtt-shadowdark/a.json', 'server/vendor/a.json', 'server/.env', 'web/.env.production', 'server/notes.local.md', 'db.dump', 'server/db.dump',
    'server/a.sql.gz', 'dumps/a.sql', 'content.json', 'node_modules/a/index.js', 'web/node_modules/a.js', 'dist/web/index.html', 'test-results/a.png',
    'playwright-report/index.html', 'coverage/a.html', 'npm-debug.log', 'tests/e2e/a.spec.ts', 'scripts/import-content.ts', 'docker-compose.yml',
    'server/app.test.ts', 'web/src/App.test.tsx', 'server/test/api.ts', 'shared/engine/test-content.ts', 'web/.DS_Store',
  ];
  for (const f of [...sent, ...kept]) {
    mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    writeFileSync(path.join(root, f), '');
  }
  copyFileSync(fileURLToPath(new URL('../../.railwayignore', import.meta.url)), path.join(root, '.railwayignore'));
  const git = (...args: string[]) => execFileSync('git', [`--git-dir=${path.join(dir, 'git')}`, `--work-tree=${root}`, ...args], { cwd: root, encoding: 'utf8' });
  git('init', '--quiet');
  expect(git('ls-files', '--others', '--exclude-from=.railwayignore').trim().split('\n').sort()).toEqual([...sent].sort());
});
