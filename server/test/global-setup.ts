import { migrateDb } from '../db/migrate';
import { createTestDb } from './test-db';

// Runs once per `npm test`: brings characters_test up to the latest migration.
export default async function setup() {
  const db = createTestDb();
  await migrateDb(db);
  await db.$client.end();
}
