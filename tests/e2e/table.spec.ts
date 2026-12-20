import { expect, test } from '@playwright/test';
import { lines, numberIn } from './helpers';
import {
  addPerson, adjust, ask, cast, endSession, endTurn, expectOutcome, FIGHTER, finish, gainGold, gainXp, heroOf, hp, joinTable,
  openTable, person, playerWith, PRIEST, startSession,
} from './table';

const HOLY_WEAPON = 'shadowdark:55VYMMlUp2BhYyeR';
const WARDING_WORD = {
  kind: 'spell', name: 'Warding Word', text: 'A word that turns blades away.', tags: [],
  spell: { tier: 1, lists: [PRIEST], range: 'touch', duration: { type: 'rounds', value: 5 }, target: 'one', outcome: 'none', applies: [{ key: 'attributes.ac.value', op: 'add', value: 2 }] },
};

test('two phones and somebody without one play a whole session', async ({ page: ana, browser }) => {
  test.slow();
  const anaHero = await playerWith(ana, { name: 'Ana', sources: [PRIEST] });
  const { content } = await ask<{ content: { id: string } }>(ana, 'POST', '/content', WARDING_WORD);
  await ask(ana, 'PATCH', `/characters/${anaHero}`, { extraSpells: [content.id, HOLY_WEAPON] });
  // The app loads its library once. A spell made on the phone is put in it; this one came past the app.
  await ana.reload();
  let phone = await browser.newContext();
  let ben = await phone.newPage();
  const benHero = await playerWith(ben, { name: 'Ben', sources: [FIGHTER] });
  const [anaBefore, benBefore] = [await heroOf(ana, anaHero), await heroOf(ben, benHero)];

  const code = await openTable(ana);
  await joinTable(ben, code);
  await expect(person(ana, 'Ben')).toContainText('With a phone');
  await addPerson(ana, 'Bram');
  await expect(person(ben, 'Bram')).toBeVisible();
  await startSession(ana);
  await expect(endTurn(ana)).toBeVisible();
  await expect(endTurn(ben)).toBeVisible();
  expect(await lines(ben)).toEqual([]);

  // A spell on the other phone arrives there by itself. The mark is gone if the page loads again.
  const armor = ben.getByRole('button', { name: /^AC \d+$/ });
  const before = await numberIn(armor);
  await ben.evaluate(() => { document.body.dataset.sameLoad = 'yes'; });
  await cast(ana, 'Warding Word', 'Ben');
  await expectOutcome(ana, 'Success');
  await expect(ben.getByRole('button', { name: `AC ${before + 2}`, exact: true })).toBeVisible();
  expect(await ben.evaluate(() => document.body.dataset.sameLoad)).toBe('yes');
  await expect(ana.getByText('Read aloud')).toHaveCount(0);
  await finish(ana);

  // A tap on the picture shows all of a hero, and a tap on a person shows theirs. Bram has none.
  await ana.getByRole('button', { name: 'See all of Ana' }).tap();
  await expect(ana.getByRole('heading', { level: 2, name: 'Ana' })).toBeVisible();
  await ana.getByRole('button', { name: 'Back' }).tap();
  await ana.getByRole('button', { name: 'The table', exact: true }).tap();
  await expect(ana.getByRole('button', { name: /^Bram/ })).toHaveCount(0);
  await ana.getByRole('button', { name: /^Ben/ }).tap();
  await expect(ana.getByRole('heading', { level: 2, name: 'Ben' })).toBeVisible();
  await ana.getByRole('button', { name: `Armor class ${before + 2}` }).tap();
  await ana.getByRole('dialog').getByRole('button', { name: 'Close' }).tap();
  await ana.getByRole('button', { name: 'Back' }).tap();
  await ana.getByRole('dialog').getByRole('button', { name: 'Close' }).tap();

  // Bram has no phone, so Ana reads it aloud.
  await cast(ana, 'Warding Word', 'Bram');
  await expect(ana.getByText('“Tell Bram: +2 AC for 5 rounds.”')).toBeVisible();
  expect(await lines(ana)).toEqual([]);
  await finish(ana);

  // Ben's phone goes away, and what happens meanwhile is there when it comes back.
  const kept = await phone.storageState();
  await phone.close();
  await ana.getByRole('button', { name: 'The table', exact: true }).tap();
  await expect(person(ana, 'Ben')).toContainText('Phone away');
  await ana.getByRole('dialog').getByRole('button', { name: 'Close' }).tap();
  await cast(ana, 'Holy Weapon', 'Ben');
  await expectOutcome(ana, 'Success');
  await finish(ana);
  phone = await browser.newContext({ storageState: kept });
  ben = await phone.newPage();
  await ben.goto('/');
  await ben.getByRole('link', { name: new RegExp(`^Back to table ${code}`) }).tap();
  await expect(ben.getByRole('button', { name: 'End Holy Weapon', exact: true })).toBeVisible();
  await expect(ben.getByRole('button', { name: `AC ${before + 2}`, exact: true })).toBeVisible();

  const full = await numberIn(hp(ben));
  await adjust(ben, hp(ben), /^HP/, 1, 'Damage');
  await expect(ben.getByRole('button', { name: `HP ${full - 1} of ${full}` })).toBeVisible();
  await gainXp(ana, 2);
  await gainGold(ana, 7);
  await gainXp(ben, 3);
  await gainGold(ben, 12);
  await expect(ben.getByRole('button', { name: /^Coins/ })).toContainText(`${benBefore.character.gp + 12} gold`);

  await endSession(ana);
  for (const page of [ana, ben]) {
    await expect(page.getByRole('heading', { name: 'The session is over' })).toBeVisible();
    await expect(page.getByText('+2 XP, +7 gold')).toBeVisible();
    await expect(page.getByText('+3 XP, +12 gold')).toBeVisible();
  }
  for (const [page, id, was, xp, gp] of [[ana, anaHero, anaBefore, 2, 7], [ben, benHero, benBefore, 3, 12]] as const) {
    const { character } = await heroOf(page, id);
    expect(character).toMatchObject({ xp: was.character.xp + xp, gp: was.character.gp + gp });
    await page.getByRole('link', { name: 'See your hero' }).tap();
    await expect(page.getByRole('heading', { name: id === anaHero ? 'Ana' : 'Ben' }).first()).toBeVisible();
  }

  // The wound and the spells stay behind: the next session starts fresh.
  await openTable(ben);
  await startSession(ben);
  await expect(ben.getByRole('button', { name: `HP ${full} of ${full}` })).toBeVisible();
  await expect(ben.getByRole('button', { name: `AC ${before}`, exact: true })).toBeVisible();
  await phone.close();
});
