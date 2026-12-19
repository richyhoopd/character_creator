import type { Content } from '../../../shared/content';
import { importedEntries } from '../../../scripts/pictures/check';
import { entry } from '../test/server';
import { describe as say } from './describe';
import { lookupOver } from './lookup';

const blank = (importedEntries() as Content[]).map((c) => ({ ...c, text: '' }));
const lookup = lookupOver(blank);
/** Things a player must never read: brackets, formulas, keys, ids, code. */
const RAW = /[@{}[\]_<>*]|undefined|null|NaN|object|[A-Za-z0-9-]+:[A-Za-z0-9]{6,}|[a-z]\.[a-z]|\bfloor\b|\bmax\(|[a-z][A-Z]|\(\)|\s[,.]|\.\.|\s{2}|,,/;

describe('describe', () => {
  it('says something plain about every imported entry without its text', () => {
    const bad = blank.map((c) => [c.name, say(c, lookup)] as const)
      .filter(([name, text]) => !/^[A-Z0-9+“−].*[.!?”]$/.test(text) || text.length < 20 || RAW.test(text.replaceAll(name, 'Name')));
    expect(blank.length).toBeGreaterThan(1000);
    expect(bad).toEqual([]);
  });

  it('never reads the text', () => {
    const noisy = lookupOver(blank.map((c) => ({ ...c, text: 'SECRET' })));
    expect(blank.filter((c) => say({ ...c, text: 'SECRET' }, noisy) !== say(c, lookup))).toEqual([]);
  });

  const weapon = (over: object) => entry('x:1', 'Blade', { kind: 'weapon', item: { costCp: 1000, slots: { used: 2, perSlot: 1, freeCarry: 0 }, properties: [], weapon: { melee: true, ranged: false, range: 'close', ...over } } as Content['item'] });
  const none = lookupOver([]);

  it('tells how hard a weapon hits', () => {
    expect(say(weapon({ oneHanded: 'd8', twoHanded: 'd10' }), none)).toMatch(/^Hits for d8 in one hand or d10 in two\./);
    expect(say(weapon({ twoHanded: 'd12' }), none)).toMatch(/^Hits for d12, in two hands\./);
  });

  it('tells what a spell does, to whom and for how long', () => {
    const spell = entry('x:2', 'Spark', { kind: 'spell', spell: { tier: 2, lists: ['wizard'], range: 'far', duration: { type: 'focus' }, target: 'one', formula: '1d6', outcome: 'damage' } as Content['spell'] });
    expect(say(spell, none)).toBe('Deals 1d6 damage to one target far away. It lasts as long as the caster keeps focus. A tier 2 wizard spell.');
  });

  it('has words for an entry of a kind nobody knows, with nothing in it, and for links that are gone', () => {
    expect(say(entry('x:3', 'Odd', { kind: 'vehicle-part' }), none)).toMatch(/vehicle part/i);
    expect(say(entry('x:4', 'Lost', { kind: 'class', grants: [{ ref: 'shadowdark:gone123' }] }), none)).not.toMatch(RAW);
  });
});
