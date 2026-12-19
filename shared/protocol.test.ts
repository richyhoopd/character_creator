import { describe, expect, it } from 'vitest';
import { characterPatch, coinsInput, credentials, newCharacter, xpInput } from './protocol';

describe('request shapes', () => {
  it('trims the name and wants six digits', () => {
    expect(credentials.parse({ name: ' Ana ', pin: '012345' })).toEqual({ name: 'Ana', pin: '012345' });
    expect(credentials.safeParse({ name: 'Ana', pin: '１２３４５６' }).success).toBe(false);
  });

  it('takes nothing the server works out itself', () => {
    for (const field of ['level', 'xp', 'gp', 'hpGains', 'choices', 'accountId', 'inventory']) {
      expect(newCharacter.safeParse({ name: 'A', [field]: 1 }).success).toBe(false);
      expect(characterPatch.safeParse({ [field]: 1 }).success).toBe(false);
    }
  });

  it('takes whole signed amounts, and at least one coin', () => {
    expect(xpInput.parse({ delta: -3 })).toEqual({ delta: -3 });
    expect(xpInput.safeParse({ delta: 0.5 }).success).toBe(false);
    expect(coinsInput.parse({ gp: -1, cp: 4 })).toEqual({ gp: -1, cp: 4 });
    expect(coinsInput.safeParse({}).success).toBe(false);
  });
});
