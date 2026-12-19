import { expect, it } from 'vitest';
import type { ActionState, Mutation, TargetRef } from '../../shared/engine/actions/types';
import { Changes } from './changes';
import type { Table } from './store';

/** What the log says after Thramk attacks. */
function attack(target: TargetRef, outcome: ActionState['outcome'], amount?: number) {
  const person = (id: string, name: string) => ({ id, name, state: {}, character: { inventory: [{ id: 'w1', contentId: 'bow' }] } });
  const table = { people: [person('t', 'Thramk'), person('i', 'Ishana')], lookup: new Map([['bow', { name: 'Crossbow' }]]) } as unknown as Table;
  const mutations: Mutation[] = amount === undefined ? [] : [{ type: 'damage', target, amount }];
  const state = { request: { type: 'attack', subject: 'w1:ranged', targets: [target] }, outcome, amount } as ActionState;
  return new Changes(table, 0, () => true).story(state, mutations, 't');
}

it('writes an attack in one sentence, and does not name a target nobody named', () => {
  const ishana = { participantId: 'i' };
  const nobody = { other: 'the target' };
  const hit = { success: true, critical: false, fumble: false };
  const miss = { success: false, critical: false, fumble: false };
  expect(attack(ishana, hit, 5)).toBe('Thramk hits Ishana with Crossbow: 5 damage.');
  expect(attack(nobody, { ...hit, critical: true }, 10)).toBe('Critical hit! Thramk hits with Crossbow: 10 damage.');
  expect(attack({ other: 'Goblin' }, miss)).toBe('Thramk misses Goblin with Crossbow.');
  expect(attack(nobody, { ...miss, fumble: true })).toBe('Critical miss! Thramk misses with Crossbow.');
});
