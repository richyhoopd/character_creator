import { expect, it } from 'vitest';
import type { ActionState, Mutation, TargetRef } from '../../shared/engine/actions/types';
import { Changes } from './changes';
import type { Table } from './store';

const person = (id: string, name: string) => ({ id, name, state: {}, character: { inventory: [{ id: 'w1', contentId: 'bow' }] } });
const table = {
  people: [person('t', 'Thramk'), person('i', 'Ishana')], lookup: new Map([['bow', { name: 'Crossbow' }], ['hum', { name: 'Hum' }]]),
} as unknown as Table;

/** What the log says after Thramk attacks. */
function attack(target: TargetRef, outcome: ActionState['outcome'], amount?: number) {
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

it('writes what a spell does while focus is kept', () => {
  const focus = (targets: TargetRef[], type?: 'damage' | 'heal') => {
    const state = { request: { type: 'focus', subject: 'hum', targets }, outcome: { success: true, critical: false, fumble: false }, amount: 3 } as ActionState;
    return new Changes(table, 0, () => true).story(state, type ? targets.map((target) => ({ type, target, amount: 3 })) : [], 't');
  };
  const ishana = { participantId: 'i' };
  expect(focus([ishana], 'heal')).toBe('Thramk keeps focus on Hum and heals Ishana: 3 HP.');
  expect(focus([ishana, { other: 'Goblin' }], 'damage')).toBe('Thramk keeps focus on Hum and hurts Ishana and Goblin: 3 damage each.');
  expect(focus([ishana])).toBe('Thramk keeps focus on Hum and rolls 3 for Ishana.');
  expect(focus([{ other: 'the target' }], 'damage')).toBe('Thramk keeps focus on Hum: 3 damage.');
});
