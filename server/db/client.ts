import { drizzle } from 'drizzle-orm/node-postgres';
import * as schema from './schema';

export function createDb(url: string) {
  const db = drizzle(url, { schema });
  // A connection the database closes while it is idle is replaced by the pool. Without this it would stop the app.
  db.$client.on('error', (error) => console.error(`A database connection was lost: ${error.message}`));
  return db;
}

export type Db = ReturnType<typeof createDb>;
/** The database or a transaction on it. */
export type Queryable = Omit<Db, '$client'>;
