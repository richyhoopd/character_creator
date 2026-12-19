import { expect, test } from '@playwright/test';
import { lines, signIn } from './helpers';

const FIGHTER = 'shadowdark:hO7KrvqDRH6kvftJ';

test('an invented sword changes the attack, and the hero gains a level', async ({ page }) => {
  await signIn(page);
  const made = await page.request.post('/api/characters', { data: { name: 'Wren', random: true, sources: [FIGHTER] } });
  expect(made.ok(), await made.text()).toBe(true);
  const { id } = await made.json() as { id: string };

  await page.goto('/#/library');
  await page.getByRole('link', { name: 'Create' }).tap();
  await page.getByRole('button', { name: 'Weapon', exact: true }).tap();
  await page.getByPlaceholder('Search by name').fill('longsw');
  await page.getByRole('button', { name: /^Longsword/ }).tap();
  await page.getByLabel('Name', { exact: true }).fill('Duskblade');
  await page.getByRole('button', { name: /^Damage/ }).tap();
  await page.getByRole('dialog').locator('button, label').filter({ hasText: /^d10/ }).first().tap();
  await page.getByRole('button', { name: 'Save', exact: true }).tap();
  await expect(page.getByRole('heading', { name: 'Duskblade' })).toBeVisible();

  const dialog = page.getByRole('dialog');
  await page.goto(`/#/characters/${id}`);
  await page.getByRole('button', { name: 'Actions', exact: true }).tap();
  await expect(page.getByRole('button', { name: /^Duskblade/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Gear', exact: true }).tap();
  await page.getByRole('button', { name: 'Add to gear' }).tap();
  await dialog.getByPlaceholder('Search by name').fill('duskbl');
  await dialog.getByRole('button', { name: /^Duskblade/ }).tap();
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: /^Duskblade/ }).tap();
  await dialog.getByRole('button', { name: 'Hold it' }).tap();
  // Full hands ask first.
  const ask = dialog.getByRole('button', { name: 'Put away and hold Duskblade' });
  const held = page.getByRole('button', { name: /^Duskblade.*In hand/ });
  await expect(ask.or(held).first()).toBeVisible();
  if (await ask.isVisible()) await ask.tap();
  await expect(held).toBeVisible();
  expect(await lines(page)).toEqual([]);
  await page.getByRole('button', { name: 'Actions', exact: true }).tap();
  await expect(page.getByRole('button', { name: /^Duskblade.*1d10.*damage/ })).toBeVisible();

  await page.getByRole('button', { name: 'Story', exact: true }).tap();
  await page.getByRole('button', { name: /^Level 1/ }).tap();
  await dialog.getByLabel('XP').fill('10');
  await dialog.getByRole('button', { name: 'Add', exact: true }).tap();
  await page.getByRole('link', { name: 'Level up to 2' }).or(page.getByRole('button', { name: 'Level up to 2' })).tap();
  await page.getByRole('button', { name: '5', exact: true }).tap();
  await page.getByRole('button', { name: 'Level up', exact: true }).tap();
  await expect(page.getByRole('heading', { name: 'Wren, level 2' })).toBeVisible();
  const now = await (await page.request.get(`/api/characters/${id}`)).json() as { character: { level: number; xp: number; hpGains: number[] } };
  expect(now.character.level).toBe(2);
  expect(now.character.hpGains).toHaveLength(2);
});
