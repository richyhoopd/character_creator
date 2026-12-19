import fastifyStatic from '@fastify/static';
import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';
import { buildApp } from './app';
import { DATABASE_URL, PORT } from './config';
import { createDb } from './db/client';

const serveWeb = process.argv.includes('--serve-web');

const db = createDb(DATABASE_URL);
const app = await buildApp({ db });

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

await app.listen({ host: '0.0.0.0', port: PORT });

const lan = Object.values(networkInterfaces())
  .flat()
  .filter((i) => i && i.family === 'IPv4' && !i.internal)
  .map((i) => `http://${i!.address}:${PORT}`);
console.log(`API${serveWeb ? ' + web' : ''} listening on port ${PORT}`);
for (const url of ['http://localhost:' + PORT, ...lan]) console.log(`  ${url}`);

const stop = async () => {
  await app.close();
  await db.$client.end();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
