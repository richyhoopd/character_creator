import fastifyStatic from '@fastify/static';
import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { networkInterfaces } from 'node:os';
import { setTimeout as setTimeoutAsync } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { buildApp } from './app';
import { BEHIND_PROXY, DATABASE_URL, HOST, PORT } from './config';
import { createDb } from './db/client';
import { migrateDb } from './db/migrate';
import { HOSTED_FILE, loadHosted } from './import/hosted';

// `--hosted`: everything a start on a server needs: migrate, load the content file, serve. See "Put it online" in README.md.
const hosted = process.argv.includes('--hosted');
const serveWeb = hosted || process.argv.includes('--serve-web');
if (hosted && !process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');

const db = createDb(DATABASE_URL);
let app: FastifyInstance | undefined;

let stopping = false;
const stop = async () => {
  if (stopping) return;
  stopping = true;
  // Something that never ends must not keep the old server alive.
  setTimeout(() => process.exit(1), 10_000).unref();
  await app?.close();
  await db.$client.end();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

/** On a server the database may still be starting. */
async function databaseReady() {
  for (let tries = 1; ; tries++) {
    try {
      return await db.execute(sql`select 1`);
    } catch (error) {
      if (tries === 15) throw new Error('The database does not answer', { cause: (error as Error).cause });
      await setTimeoutAsync(2000);
    }
  }
}

if (hosted) {
  await databaseReady();
  await migrateDb(db);
  console.log(`${await loadHosted(db, HOSTED_FILE)} content entries loaded`);
}

app = await buildApp({ db, behindProxy: BEHIND_PROXY });

if (serveWeb) {
  const root = fileURLToPath(new URL('../dist/web', import.meta.url));
  await app.register(fastifyStatic, { root });
  // Single-page app: any other GET outside /api and /socket.io gets index.html.
  app.setNotFoundHandler((req, reply) => {
    if (req.method === 'GET' && !req.url.startsWith('/api') && !req.url.startsWith('/socket.io')) {
      return reply.sendFile('index.html');
    }
    return reply.code(404).send({ error: 'not found' });
  });
}

await app.listen({ host: HOST, port: PORT });

console.log(`API${serveWeb ? ' + web' : ''} listening on port ${PORT}`);
const lan = hosted ? [] : Object.values(networkInterfaces())
  .flat()
  .filter((i) => i && i.family === 'IPv4' && !i.internal)
  .map((i) => `http://${i!.address}:${PORT}`);
for (const url of hosted ? [] : ['http://localhost:' + PORT, ...lan]) console.log(`  ${url}`);
