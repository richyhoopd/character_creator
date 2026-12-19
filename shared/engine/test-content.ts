// Test helper only: the pinned vendor content, and small builders. Production code in shared/ must not import this.
import { readPacks, VENDOR_DIR } from '../../server/import/run';
import { mapDocuments } from '../../server/import/foundry';
import type { Content } from '../content';
import type { CharacterData, Lookup, OwnedItem } from './build';

export function loadVendorContent(): Content[] {
  const core = readPacks(VENDOR_DIR, 'shadowdark');
  const us = readPacks(VENDOR_DIR, 'unnatural-selection');
  return [
    ...mapDocuments('shadowdark', core, us).contents,
    ...mapDocuments('unnatural-selection', us, core).contents,
  ];
}

export function lookupOf(contents: Content[]): Lookup {
  const byId = new Map(contents.map((c) => [c.id, c]));
  return {
    get: (id) => byId.get(id),
    query: (q) => contents.filter((c) =>
      (q.kind === undefined || c.kind === q.kind)
      && (q.tags ?? []).every((t) => c.tags.includes(t))
      && (q.tier === undefined || c.spell?.tier === q.tier)
      && (q.list === undefined || !!c.spell?.lists.includes(q.list))),
  };
}

export const entry = (id: string, blocks: Partial<Content> = {}): Content =>
  ({ id, kind: 'custom', name: id, source: 'table', text: '', tags: [], ...blocks });

export const character = (over: Partial<CharacterData> = {}): CharacterData => ({
  name: 'Test', level: 1, xp: 0, gp: 0, sp: 0, cp: 0,
  abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
  alignment: 'neutral', sources: [], choices: {}, extraSpells: [], hpGains: [], inventory: [],
  ...over,
});

export const owned = (contentId: string, over: Partial<OwnedItem> = {}): OwnedItem =>
  ({ id: contentId, contentId, mods: [], quantity: 1, grip: null, broken: false, stashed: false, ...over });
