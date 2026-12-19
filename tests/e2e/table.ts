// What people do at a table, as presses on their phones. Dice are always typed, so every result is known.
import { expect, type Locator, type Page } from '@playwright/test';
import { signIn } from './helpers';

export const PRIEST = 'shadowdark:oZWzXx1WRLg286zD';
export const FIGHTER = 'shadowdark:hO7KrvqDRH6kvftJ';

type View = { id: string; character: { xp: number; gp: number; inventory: { id: string; contentId: string; grip: string | null }[] } };

/** The answer of the API to the player of this phone. */
export async function ask<T>(page: Page, method: 'GET' | 'POST' | 'PATCH', path: string, data?: object): Promise<T> {
  const answer = await page.request.fetch(`/api${path}`, { method, ...(data && { data }) });
  expect(answer.ok(), `${method} ${path}: ${await answer.text()}`).toBe(true);
  return answer.json();
}

export const heroOf = (page: Page, id: string) => ask<View>(page, 'GET', `/characters/${id}`);

/** A new player with one hero, ready to play. */
export async function playerWith(page: Page, hero: { name: string; sources: string[]; extraSpells?: string[] }): Promise<string> {
  await signIn(page);
  const { extraSpells, ...rest } = hero;
  // The same modifiers every time: WIS +4 makes an 11 enough for the spells here, CON +2 gives hit points to lose.
  const { id } = await ask<View>(page, 'POST', '/characters', { ...rest, random: true, abilities: { str: 14, dex: 10, con: 14, int: 10, wis: 18, cha: 10 } });
  if (extraSpells) await ask(page, 'PATCH', `/characters/${id}`, { extraSpells });
  return id;
}

/** Puts a new weapon in empty hands. */
export async function arm(page: Page, hero: string, contentId: string): Promise<void> {
  const { character } = await ask<View>(page, 'POST', `/characters/${hero}/items`, { contentId });
  for (const i of character.inventory.filter((x) => x.grip === 'one' || x.grip === 'two')) {
    await ask(page, 'PATCH', `/characters/${hero}/items/${i.id}`, { grip: null });
  }
  await ask(page, 'PATCH', `/characters/${hero}/items/${character.inventory.findLast((i) => i.contentId === contentId)!.id}`, { grip: 'one' });
}

/** Opens a table with the only hero of this phone, and gives its code. */
export async function openTable(page: Page): Promise<string> {
  await page.goto('/#/table');
  await page.getByRole('button', { name: 'Open a table' }).tap();
  const code = page.getByRole('region', { name: /^Code / });
  await expect(code).toBeVisible();
  return (await code.getAttribute('aria-label'))!.replace('Code', '').replaceAll(' ', '');
}

export async function joinTable(page: Page, code: string): Promise<void> {
  await page.goto('/#/table');
  await page.getByLabel('Code', { exact: true }).fill(code);
  await page.getByRole('button', { name: 'Join', exact: true }).tap();
  await expect(page.getByText('Who is here')).toBeVisible();
}

/** The row of somebody in the list of people, with or without " (you)". */
export const person = (page: Page, name: string): Locator => page.getByRole('listitem').filter({ hasText: new RegExp(`^${name}( \\(you\\))?(At the table|With a phone|Phone away)`) });

/** Somebody who plays without a phone. */
export async function addPerson(page: Page, name: string): Promise<void> {
  await page.getByLabel('Somebody without a phone').fill(name);
  await page.getByRole('button', { name: 'Add', exact: true }).tap();
  await expect(person(page, name)).toContainText('At the table');
}

export const startSession = (page: Page) => page.getByRole('button', { name: 'Start the session' }).tap();
export const hp = (page: Page) => page.getByRole('button', { name: /^HP \d+ of \d+$/ });
export const endTurn = (page: Page) => page.getByRole('button', { name: 'End my turn' });

/** Types the same number on every die the app asks for, and hands the roll over. */
export async function roll(page: Page, title: string | RegExp, value: number): Promise<void> {
  const dice = page.getByRole('region', { name: title });
  await expect(dice).toBeVisible();
  for (const die of await dice.getByRole('textbox').all()) await die.fill(String(value));
  await dice.getByRole('button', { name: 'Next', exact: true }).tap();
}

/** Chooses a spell and who gets it, and rolls a success that is not a critical one. The result stays on the screen. */
export async function cast(page: Page, spell: string, on: string): Promise<void> {
  await page.getByRole('button', { name: new RegExp(`^${spell}`) }).tap();
  await page.getByRole('group', { name: 'On whom' }).getByRole('button', { name: on, exact: true }).tap();
  await roll(page, `Cast ${spell}`, 15);
}

export async function expectOutcome(page: Page, word: string): Promise<void> {
  await expect(page.getByRole('status').getByRole('heading', { name: word, exact: true })).toBeVisible();
}

/** Away from the result, back to the game. */
export async function finish(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Done', exact: true }).tap();
}

/** Changes a number the player keeps by hand. `open` is the button that shows it. */
export async function adjust(page: Page, open: Locator, field: RegExp, amount: number, button: string): Promise<void> {
  await open.tap();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(field).fill(String(amount));
  await dialog.getByRole('button', { name: button, exact: true }).tap();
  await expect(dialog).toHaveCount(0);
}
export const gainGold = (page: Page, amount: number) => adjust(page, page.getByRole('button', { name: /^Coins/ }), /^Gold/, amount, 'Add');
export const gainXp = (page: Page, amount: number) => adjust(page, page.getByRole('button', { name: /^Experience/ }), /^XP/, amount, 'Add');

/** The host ends it for everybody. */
export async function endSession(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'The table', exact: true }).tap();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'End the session' }).tap();
  await dialog.getByRole('button', { name: 'End it' }).tap();
  await expect(page.getByRole('heading', { name: 'The session is over' })).toBeVisible();
}
