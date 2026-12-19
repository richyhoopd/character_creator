// Test helper only: plays an action from start to end, with the state saved and loaded as JSON between steps.
import { expect } from 'vitest';
import type { AppliedEffect } from '../../content';
import type { CharacterData, Lookup } from '../build';
import { deriveSheet } from '../derive';
import { character, loadVendorContent, lookupOf } from '../test-content';
import { advanceAction, startAction } from './index';
import type { ActionContext, ActionInput, ActionRequest, SessionState, Step } from './types';

export const vendor = loadVendorContent();
export const lookup = lookupOf(vendor);
/** ID of the only entry with this name and block. */
export const idOf = (name: string, block: 'item' | 'spell' | 'grants' | 'effects' | 'action' | 'spellcasting') => {
  const found = vendor.find((c) => c.name === name && c[block]);
  if (!found) throw new Error(`No ${block} called ${name}`);
  return found.id;
};

export const LONGSWORD = 'shadowdark:ZPUhNMmwXXrtbCXi';
export const WIZARD = 'shadowdark:035nuVkU9q2wtMPs';
export const MISSILE = 'shadowdark:T17hSoJlvZ9kfvNY';

export const castOn = (spellId: string): AppliedEffect[] => {
  const spell = lookup.get(spellId)!;
  return spell.spell!.applies!.map((e) => ({ ...e, label: spell.name, sourceId: spell.id }));
};

type Over = { character?: Partial<CharacterData>; session?: Partial<SessionState>; active?: AppliedEffect[]; lookup?: Lookup; targets?: ActionContext['targets'] };
export function context(over: Over = {}): ActionContext {
  const c = character(over.character);
  const from = over.lookup ?? lookup;
  return {
    participantId: 'me', character: c, sheet: deriveSheet(c, from, over.active), lookup: from, targets: over.targets ?? {},
    session: { hp: 5, status: 'up', lostSpells: [], uses: {}, luck: 0, lights: [], ...over.session },
  };
}

export const request = (type: ActionRequest['type'], subject: string, over: Partial<ActionRequest> = {}): ActionRequest =>
  ({ type, subject, targets: [], ...over });
export const GOBLIN = { other: 'the goblin' };

const saved = <T>(x: T): T => {
  const copy = JSON.parse(JSON.stringify(x)) as T;
  expect(copy).toStrictEqual(x);
  return copy;
};

/** Every step shown, the first one included. */
export function play(ctx: ActionContext, req: ActionRequest, ...inputs: ActionInput[]): Step[] {
  let { state, step } = saved(startAction(ctx, req));
  const steps = [step];
  for (const input of inputs) {
    ({ state, step } = saved(advanceAction(ctx, state, input)));
    expect(state.stepId).toBe(step.type === 'done' ? 'done' : step.id);
    steps.push(step);
  }
  return steps;
}

export const dice = (...rolled: number[]): ActionInput => ({ dice: rolled });
export const pick = (option: string): ActionInput => ({ option });
export const LUCK: ActionInput = { useLuck: true };
export const last = (steps: Step[]): Step => steps[steps.length - 1]!;
export function done(steps: Step[]) {
  const step = last(steps);
  if (step.type !== 'done') throw new Error(`Not done: ${JSON.stringify(step)}`);
  return step;
}
