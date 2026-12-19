// Test helper: one person's browser, talking to the app without a network.
import type { FastifyInstance } from 'fastify';
import type { Content } from '../../shared/content';
import type { Db } from '../db/client';
import { content } from '../db/schema';

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export function browser(app: FastifyInstance) {
  let cookie: string | undefined;
  const send = async (method: Method, url: string, payload?: unknown) => {
    const res = await app.inject({
      method,
      url,
      headers: { ...(cookie && { cookie }), ...(payload !== undefined && { 'content-type': 'application/json' }) },
      ...(payload !== undefined && { payload: JSON.stringify(payload) }),
    });
    const set = res.headers['set-cookie'];
    if (typeof set === 'string') cookie = set.split(';')[0];
    return { status: res.statusCode, body: res.body ? res.json() : undefined, headers: res.headers };
  };
  return {
    get: (url: string) => send('GET', url),
    post: (url: string, payload: unknown = {}) => send('POST', url, payload),
    put: (url: string, payload: unknown) => send('PUT', url, payload),
    patch: (url: string, payload: unknown) => send('PATCH', url, payload),
    del: (url: string) => send('DELETE', url),
    cookie: () => cookie,
  };
}
export type Browser = ReturnType<typeof browser>;

export async function signedIn(app: FastifyInstance, name: string): Promise<Browser> {
  const b = browser(app);
  const res = await b.post('/api/auth/register', { name, pin: '123456' });
  if (res.status !== 201) throw new Error(`Could not register ${name}: ${JSON.stringify(res.body)}`);
  return b;
}

/** Stores content as the import does: nobody owns it. */
export async function storeImported(db: Db, contents: Content[]) {
  await db.insert(content).values(contents.map((c) => ({ id: c.id, kind: c.kind, name: c.name, source: c.source, tags: c.tags, data: c })));
}
