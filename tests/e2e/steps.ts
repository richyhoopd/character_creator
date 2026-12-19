import { expect, type Page } from '@playwright/test';

/** The same dice every time. The 16 bytes of an id stay random. */
export const fixedDice = (page: Page, seed: number): Promise<unknown> => page.addInitScript((start) => {
  let state = start;
  const real = crypto.getRandomValues.bind(crypto);
  crypto.getRandomValues = ((array: Uint32Array<ArrayBuffer>) => {
    if (array.byteLength === 16) return real(array);
    for (let i = 0; i < array.length; i++) {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      array[i] = (t ^ (t >>> 14)) >>> 0;
    }
    return array;
  }) as typeof crypto.getRandomValues;
}, seed);

export const at = (page: Page, step: string) => expect(page.getByRole('heading', { level: 1, name: step, exact: true })).toBeVisible();

/** Opens a card and takes it. */
export async function be(page: Page, name: string): Promise<void> {
  const card = page.getByRole('button', { name: new RegExp(`^${name} `) }).first();
  await card.tap();
  await page.getByRole('button', { name: new RegExp(`^Be an? ${name}$`, 'i') }).tap();
}

/** Answers whatever the step asks, the first thing that can be taken, until the step named `next` is there. */
export async function answerAll(page: Page, next: string, look?: (title: string) => Promise<void>): Promise<void> {
  const asked = page.locator('.asked');
  const arrived = page.getByRole('heading', { level: 1, name: next, exact: true });
  for (let turn = 0; turn < 15; turn++) {
    await expect(arrived.or(asked).first()).toBeVisible();
    if (await arrived.isVisible()) return;
    // A new question is a new element, so the mark goes when this one is answered.
    await asked.locator('> :last-child').evaluate((e) => { (e as HTMLElement).dataset.answered = 'no'; });
    await look?.(await asked.getByRole('heading').first().innerText());
    const spread = asked.locator('.spread-one:enabled');
    const several = asked.locator('.row-link[aria-pressed="false"]');
    const use = asked.locator('.several-use button');
    const roll = asked.getByRole('button', { name: /^Roll/ });
    if (await spread.count()) await spread.first().tap();
    else if (await several.count()) {
      await several.first().tap();
      const count = Number(/of (\d+)/.exec(await use.innerText())![1]);
      for (let i = 1; i < count; i++) await several.first().tap();
      await use.tap();
    } else if (await roll.count()) await roll.first().tap();
    else await asked.locator('.row-link').first().tap();
    await expect(page.locator('[data-answered]')).toHaveCount(0);
  }
  throw new Error(`still asking before ${next}`);
}
