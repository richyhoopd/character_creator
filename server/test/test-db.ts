import { sql } from 'drizzle-orm';
import { TEST_DATABASE_URL } from '../config';
import { createDb, type Db } from '../db/client';

/** Refuses anything that is not the characters_test database. */
export function assertTestDatabaseUrl(url: string) {
  const name = new URL(url).pathname.replace(/^\//, '');
  if (name !== 'characters_test') {
    throw new Error(`Refusing to use database "${name}": tests only run on characters_test`);
  }
}

export function createTestDb(): Db {
  assertTestDatabaseUrl(TEST_DATABASE_URL);
  return createDb(TEST_DATABASE_URL);
}

/** Empties every table in the public schema, after checking the connection really is characters_test. */
export async function truncateAll(db: Db) {
  const current = await db.execute<{ db: string }>(sql`select current_database() as db`);
  if (current.rows[0]?.db !== 'characters_test') {
    throw new Error(`Refusing to truncate "${current.rows[0]?.db}": not characters_test`);
  }
  const tables = await db.execute<{ tablename: string }>(
    sql`select tablename from pg_tables where schemaname = 'public' and tablename <> '__drizzle_migrations'`,
  );
  if (tables.rows.length === 0) return;
  const list = tables.rows.map((r) => `"${r.tablename}"`).join(', ');
  await db.execute(sql.raw(`truncate ${list} restart identity cascade`));
}
