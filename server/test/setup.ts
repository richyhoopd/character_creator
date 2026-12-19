import { beforeAll } from 'vitest';
import { createTestDb, truncateAll } from './test-db';

// Runs at the start of every server test file (files run one at a time).
beforeAll(async () => {
  const db = createTestDb();
  await truncateAll(db);
  await db.$client.end();
});
