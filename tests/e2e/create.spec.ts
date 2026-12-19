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

test('rolled hit points stay: when the rest is chosen, and when a finished hero is opened again', async ({ page }) => {
  await signIn(page);
  await page.getByRole('button', { name: /^I’ll choose/ }).tap();
  for (const [part, pick] of [['Ancestry', 'Dwarf'], ['Class', 'Fighter']] as const) {
    await page.getByRole('button', { name: new RegExp(`^${part}`) }).tap();
    await page.getByRole('dialog').getByRole('button', { name: new RegExp(`^${pick}`) }).tap();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
  // The scores are rolled. With this one there is always room to raise it.
  const [blank] = await heroes(page);
  const { character: { abilities } } = await (await page.request.get(`/api/characters/${blank!.id}`)).json();
  const set = await page.request.patch(`/api/characters/${blank!.id}`, { data: { abilities: { ...abilities, con: 10 } } });
  expect(set.ok()).toBe(true);
  await page.reload();
  await page.getByRole('button', { name: /^Roll hit points/ }).tap();
  // Dwarves roll twice and keep the best.
  const dialog = page.getByRole('dialog');
  for (const die of ['1', '2']) await dialog.getByRole('button', { name: die, exact: true }).tap();
  await dialog.getByRole('button', { name: 'Use it' }).tap();
  await expect(page.getByRole('button', { name: /^Roll hit points/ })).toHaveCount(0);
  const hp = page.getByRole('button', { name: /^Hit points/ });
  const con = page.getByRole('button', { name: /^Constitution/ });
  const gain = async () => {
    const [hero] = await heroes(page);
    const { character, sheet } = await (await page.request.get(`/api/characters/${hero!.id}`)).json();
    return { gain: character.hpGains[0] as number, con: sheet.abilities.con.mod as number, max: sheet.hpMax.value as number };
  };
  expect((await gain()).gain).toBe(2);

  await page.getByRole('button', { name: 'Choose the rest for me' }).tap();
  await expect(page.getByRole('heading', { name: 'Attacks' })).toBeVisible();
  const made = await gain();
  expect(made.gain).toBe(Math.max(2 + made.con, 1));
  expect(await numberIn(hp)).toBe(made.max);

  // Opened again, a higher CON no longer touches them.
  await page.goBack();
  await page.getByRole('list').getByRole('link').tap();
  await con.tap();
  for (let i = 0; i < 4; i++) await dialog.getByRole('button', { name: 'More' }).tap();
  await dialog.getByRole('button', { name: 'Save' }).tap();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Constitution 1[4-8], / })).toBeVisible();
  await page.reload();
  await expect(heroName(page)).toBeVisible();
  const after = await gain();
  expect(after.con).toBeGreaterThan(made.con);
  expect(after).toMatchObject({ gain: made.gain, max: made.max });
  expect(await numberIn(hp)).toBe(made.max);
});

test('the bar shows the ancestry and the class', async ({ page }) => {
  await signIn(page);
  await page.getByRole('button', { name: /^Make one for me/ }).tap();
  await expect(heroName(page)).toBeVisible();
  const pictures = page.locator('.hero-bar .picture');
  await expect(pictures).toHaveCount(2);
  const boxes = [];
  for (const picture of await pictures.all()) {
    await expect(picture).toBeInViewport({ ratio: 1 });
    boxes.push((await picture.boundingBox())!);
  }
  const name = (await heroName(page).boundingBox())!;
  for (const box of boxes) {
    expect(box.width).toBeGreaterThanOrEqual(20);
    expect(box.x + box.width).toBeLessThanOrEqual(name.x);
  }
  expect(boxes[1]!.width).toBeLessThan(boxes[0]!.width);
  expect((await page.locator('.hero-bar').boundingBox())!.height).toBeLessThanOrEqual(140);
});

test('the hero stays in sight while the page scrolls', async ({ page }) => {
  await signIn(page);
  await page.getByRole('button', { name: /^I’ll choose/ }).tap();
  const bar = [heroName(page), page.getByRole('button', { name: /^Hit points/ }), page.getByRole('button', { name: /^Armor class/ }),
    ...['Strength', 'Dexterity', 'Constitution', 'Intelligence', 'Wisdom', 'Charisma'].map((a) => page.getByRole('button', { name: new RegExp(`^${a}`) }))];
  const last = page.getByRole('button', { name: 'Remove hero' });
  const inSight = async (scrolled: number) => {
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(() => page.evaluate(() => Math.ceil(scrollY + innerHeight) >= document.documentElement.scrollHeight)).toBe(true);
    expect(await page.evaluate(() => scrollY)).toBeGreaterThan(scrolled);
    for (const part of bar) {
      await expect(part).toBeInViewport({ ratio: 1 });
      const box = (await part.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
      // In the viewport is not enough: the title or a row may lie over it.
      await part.tap({ trial: true, timeout: 2000 });
    }
    await last.tap({ timeout: 2000 });
    await expect(page.getByRole('dialog', { name: /^Remove / })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  };
  // Unfinished, with the main action at the bottom, and then finished.
  await expect(heroName(page)).toBeVisible();
  await inSight(40);
  await page.getByRole('button', { name: 'Choose the rest for me' }).tap();
  await expect(page.getByRole('heading', { name: 'Attacks' })).toBeVisible();
  await inSight(300);
  // Going back up by keyboard, the focused row is never under the bar.
  const foot = await page.evaluate(() => document.querySelector('.hero-bar')!.getBoundingClientRect().bottom);
  await last.focus();
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Shift+Tab');
    const top = await page.evaluate(() => (document.activeElement!.closest('.hero-parts') ? document.activeElement!.getBoundingClientRect().top : null));
    if (top !== null) expect(top).toBeGreaterThanOrEqual(foot);
  }
  // What opens lies over the bar, not under it.
  await page.getByRole('button', { name: /^Ancestry/ }).tap();
  await page.getByRole('button', { name: 'Change ancestry' }).tap();
  await page.getByRole('dialog').getByRole('searchbox').tap();
  await expect(page.getByRole('dialog').getByRole('searchbox')).toBeFocused();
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
