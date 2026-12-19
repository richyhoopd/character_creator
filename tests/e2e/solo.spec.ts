import { expect, test } from '@playwright/test';
import { lines, numberIn } from './helpers';
import { addPerson, adjust, arm, cast, endSession, expectOutcome, finish, gainGold, heroOf, hp, openTable, playerWith, PRIEST, roll, startSession } from './table';

const CURE_WOUNDS = 'shadowdark:N9NvonT0RL6PyiiV';
const MACE = 'shadowdark:jGZyVuFJnW7QcBFX';

test('one phone is enough for three people', async ({ page }) => {
  const hero = await playerWith(page, { name: 'Ana', sources: [PRIEST], extraSpells: [CURE_WOUNDS] });
  await arm(page, hero, MACE);
  const { gp } = (await heroOf(page, hero)).character;
  await openTable(page);
  await addPerson(page, 'Bram');
  await addPerson(page, 'Cora');
  await startSession(page);

  await page.getByRole('button', { name: /^Mace/ }).tap();
  await roll(page, /^Mace: roll to hit/, 15);
  const words = page.getByRole('region', { name: 'What to say' });
  await expect(words).toContainText(/“\d+ to hit\.”/);
  await words.getByRole('button', { name: 'Hit', exact: true }).tap();
  await roll(page, /Roll damage$/, 4);
  await expectOutcome(page, 'Hit');
  await finish(page);

  await cast(page, 'Cure Wounds', 'Cora');
  await roll(page, /^Roll healing/, 4);
  await expectOutcome(page, 'Success');
  await expect(page.getByText('“Tell Cora: you heal 4 HP.”')).toBeVisible();
  await finish(page);

  await gainGold(page, 5);
  await adjust(page, hp(page), /^HP/, await numberIn(hp(page)), 'Damage');
  await expect(page.getByRole('heading', { name: 'Down', exact: true })).toBeVisible();
  expect(await lines(page)).toEqual([]);
  await page.getByRole('button', { name: 'Died', exact: true }).tap();
  await page.getByRole('button', { name: 'Yes, died' }).tap();
  await expect(page.getByRole('heading', { name: 'Died', exact: true })).toBeVisible();

  await endSession(page);
  await expect(page.getByRole('heading', { name: 'Ana died' })).toBeVisible();
  await expect(page.getByText('+5 gold')).toBeVisible();
  expect((await heroOf(page, hero)).character.gp).toBe(gp + 5);
});
