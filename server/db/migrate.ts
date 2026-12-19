import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { fileURLToPath } from 'node:url';
import { DATABASE_URL } from '../config';
import { createDb, type Db } from './client';

export const migrationsFolder = fileURLToPath(new URL('./migrations', import.meta.url));

export async function migrateDb(db: Db) {
  await migrate(db, { migrationsFolder });
}

// `npm run db:migrate`
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const db = createDb(DATABASE_URL);
  await migrateDb(db);
  await db.$client.end();
  console.log('migrations applied');
}
