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
