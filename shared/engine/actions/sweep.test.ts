import { describe, expect, it } from 'vitest';
import type { Content } from '../../content';
import type { OwnedItem } from '../build';
import { entry, lookupOf, owned } from '../test-content';
import { context, dice, GOBLIN, pick, play, request, vendor } from './test-play';
import type { ActionContext, ActionInput, ActionRequest, Step } from './types';

// Everything imported can be started and walked to the end, whatever is rolled.
const { lookup } = context();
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

function walk(ctx: ActionContext, req: ActionRequest) {
  for (const face of ['low', 'high'] as const) {
    const inputs: ActionInput[] = [];
    let steps = play(ctx, req);
    while (steps[steps.length - 1]!.type !== 'done') {
      if (inputs.length > 8) throw new Error('It never ends');
      inputs.push(answer(steps[steps.length - 1]!, face));
      steps = play(ctx, req, ...inputs);
    }
    for (const step of steps) sound(step);
  }
}
const label = (c: Content) => `${c.name} (${c.id})`;
const problems = (contents: Content[], run: (c: Content) => void) => contents.flatMap((c) => {
  try { run(c); return []; } catch (e) { return [`${label(c)}: ${(e as Error).message.split('\n')[0]}`]; }
});

describe('all imported content', () => {
  it('every spell can be cast and, if it needs focus, kept up', () => {
    const spells = vendor.filter((c) => c.spell);
    expect(spells.length).toBeGreaterThan(200);
    expect(problems(spells, (c) => {
      const ctx = context({ character: { level: 5, extraSpells: [c.id] }, session: { luck: 1 } });
      walk(ctx, request('spell', c.id, { targets: [GOBLIN] }));
      if (c.spell!.duration.type === 'focus') walk(ctx, request('focus', c.id, { targets: [GOBLIN] }));
    })).toEqual([]);
  });

  it('every weapon can attack, in each way it can be held', () => {
    const weapons = vendor.filter((c) => c.item?.weapon);
    const ammo = [...new Set(weapons.flatMap((c) => c.item!.weapon!.ammo ?? []))].map((ammoClass) => entry(`t:${ammoClass}`, { item: {
      costCp: 0, slots: { used: 1, perSlot: 1, freeCarry: 0 }, properties: [], ammoClass } }));
    const from = lookupOf([...vendor, ...ammo]);
    expect(problems(weapons, (c) => {
      for (const grip of ['one', 'two'] as OwnedItem['grip'][]) {
        const ctx = context({ lookup: from, character: { inventory: [owned(c.id, { grip }), ...ammo.map((a) => owned(a.id))] }, session: { luck: 1 } });
        for (const a of ctx.sheet.attacks) {
          walk(ctx, request('attack', `${a.itemId}:${a.kind}`, { targets: [GOBLIN], options: { enabled: a.situations.map((s) => s.id) } }));
        }
      }
    })).toEqual([]);
  });

  it('every action can be used', () => {
    const actions = vendor.filter((c) => c.action);
    expect(actions.length).toBeGreaterThan(0);
    expect(problems(actions, (c) => walk(context({ character: { sources: [c.id] }, session: { luck: 1 } }), request('ability', c.id)))).toEqual([]);
  });

  it('every other item can be used', () => {
    const items = vendor.filter((c) => c.item && !lookup.get(c.item.casts ?? '')?.spell);
    expect(problems(items, (c) => walk(context({ character: { inventory: [owned(c.id)] } }), request('use-item', c.id)))).toEqual([]);
  });
});
