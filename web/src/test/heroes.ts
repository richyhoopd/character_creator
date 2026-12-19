// Test helper only: a small library of invented entries, enough to make heroes from.
import type { Content } from '../../../shared/content';
import type { CharacterData } from '../../../shared/engine/build';
import { entry, person } from './server';

export const LIBRARY: Content[] = [
  entry('t:class', 'Torchbearer', {
    kind: 'class', hitDie: 'd8', text: 'Walks in front.',
    proficiency: { armor: 'all', weapons: 'all', shields: true },
    grants: [{ choose: 1, from: ['t:hardy', 't:strong'] }],
  }),
  entry('t:class2', 'Lamplighter', { kind: 'class', hitDie: 'd4' }),
  entry('t:folk', 'Marsh folk', { kind: 'ancestry', text: 'Born in the reeds.' }),
  entry('t:folk2', 'Hill folk', { kind: 'ancestry' }),
  entry('t:past', 'Ferry keeper', { kind: 'background' }),
  entry('t:hardy', 'Hardy', { effects: [{ key: 'abilities.con.value', op: 'add', value: 4 }] }),
  entry('t:strong', 'Strong', { effects: [{ key: 'abilities.str.value', op: 'add', value: 2 }] }),
  entry('t:club', 'Old club', {
    kind: 'weapon', item: { costCp: 5, slots: { used: 1, perSlot: 1, freeCarry: 0 }, properties: [], weapon: { melee: true, ranged: false, range: 'close', oneHanded: 'd4' } },
  }),
];

/** Complete. CON is 10, so the 6 hit points are a 6 on the d8. */
export const ASH: CharacterData = person('Ash', {
  sources: ['t:class', 't:folk', 't:past'], choices: { 't:class/0': ['t:strong'] }, hpGains: [6], gp: 12, sp: 3,
  inventory: [{ id: 'i1', contentId: 't:club', mods: [], quantity: 1, grip: 'one', broken: false, stashed: false }],
});

const thing = { costCp: 100, slots: { used: 1, perSlot: 1, freeCarry: 0 }, properties: [] };
const spell = (n: number, name: string) => entry(`c:spell${n}`, name, {
  kind: 'spell', text: `${name} happens.`,
  spell: { tier: 1, lists: ['wick'], range: 'near', duration: { type: 'instant' }, target: 'one', outcome: 'none' },
});
const picks = (from: number, to: number, text: string, id: string) => ({ from, to, text, grants: [{ ref: id }] });

/** For the steps: people, callings, spells, languages and gear that ask every kind of question. */
export const CREATION: Content[] = [
  entry('c:reed', 'Reed elf', { kind: 'ancestry', text: 'Thin and quick.', names: 'c:names', grants: [{ choose: 1, from: ['c:keen', 'c:swift'] }] }),
  entry('c:plain', 'Fen human', { kind: 'ancestry', text: 'Good at all things.', grants: [{ rollOn: 'class-talents' }] }),
  entry('c:stout', 'Cellar dwarf', { kind: 'ancestry', effects: [{ key: 'roll.hp.advantage', op: 'add', value: 1 }] }),
  entry('c:guard', 'Gate guard', {
    kind: 'class', hitDie: 'd8', proficiency: { armor: 'all', weapons: 'all', shields: true }, grants: [{ rollOn: 'c:guard-table' }],
  }),
  entry('c:guard-table', 'Class Talents: Gate guard', {
    kind: 'table', table: { formula: '2d6', rows: [picks(2, 6, 'Hardy stock', 'c:con'), { from: 7, to: 12, text: 'Choose 1', grants: [{ distribute: 2, max: 2 }] }] },
  }),
  entry('c:con', 'Hardy stock', { effects: [{ key: 'abilities.con.value', op: 'add', value: 4 }] }),
  entry('c:wick', 'Wick mage', {
    kind: 'class', hitDie: 'd4', spellcasting: { ability: 'int', list: 'wick', known: { 1: { 1: 3 } } }, languages: { fixed: [], common: 1, rare: 0 },
  }),
  entry('c:pact', 'Pact keeper', { kind: 'class', hitDie: 'd6', grants: [{ choose: 1, from: { kind: 'patron' } }] }),
  entry('c:moth', 'The Moth', { kind: 'patron' }), entry('c:toad', 'The Toad', { kind: 'patron' }),
  entry('c:keen', 'Keen eye'), entry('c:swift', 'Swift foot'),
  entry('c:past', 'Bell ringer', { kind: 'background', text: 'You rang the bell.' }), entry('c:past2', 'Net mender', { kind: 'background' }),
  spell(1, 'Ember'), spell(2, 'Frost'), spell(3, 'Glimmer'), spell(4, 'Hush'),
  entry('c:low', 'Low speech', { kind: 'language', tags: ['common'] }), entry('c:high', 'High speech', { kind: 'language', tags: ['common'] }),
  entry('c:names', 'Reed names', { kind: 'table', table: { formula: '1d1', rows: [{ from: 1, to: 1, text: 'Wisp' }] } }),
  entry('c:blade', 'Short blade', { kind: 'weapon', item: { ...thing, costCp: 700, weapon: { melee: true, ranged: false, range: 'close', oneHanded: 'd6' } } }),
  entry('c:maul', 'Great maul', { kind: 'weapon', item: { ...thing, costCp: 800, slots: { ...thing.slots, used: 2 }, weapon: { melee: true, ranged: false, range: 'close', twoHanded: 'd10' } } }),
  entry('c:coat', 'Hide coat', { kind: 'armor', item: { ...thing, costCp: 1000, armor: { base: 11, ability: 'dex', modifier: 0, shield: false } } }),
  entry('c:board', 'Board shield', { kind: 'armor', item: { ...thing, costCp: 900, armor: { base: null, modifier: 2, shield: true } } }),
  entry('c:torch', 'Reed torch', { kind: 'gear', item: { ...thing, costCp: 50, light: { minutes: 60, near: 1 } } }),
  entry('c:rope', 'Long rope', { kind: 'gear', item: thing }),
];
