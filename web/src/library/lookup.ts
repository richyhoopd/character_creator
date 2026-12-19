import { validateContent, type Content } from '../../../shared/content';
import type { Lookup } from '../../../shared/engine/build';
import type { ContentEntry } from '../../../shared/protocol';

/** What the engine reads content through, in the browser. `offered` leaves out what a search must not find. */
export function lookupOver(contents: Content[], offered: (c: Content) => boolean = () => true): Lookup {
  const byId = new Map(contents.map((c) => [c.id, c]));
  return {
    get: (id) => byId.get(id),
    query: (q) => {
      // The engine itself asks for everything to learn what exists; it does not offer that to the player.
      if (Object.values(q).every((v) => v === undefined)) return [...byId.values()];
      return [...byId.values()].filter((c) => offered(c)
        && (q.kind === undefined || c.kind === q.kind)
        && (q.tags ?? []).every((t) => c.tags.includes(t))
        && (q.tier === undefined || c.spell?.tier === q.tier)
        && (q.list === undefined || !!c.spell?.lists.includes(q.list)));
    },
  };
}

/**
 * The same order the server uses, so a character resolves the same way here and there: imported first, then by ID.
 * Something kept unfinished is only there once it would be accepted: the engine cannot read one with parts missing.
 */
export function lookupOfEntries(all: ContentEntry[]): Lookup {
  const byId = new Map(all.map((e) => [e.content.id, e.content]));
  const entries = all.filter((e) => !e.draft || validateContent(e.content, (id) => byId.get(id)).ok);
  const sorted = [...entries].sort((a, b) => Number(a.custom) - Number(b.custom) || (a.content.id < b.content.id ? -1 : 1));
  const hidden = new Set(entries.filter((e) => e.archived || e.draft).map((e) => e.content.id));
  return lookupOver(sorted.map((e) => e.content), (c) => !hidden.has(c.id));
}
