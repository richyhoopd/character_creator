import { expect, test } from '@playwright/test';
import { countTaps, heroes, heroName, lines, numberIn, signIn } from './helpers';

test('from the list to a finished hero in at most four taps', async ({ page }) => {
  await signIn(page);
  const taps = await countTaps(page);

  await page.getByRole('button', { name: /^Make one for me/ }).tap();
  await expect(heroName(page)).toBeVisible();

  expect(await taps()).toBeGreaterThan(0);
  expect(await taps()).toBeLessThanOrEqual(4);

  // Everything needed to play is there, and nothing is left to choose.
  expect(await numberIn(page.getByRole('button', { name: /^Hit points/ }))).toBeGreaterThan(0);
  expect(await numberIn(page.getByRole('button', { name: /^Armor class/ }))).toBeGreaterThan(0);
  await expect(page.getByRole('button', { name: /^(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) \d+, / })).toHaveCount(6);
  for (const part of ['Attacks', 'Gear', 'About']) await expect(page.getByRole('heading', { name: part, exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Choose the rest for me' })).toHaveCount(0);
  await expect(page.getByText('Still to choose')).toHaveCount(0);
  const [hero, ...others] = await heroes(page);
  expect(others).toEqual([]);
  const { pending } = await (await page.request.get(`/api/characters/${hero!.id}`)).json() as { pending: unknown[] };
  expect(pending).toEqual([]);
});

test('another one takes the place of this one, and a reload keeps it', async ({ page }) => {
  await signIn(page);
  await page.getByRole('button', { name: /^Make one for me/ }).dblclick();
  const name = await heroName(page).textContent();
  await page.getByRole('button', { name: 'Another one' }).dblclick();
  await expect(heroName(page)).not.toHaveText(name!);
  const now = await heroName(page).textContent();
  expect(await heroes(page)).toHaveLength(1);

  await page.reload();
  await expect(heroName(page)).toHaveText(now!);
  await page.goBack();
  await expect(page.getByRole('list').getByRole('link')).toHaveCount(1);
});

test('a lost answer makes one hero, not two', async ({ page }) => {
  await signIn(page);
  // The server hears it and makes the hero; the phone never gets the answer.
  await page.route('**/api/characters/random', async (route) => { await route.fetch(); await route.abort(); }, { times: 1 });
  await page.getByRole('button', { name: /^Make one for me/ }).tap();
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByRole('button', { name: /^Make one for me/ }).tap();
  await expect(heroName(page)).toBeVisible();
  expect(await heroes(page)).toHaveLength(1);
});

test('a part is changed in place', async ({ page }) => {
  await signIn(page);
  await page.getByRole('button', { name: /^Make one for me/ }).tap();
  await page.getByRole('button', { name: /^Alignment/ }).tap();
  await page.getByRole('dialog').getByRole('button', { name: 'Chaotic' }).tap();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Alignment.*Chaotic/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: /^Alignment.*Chaotic/ })).toBeVisible();
});

test('choosing it all yourself is never a dead end', async ({ page }) => {
  await signIn(page);
  await page.getByRole('button', { name: /^I’ll choose/ }).tap();
  await page.getByRole('button', { name: /^Ancestry/ }).tap();
  await page.getByRole('dialog').getByRole('button', { name: /^Dwarf/ }).tap();
  await expect(page.getByRole('button', { name: /^Ancestry.*Dwarf/ })).toBeVisible();
  await page.getByRole('button', { name: 'Choose the rest for me' }).tap();
  await expect(page.getByRole('heading', { name: 'Attacks' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Ancestry.*Dwarf/ })).toBeVisible();
  expect(await heroes(page)).toHaveLength(1);
});

test('nothing has a line around it', async ({ page }) => {
  await signIn(page);
  await expect(page.getByRole('button', { name: /^Make one for me/ })).toBeVisible();
  expect(await lines(page)).toEqual([]);
  await page.getByRole('button', { name: /^Make one for me/ }).tap();
  await expect(heroName(page)).toBeVisible();
  expect(await lines(page)).toEqual([]);
  await page.getByRole('button', { name: /^Strength/ }).tap();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await lines(page)).toEqual([]);
});
