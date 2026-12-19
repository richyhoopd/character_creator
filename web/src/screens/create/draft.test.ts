import { expect, it } from 'vitest';
import { lookupOver } from '../../library/lookup';
import { ASH, LIBRARY } from '../../test/heroes';
import { creationId, firstRoll, forgetCreation, gainWith } from './draft';

const lookup = lookupOver(LIBRARY);
const hardy = { ...ASH, choices: { 't:class/0': ['t:hardy'] } };

it('keeps one ID for a hero until it is known to be there', () => {
  const id = creationId('random');
  expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  expect(creationId('random')).toBe(id);
  expect(creationId('blank')).not.toBe(id);
  forgetCreation(['another']);
  expect(creationId('random')).toBe(id);
  forgetCreation([id]);
  expect(creationId('random')).not.toBe(id);
});

it('reads the die back from the hit points, and counts it again with another CON', () => {
  expect(firstRoll(ASH, lookup)).toEqual([6]);
  expect(gainWith(hardy, [6], lookup)).toEqual({ dice: [6], gain: 8 });
});

it('has no die to read back without a hit die or a roll', () => {
  expect(firstRoll({ ...ASH, hpGains: [] }, lookup)).toBeNull();
  expect(firstRoll({ ...ASH, sources: [] }, lookup)).toBeNull();
});
