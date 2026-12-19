import { expect, it } from 'vitest';
import { entry } from '../test/server';
import { answer, merge } from './merge';

it('joins lists once each and asks only where blocks differ', () => {
  const a = entry('a', 'A', { tags: ['x'], hitDie: 'd4', grants: [{ ref: 'g' }], proficiency: { armor: 'all', weapons: 'all', shields: true } });
  const b = entry('b', 'B', { tags: ['x', 'y'], hitDie: 'd8', grants: [{ ref: 'g' }, { ref: 'h' }], proficiency: { armor: 'all', weapons: 'all', shields: true } });
  const { draft, questions } = merge([a, b]);
  expect(draft).toMatchObject({ name: 'A + B', tags: ['x', 'y'], grants: [{ ref: 'g' }, { ref: 'h' }], proficiency: a.proficiency });
  expect(draft.hitDie).toBeUndefined();
  expect(questions.map((q) => q.block)).toEqual(['hitDie']);
  expect(answer(draft, questions, { hitDie: 1 }).hitDie).toBe('d8');
});
