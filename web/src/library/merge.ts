import type { Content } from '../../../shared/content';
import { SEE_BOOK } from '../../../shared/content';

/** The blocks of an entry, in the order screens show them. */
export const BLOCKS = [
  'grants', 'effects', 'hitDie', 'proficiency', 'languages', 'spellcasting', 'titles', 'item', 'spell', 'action', 'table',
] as const;
export type Block = (typeof BLOCKS)[number];

export type Draft = Omit<Content, 'id' | 'source'>;
/** Entries with different values for a block that can only have one. */
export type Question = { block: Block; options: { from: string; value: NonNullable<Content[Block]> }[] };

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const join = <T,>(lists: T[][]): T[] => lists.flat().filter((x, i, all) => all.findIndex((y) => same(x, y)) === i);

/**
 * One draft from several entries. Lists (tags, what it gives, effects) are joined, each thing once. A block that can only
 * have one value is kept when all agree; otherwise it is a question, and stays out of the draft until it is answered.
 * Titles count as one value: two sets would give two titles to the same level.
 */
export function merge(contents: Draft[]): { draft: Draft; questions: Question[] } {
  const questions: Question[] = [];
  const draft: Draft = {
    name: contents.map((c) => c.name).filter(Boolean).join(' + '),
    kind: contents[0]!.kind,
    text: contents.map((c) => c.text.trim()).filter((t, i, all) => t && (t !== SEE_BOOK || all.indexOf(t) === i)).join('\n\n'),
    tags: join(contents.map((c) => c.tags)),
  };
  for (const block of BLOCKS) {
    const having = contents.filter((c) => c[block] !== undefined);
    if (!having.length) continue;
    if (block === 'grants') draft.grants = join(having.map((c) => c.grants!));
    else if (block === 'effects') draft.effects = join(having.map((c) => c.effects!));
    else {
      const options: Question['options'] = [];
      for (const c of having) {
        const value = c[block]!;
        const twin = options.find((o) => same(o.value, value));
        if (twin) twin.from += ` and ${c.name}`;
        else options.push({ from: c.name, value });
      }
      if (options.length > 1) questions.push({ block, options });
      else Object.assign(draft, { [block]: options[0]!.value });
    }
  }
  return { draft, questions };
}

/** `picked`: the place of the chosen option, by block. */
export function answer(draft: Draft, questions: Question[], picked: Partial<Record<Block, number>>): Draft {
  const chosen = questions.flatMap(({ block, options }) => (picked[block] === undefined ? [] : [[block, options[picked[block]]!.value]]));
  return { ...draft, ...Object.fromEntries(chosen) };
}
