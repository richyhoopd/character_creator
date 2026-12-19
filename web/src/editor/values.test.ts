import { describe, expect, it } from 'vitest';
import {
  armorAs, armorKind, freeLevels, isDice, levelsOf, removeLevel, setLevel, tiersOf, withCount, withKind, withStored, withType,
} from './values';

describe('how long a spell lasts', () => {
  it('goes from a number to dice and back, only when asked', () => {
    expect(withKind({ type: 'rounds', value: 5 }, 'dice')).toEqual({ type: 'rounds', value: '1d4' });
    expect(withKind({ type: 'rounds', value: '2d6' }, 'number')).toEqual({ type: 'rounds', value: 1 });
    expect(withKind({ type: 'rounds', value: '2d6' }, 'dice')).toEqual({ type: 'rounds', value: '2d6' });
  });
  it('keeps dice as dice while they are typed', () => {
    expect(withCount({ type: 'rounds', value: '1d4' }, '1')).toEqual({ type: 'rounds', value: '1' });
    expect(withCount({ type: 'rounds', value: '1' }, '')).toEqual({ type: 'rounds', value: '' });
  });
  it('keeps the amount when the unit changes, and drops it when nothing is counted', () => {
    expect(withType({ type: 'rounds', value: '1d4' }, 'days')).toEqual({ type: 'days', value: '1d4' });
    expect(withType({ type: 'instant' }, 'turns')).toEqual({ type: 'turns', value: 1 });
    expect(withType({ type: 'rounds', value: 3 }, 'instant')).toEqual({ type: 'instant' });
  });
});

describe('spells known', () => {
  const known = { 1: { 1: 2, 7: 1 }, 2: { 1: 3, 2: 0 }, 10: { 5: 1 }, 14: { 5: 2 } };
  it('offers only the levels that are free, plus its own', () => {
    expect(freeLevels(known)).toEqual([0, 3, 4, 5, 6, 7, 8, 9]);
    expect(freeLevels(known, 2)).toEqual([0, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(freeLevels(known, 14)).toContain(14);
  });
  it('changes one level and leaves the others exactly as they were', () => {
    expect(setLevel(known, 1, { level: 3, spells: { 1: 2, 2: 0 } })).toEqual({ 2: { 1: 3, 2: 0 }, 3: { 1: 2 }, 10: { 5: 1 }, 14: { 5: 2 } });
    expect(setLevel(known, undefined, { level: 4, spells: { 1: 1 } })).toEqual({ ...known, 4: { 1: 1 } });
    expect(removeLevel(known, 10)).toEqual({ 1: { 1: 2, 7: 1 }, 2: { 1: 3, 2: 0 }, 14: { 5: 2 } });
  });
  it('never writes over another level', () => {
    expect(setLevel(known, undefined, { level: 2, spells: { 1: 9 } })).toBe(known);
    expect(setLevel(known, 1, { level: 2, spells: { 1: 9 } })).toBe(known);
  });
  it('lists levels in order and every tier in use', () => {
    expect(levelsOf(known).map((l) => l.level)).toEqual([1, 2, 10, 14]);
    expect(tiersOf({ 1: 1 })).toEqual([1, 2, 3, 4, 5]);
    expect(tiersOf({ 0: 1, 7: 1 })).toEqual([0, 1, 2, 3, 4, 5, 7]);
  });
});

describe('armor', () => {
  it('tells worn armor, shields and bonuses apart, and keeps what fits when one becomes another', () => {
    const mail = { base: 13, ability: 'dex' as const, modifier: 1, shield: false, baseArmor: 'chainmail' };
    expect(armorKind(mail)).toBe('worn');
    expect(armorKind({ base: null, modifier: 2, shield: true })).toBe('shield');
    expect(armorKind({ base: null, modifier: 1, shield: false })).toBe('bonus');
    expect(armorAs(mail, 'bonus')).toEqual({ base: null, ability: 'dex', modifier: 1, shield: false, baseArmor: 'chainmail' });
    expect(armorAs({ base: null, modifier: 1, shield: false }, 'worn')).toEqual({ base: 11, modifier: 1, shield: false });
    expect(armorAs({ base: 11, ability: 'dex', modifier: 0, shield: false }, 'shield')).toEqual({ base: null, modifier: 2, shield: true });
    expect(armorAs(mail, 'worn')).toBe(mail);
  });
});

it('knows dice when it sees them', () => {
  for (const good of ['d6', '1d4', '2d6', '3d6', '2d10', '1d100']) expect(isDice(good), good).toBe(true);
  for (const bad of ['', '6', '0d6', '2d', 'd0', '2d6+1', 'two']) expect(isDice(bad), bad).toBe(false);
});

it('always offers the value that is stored', () => {
  expect(withStored(['a', 'b'], 'c')).toEqual(['a', 'b', 'c']);
  expect(withStored(['a', 'b'], 'a')).toEqual(['a', 'b']);
  expect(withStored(['a'], undefined)).toEqual(['a']);
});
