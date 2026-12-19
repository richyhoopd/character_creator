// What a session changed for good: what a character had when it began, compared with what they have when it ends.
import type { CharacterData, Lookup, OwnedItem } from '../../shared/engine/build';
import type { SessionSummary } from '../../shared/protocol';

type Entry = SessionSummary['characters'][number];
type Item = { id: string; label: string; quantity: number; broken: boolean };
/** `done`: the summary of somebody who died and went on to play elsewhere. Nothing changes it after that. */
export type Baseline = Pick<CharacterData, 'xp' | 'gp' | 'sp' | 'cp'> & { items: Item[]; done?: Entry };

const nameIn = (lookup: Lookup) => (id: string) => lookup.get(id)?.name ?? id;

function itemOf({ id, contentId, mods, quantity, broken }: OwnedItem, lookup: Lookup): Item {
  const name = nameIn(lookup);
  return { id, label: name(contentId) + (mods.length ? ` (${mods.map(name).join(', ')})` : ''), quantity, broken };
}

export const takeStock = ({ xp, gp, sp, cp, inventory }: CharacterData, lookup: Lookup): Baseline =>
  ({ xp, gp, sp, cp, items: inventory.map((item) => itemOf(item, lookup)) });

function itemChanges(before: Item[], after: Item[]): string[] {
  const total = (items: Item[], label: string) => items.filter((i) => i.label === label).reduce((sum, i) => sum + i.quantity, 0);
  const labels = [...new Set([...before, ...after].map((i) => i.label))].sort((a, b) => a.localeCompare(b));
  const counted = labels.flatMap((label) => {
    const change = total(after, label) - total(before, label);
    return change ? [`${change > 0 ? '+' : ''}${change} ${label}`] : [];
  });
  const mended = after.flatMap(({ id, label, broken }) => {
    const old = before.find((b) => b.id === id);
    return old && old.broken !== broken ? [`${label} ${broken ? 'broke' : 'was repaired'}`] : [];
  });
  return [...counted, ...mended];
}

/** Without a baseline (a session from before there were any) nothing counts as changed. */
export function entryFor(
  { characterId, name, died }: Pick<Entry, 'characterId' | 'name' | 'died'>, baseline: Baseline | null, character: CharacterData, lookup: Lookup,
): Entry {
  const now = takeStock(character, lookup);
  const old = baseline ?? now;
  return {
    characterId, name, xp: now.xp - old.xp, gp: now.gp - old.gp, sp: now.sp - old.sp, cp: now.cp - old.cp, items: itemChanges(old.items, now.items), died,
  };
}
