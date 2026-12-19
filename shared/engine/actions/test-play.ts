// Test helper only: plays an action from start to end, with the state saved and loaded as JSON between steps.
import { expect } from 'vitest';
import type { AppliedEffect } from '../../content';
import { resolveCharacter, type CharacterData, type Lookup } from '../build';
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

const answer = (step: Step, face: 'low' | 'high'): ActionInput => {
  if (step.type === 'confirm') return pick(step.options[face === 'low' ? step.options.length - 1 : 0]!.id);
  if (step.type !== 'roll') throw new Error('done');
  return dice(...step.dice.flatMap((d) => Array<number>(d.count).fill(face === 'low' ? 1 : d.sides)));
};

/** No missing or impossible values, and no formula left to work out. Rules text in the summary may say anything. */
function sound(value: unknown, path = 'step'): void {
  if (value === null || value === undefined || (typeof value === 'number' && !Number.isFinite(value))) throw new Error(`${path} is ${value}`);
  if (typeof value === 'string' && !path.endsWith('.summary') && /@|\b(NaN|undefined|null|Infinity)\b/.test(value)) throw new Error(`${path} is "${value}"`);
  if (typeof value === 'object') for (const [key, v] of Object.entries(value)) sound(v, `${path}.${key}`);
}

/** Every step, rolling low and rolling high. */
export function walk(ctx: ActionContext, req: ActionRequest): Step[] {
  const all: Step[] = [];
  for (const face of ['low', 'high'] as const) {
    const inputs: ActionInput[] = [];
    let steps = play(ctx, req);
    while (steps[steps.length - 1]!.type !== 'done') {
      if (inputs.length > 8) throw new Error('It never ends');
      inputs.push(answer(steps[steps.length - 1]!, face));
      steps = play(ctx, req, ...inputs);
    }
    for (const step of steps) sound(step);
    all.push(...steps);
  }
  return all;
}

/** Answers every open choice with its first options, the way a player tapping through would. */
export function fillIn(start: CharacterData, from: Lookup): CharacterData {
  let c = start;
  for (let step = 0; step < 200; step++) {
    const p = resolveCharacter(c, from).pending[0];
    if (!p) return c;
    if (p.kind === 'hp') { c = { ...c, hpGains: [...c.hpGains, 1] }; continue; }
    const picked = p.kind === 'distribute'
      ? p.options.flatMap((o) => Array<string>(p.max!).fill(o)).slice(0, p.count)
      : p.options.slice(0, p.count);
    expect(picked, p.path).toHaveLength(p.count);
    c = { ...c, choices: { ...c.choices, [p.path]: picked } };
  }
  throw new Error(`Still pending after 200 steps: ${JSON.stringify(resolveCharacter(c, from).pending)}`);
}
