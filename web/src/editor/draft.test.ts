import { expect, it } from 'vitest';
import { SEE_BOOK, type Content } from '../../../shared/content';
import { draftOf } from './draft';

it('leaves the notice about the book out of a copy, and keeps real words and everything else', () => {
  const entry = (text: string): Content => ({ id: 'test:one', source: 'Test', kind: 'talent', name: 'One', tags: ['a'], text });
  expect(draftOf(entry(SEE_BOOK))).toEqual({ kind: 'talent', name: 'One', tags: ['a'], text: '' });
  for (const text of ['', 'It hums.', `It hums. ${SEE_BOOK}`]) expect(draftOf(entry(text)).text).toBe(text);
});
