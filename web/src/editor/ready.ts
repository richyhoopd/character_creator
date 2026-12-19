// What an entry still needs before it can be finished, in plain words and with a way out in one tap.
import type { Content, Effect } from '../../../shared/content';
import type { Lookup } from '../../../shared/engine/build';
import { BLOCKS } from '../library/merge';
import { draftOf, missing as unfinished, startArmor, startBlock, startWeapon } from './draft';

export type Missing = { path: string; message: string; fix?: { label: string; apply(c: Content): Content } };

const PLUS_ONE: Effect = { key: 'roll.attack.bonus', op: 'add', value: 1 };
const noItem = { costCp: 0, slots: { used: 1, perSlot: 1, freeCarry: 0 }, properties: [] };

export function missing(c: Content, lookup: Lookup): Missing[] {
  const out: Missing[] = unfinished(draftOf(c)).filter((p) => p.path !== 'hitDie');
  const need = (path: string, message: string, label: string, apply: (c: Content) => Content) => { out.push({ path, message, fix: { label, apply } }); };
  if (c.hitDie === '' || (c.kind === 'class' && !c.hitDie)) need('hitDie', 'A class needs a hit die.', 'Use d6', (x) => ({ ...x, hitDie: 'd6' }));
  if (c.kind === 'weapon' && !c.item?.weapon) need('item.weapon', 'A weapon needs a damage die.', 'Use d6', (x) => ({ ...x, item: { ...(x.item ?? noItem), weapon: startWeapon } }));
  else if (c.kind === 'armor' && !c.item?.armor) need('item.armor', 'Armor needs an Armor Class.', 'Use 11 plus Dexterity', (x) => ({ ...x, item: { ...(x.item ?? noItem), armor: startArmor } }));
  else if (c.kind === 'gear' && !c.item) need('item', 'Gear needs a price and the room it takes.', 'Free, one gear slot', (x) => ({ ...x, item: noItem }));
  else if (c.kind === 'spell' && !c.spell) need('spell', 'A spell needs a tier and a range.', 'Use tier 1, close', (x) => ({ ...x, spell: startBlock('spell', 'spell', firstList(lookup)) as Content['spell'] }));
  else if (c.kind === 'table' && !c.table) need('table', 'A table needs lines to roll on.', 'Use a d6', (x) => ({ ...x, table: startBlock('table', 'table') as Content['table'] }));
  else if (c.kind === 'language' && !c.tags.some((t) => t === 'common' || t === 'rare')) need('tags', 'Say if the language is common or rare.', 'Make it common', (x) => ({ ...x, tags: [...x.tags, 'common'] }));
  else if (!out.some((p) => p.path !== 'name') && !doesSomething(c)) {
    need('effects', 'It does nothing yet. Write what it does, or add a power.', 'Give +1 to attack rolls', (x) => ({ ...x, effects: [...(x.effects ?? []), PLUS_ONE] }));
  }
  return out;
}

const firstList = (lookup: Lookup): string => lookup.query({ kind: 'spell' }).find((c) => c.spell?.lists.length)?.spell?.lists[0] ?? '';

/** Words count: many things at the table are only words. */
function doesSomething(c: Content): boolean {
  return !!c.text.trim() || c.kind === 'language' || BLOCKS.some((b) => { const v = c[b]; return Array.isArray(v) ? v.length > 0 : !!v; });
}
