// The app for the browser tests: built files and API on one port, over an emptied characters_test with the real library.
// Started by playwright.config.ts, which passes the database and the port.
import { VENDOR_DIR, runImport } from '../../server/import/run';
import { DATABASE_URL } from '../../server/config';
import { createDb } from '../../server/db/client';
import { migrateDb } from '../../server/db/migrate';
import { assertTestDatabaseUrl, truncateAll } from '../../server/test/test-db';

assertTestDatabaseUrl(DATABASE_URL);

const db = createDb(DATABASE_URL);
await migrateDb(db);
await truncateAll(db);
await runImport(db, VENDOR_DIR);
await db.$client.end();

process.argv.push('--serve-web');
await import('../../server/main');
