// Test helper only: the API as the screens see it, with content in memory. It checks entries with the same rules as the
// real server, so its messages are the real ones.
import { vi } from 'vitest';
import { validateContent, validateUnfinished, type Content } from '../../../shared/content';
import { resolveCharacter, type CharacterData, type OwnedItem } from '../../../shared/engine/build';
import { deriveSheet } from '../../../shared/engine/derive';
import { applyChoice, firstHpWith, levelUp, randomCharacter } from '../../../shared/engine/level';
import type { Account, CharacterPatch, ContentEntry, ErrorBody, FirstGear, NewCharacter, RandomHero } from '../../../shared/protocol';
import { lookupOver } from '../library/lookup';

export const ME: Account = { id: 'me', name: 'zz-test' };

export const entry = (id: string, name: string, blocks: Partial<Content> = {}): Content =>
  ({ id, kind: 'talent', name, source: 'shadowdark', text: '', tags: [], ...blocks });

/** As the server does: the gear and coins that were sent take the place of all others. */
const dressed = ({ items, ...coins }: FirstGear) =>
  ({ ...coins, inventory: items.map((i) => ({ ...i, mods: [], broken: false, stashed: false })) });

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
    ...content.map((c): [string, ContentEntry] => [c.id, { content: c, custom: false, mine: false, archived: false, draft: false }]),
    ...mine.map((c): [string, ContentEntry] => [c.id, { content: { ...c, source: 'custom' }, custom: true, mine: true, archived: false, draft: false }]),
  ]);
  let account: Account | null = signedIn ? ME : null;
  let made = 0;
  const server = { entries, characters, /** A path whose next answer is lost, after the server did what it was asked. */ unheard: null as string | null, requests: [] as string[], offline: false, /** A path that gets no answer, while the rest works. */ down: null as string | null, /** Requests that got no answer. */ lost: 0 };
  const fail = (status: number, code: string, message: string, more: Partial<ErrorBody> = {}) =>
    ({ status, body: { error: { code, message }, ...more } });
  const all = () => [...entries.values()].map((e) => e.content);

  const save = (id: string, body: object, draft = false) => {
    const sent = { ...body, id, source: 'custom' };
    const result = draft ? validateUnfinished(sent) : validateContent(sent, (other) => entries.get(other)?.content);
    if (!result.ok) return fail(422, 'INVALID_CONTENT', 'This content has mistakes', { errors: result.errors });
    const saved: ContentEntry = { content: result.content, custom: true, mine: true, archived: false, draft };
    entries.set(id, saved);
    return { status: 200, body: saved };
  };

  /** Dice of the random heroes: each roll gives the next number, so two heroes in a row are never the same. */
  let dice = 0;
  const rng = (sides: number) => (dice++ % sides) + 1;

  const hero = (method: string, [id, part, itemId]: string[], body: object): { status: number; body?: unknown } => {
    const lookup = lookupOver(all());
    const view = (who: string, status = 200) => ({
      status, body: { id: who, character: characters[who]!, sheet: deriveSheet(characters[who]!, lookup), pending: resolveCharacter(characters[who]!, lookup).pending,
        played: characters[who]!.level > 1 || characters[who]!.xp > 0 },
    });
    if (id === undefined && method === 'GET') {
      return {
        status: 200,
        body: Object.entries(characters).map(([key, c]) => ({
          id: key, name: c.name, level: c.level, xp: c.xp, alignment: c.alignment,
          sources: c.sources.flatMap((s) => { const e = lookup.get(s); return e ? [{ id: e.id, kind: e.kind, name: e.name, picture: e.picture }] : []; }),
        })),
      };
    }
    if (id === undefined) {
      const { id: wanted = `made-${++made}`, random: _, ...input } = body as NewCharacter;
      characters[wanted] ??= person(input.name, { alignment: '', hpGains: [], ...input });
      return view(wanted, 201);
    }
    if (id === 'random') {
      const { id: wanted, replaces, fixed, gear } = body as RandomHero;
      const key = replaces ?? wanted ?? `made-${++made}`;
      if (replaces || !characters[key]) {
        const { hpDice, hpGain, ...rest } = fixed ?? {};
        const drawn = { ...randomCharacter(lookup, rng, rest), name: rest.name ?? `Random ${++made}` };
        if (hpGain !== undefined) drawn.hpGains = [hpGain];
        if (gear) Object.assign(drawn, dressed(gear));
        characters[key] = hpDice ? { ...drawn, hpGains: [firstHpWith(drawn, hpDice, lookup, rng).gain] } : drawn;
      }
      return view(key, 201);
    }
    const now = characters[id];
    if (!now) return fail(404, 'NOT_FOUND', 'Not found');
    if (part === 'items') {
      const sent = body as Partial<OwnedItem>;
      if (method !== 'POST' && !now.inventory.some((i) => i.id === itemId)) return fail(404, 'NOT_FOUND', 'Not found');
      const inventory = method === 'POST'
        ? [...now.inventory, { id: `item-${++made}`, contentId: '', mods: [], quantity: 1, grip: null, broken: false, stashed: false, ...sent }]
        : now.inventory.flatMap((i) => (i.id !== itemId ? [i] : method === 'DELETE' ? [] : [{ ...i, ...sent }]));
      characters[id] = { ...now, inventory };
      return view(id, method === 'POST' ? 201 : 200);
    }
    if (part === 'xp') {
      characters[id] = { ...now, xp: Math.max(0, now.xp + (body as { delta: number }).delta) };
      return view(id);
    }
    if (part === 'coins') {
      const by = body as { gp?: number; sp?: number; cp?: number };
      const next = { gp: now.gp + (by.gp ?? 0), sp: now.sp + (by.sp ?? 0), cp: now.cp + (by.cp ?? 0) };
      if (Math.min(...Object.values(next)) < 0) return fail(409, 'NOT_ENOUGH', 'There is not enough gp');
      characters[id] = { ...now, ...next };
      return view(id);
    }
    if (part === 'level-up') {
      const { fromLevel, ...input } = body as { fromLevel: number; hpDice: number[]; newClass?: string };
      if (fromLevel !== now.level) return fail(409, 'LEVEL_CHANGED', 'The level changed');
      characters[id] = levelUp(now, lookup, input).character;
      return view(id);
    }
    if (method === 'DELETE') { delete characters[id]; return { status: 204 }; }
    if (method === 'PATCH') {
      const { random, gear, ...input } = body as CharacterPatch;
      const made = random ? randomCharacter(lookup, rng, { ...now, ...input }) : { ...now, ...input };
      const hitDie = (c: CharacterData) => c.sources.map((s) => lookup.get(s)?.hitDie).find(Boolean);
      // As the server does: hit points rolled with another die count no more.
      if (!random && now.level === 1 && hitDie(now) && hitDie(made) !== hitDie(now)) made.hpGains = [];
      if (gear) {
        Object.assign(made, dressed(gear));
      }
      characters[id] = made;
    }
    if (part === 'choices') {
      const { path, picked } = body as { path: string; picked: string[] };
      characters[id] = applyChoice(now, path, picked, lookup);
    }
    return view(id);
  };

  const answer = (method: string, address: string, body: Record<string, string>): { status: number; body?: unknown } => {
    const [path = '', query] = address.split('?');
    const draft = query === 'draft=1';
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
    if (path === '/api/content') { const r = save(`custom:new-${++made}`, body, draft); return r.status === 200 ? { ...r, status: 201 } : r; }
    if (path.startsWith('/api/characters')) return hero(method, path.split('/').slice(3).map(decodeURIComponent), body);
    const id = decodeURIComponent(path.split('/').at(-1)!);
    const found = entries.get(id);
    if (!found) return fail(404, 'NOT_FOUND', 'Not found');
    if (method === 'PUT') return save(id, body, draft);
    if (method === 'DELETE') { entries.set(id, { ...found, archived: true }); return { status: 204 }; }
    return { status: 200, body: found };
  };

  vi.stubGlobal('fetch', async (path: string, init: RequestInit = {}) => {
    if (server.offline || server.down === path) { server.lost++; throw new TypeError('Failed to fetch'); }
    const method = init.method ?? 'GET';
    server.requests.push(`${method} ${path}`);
    const { status, body } = answer(method, path, init.body ? JSON.parse(String(init.body)) : {});
    if (server.unheard === path) { server.unheard = null; server.lost++; throw new TypeError('Failed to fetch'); }
    return new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  });
  return server;
}
