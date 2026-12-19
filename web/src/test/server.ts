// Test helper only: the API as the screens see it, with content in memory. It checks entries with the same rules as the
// real server, so its messages are the real ones.
import { vi } from 'vitest';
import { validateContent, type Content } from '../../../shared/content';
import { resolveCharacter, type CharacterData } from '../../../shared/engine/build';
import { deriveSheet } from '../../../shared/engine/derive';
import type { Account, ContentEntry, ErrorBody } from '../../../shared/protocol';
import { lookupOver } from '../library/lookup';

export const ME: Account = { id: 'me', name: 'zz-test' };

export const entry = (id: string, name: string, blocks: Partial<Content> = {}): Content =>
  ({ id, kind: 'talent', name, source: 'shadowdark', text: '', tags: [], ...blocks });

export const person = (name: string, over: Partial<CharacterData> = {}): CharacterData => ({
  name, level: 1, xp: 0, gp: 0, sp: 0, cp: 0, abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
  alignment: 'neutral', sources: [], choices: {}, extraSpells: [], hpGains: [6], inventory: [], ...over,
});

type Options = {
  signedIn?: boolean;
  /** Imported content. */
  content?: Content[];
  /** Content made by the account signed in. */
  mine?: Content[];
  characters?: Record<string, CharacterData>;
  players?: Record<string, string>;
};

export function fakeServer({ signedIn = true, content = [], mine = [], characters = {}, players = {} }: Options = {}) {
  const entries = new Map<string, ContentEntry>([
    ...content.map((c): [string, ContentEntry] => [c.id, { content: c, custom: false, mine: false, archived: false }]),
    ...mine.map((c): [string, ContentEntry] => [c.id, { content: { ...c, source: 'custom' }, custom: true, mine: true, archived: false }]),
  ]);
  let account: Account | null = signedIn ? ME : null;
  let made = 0;
  const server = { entries, requests: [] as string[], offline: false, /** A path that gets no answer, while the rest works. */ down: null as string | null, /** Requests that got no answer. */ lost: 0 };
  const fail = (status: number, code: string, message: string, more: Partial<ErrorBody> = {}) =>
    ({ status, body: { error: { code, message }, ...more } });
  const all = () => [...entries.values()].map((e) => e.content);

  const save = (id: string, body: object) => {
    const result = validateContent({ ...body, id, source: 'custom' }, (other) => entries.get(other)?.content);
    if (!result.ok) return fail(422, 'INVALID_CONTENT', 'This content has mistakes', { errors: result.errors });
    const saved: ContentEntry = { content: result.content, custom: true, mine: true, archived: false };
    entries.set(id, saved);
    return { status: 200, body: saved };
  };

  const answer = (method: string, path: string, body: Record<string, string>): { status: number; body?: unknown } => {
    if (path === '/api/auth/register') {
      if (players[body.name!]) return fail(409, 'NAME_TAKEN', `There is already a player called ${body.name}`);
      return { status: 201, body: (account = { id: 'new', name: body.name! }) };
    }
    if (path === '/api/auth/login') {
      if (players[body.name!] !== body.pin) return fail(401, 'WRONG_PIN', 'Name or PIN is wrong');
      return { status: 200, body: (account = { id: 'me', name: body.name! }) };
    }
    if (!account) return fail(401, 'NOT_SIGNED_IN', 'Sign in first');
    if (path === '/api/me') return { status: 200, body: account };
    if (path === '/api/auth/logout') { account = null; return { status: 204 }; }
    if (path === '/api/content' && method === 'GET') return { status: 200, body: [...entries.values()].filter((e) => !e.archived) };
    if (path === '/api/content') { const r = save(`custom:new-${++made}`, body); return r.status === 200 ? { ...r, status: 201 } : r; }
    if (path === '/api/characters') {
      return { status: 200, body: Object.entries(characters).map(([id, c]) => ({ id, name: c.name, level: c.level, xp: c.xp, alignment: c.alignment, sources: [] })) };
    }
    const id = decodeURIComponent(path.split('/').at(-1)!);
    if (path.startsWith('/api/characters/') && characters[id]) {
      const lookup = lookupOver(all());
      return { status: 200, body: { id, character: characters[id], sheet: deriveSheet(characters[id], lookup), pending: resolveCharacter(characters[id], lookup).pending } };
    }
    const found = entries.get(id);
    if (!found) return fail(404, 'NOT_FOUND', 'Not found');
    if (method === 'PUT') return save(id, body);
    if (method === 'DELETE') { entries.set(id, { ...found, archived: true }); return { status: 204 }; }
    return { status: 200, body: found };
  };

  vi.stubGlobal('fetch', async (path: string, init: RequestInit = {}) => {
    if (server.offline || server.down === path) { server.lost++; throw new TypeError('Failed to fetch'); }
    const method = init.method ?? 'GET';
    server.requests.push(`${method} ${path}`);
    const { status, body } = answer(method, path, init.body ? JSON.parse(String(init.body)) : {});
    return new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  });
  return server;
}
