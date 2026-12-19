import { expect, test } from '@playwright/test';
import { countTaps, lines, signIn } from './helpers';

test('a weapon from one that exists, in at most eight taps', async ({ page }) => {
  await signIn(page);
  await page.goto('/#/library');
  await expect(page.getByRole('link', { name: 'Create' })).toBeVisible();
  const taps = await countTaps(page);

  await page.getByRole('link', { name: 'Create' }).tap();
  await page.getByRole('button', { name: 'Weapon', exact: true }).tap();
  expect(await lines(page)).toEqual([]);
  await page.getByPlaceholder('Search by name').tap();
  await page.getByPlaceholder('Search by name').fill('longsw');
  await page.getByRole('button', { name: /^Longsword/ }).tap();
  await page.getByLabel('Name', { exact: true }).tap();
  await page.getByLabel('Name', { exact: true }).fill('Moonblade');
  expect(await lines(page)).toEqual([]);
  await page.getByRole('button', { name: /^Damage/ }).tap();
  await page.getByRole('dialog').locator('button, label').filter({ hasText: /^d10/ }).first().tap();
  await page.getByRole('button', { name: 'Save', exact: true }).tap();

  await expect(page.getByRole('heading', { name: 'Moonblade' })).toBeVisible();
  const used = await taps();
  console.log(`taps for the weapon: ${used}`);
  expect(used).toBeGreaterThan(0);
  expect(used).toBeLessThanOrEqual(8);

  await page.getByRole('button', { name: 'Try it on a hero' }).tap();
  await expect(page.getByRole('dialog').getByText(/Moonblade/).first()).toBeVisible();
});
