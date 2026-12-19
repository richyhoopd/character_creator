import { defineConfig } from 'drizzle-kit';
import { DATABASE_URL } from './server/config';

export default defineConfig({
  dialect: 'postgresql',
  schema: './server/db/schema.ts',
  out: './server/db/migrations',
  dbCredentials: { url: DATABASE_URL },
});
