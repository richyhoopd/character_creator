import { expect, type Locator, type Page } from '@playwright/test';

let players = 0;

/** A new player, signed in through the API, on an empty characters screen. */
export async function signIn(page: Page): Promise<string> {
  const name = `Player ${++players} ${Date.now() % 1e6}`;
  const answer = await page.request.post('/api/auth/register', { data: { name, pin: '135790' } });
  expect(answer.ok(), await answer.text()).toBe(true);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Characters' })).toBeVisible();
  return name;
}

/** Counts every press the page receives, whoever makes it. Call it when the counting starts. */
export async function countTaps(page: Page): Promise<() => Promise<number>> {
  await page.evaluate(() => {
    const w = window as unknown as { taps: number };
    w.taps = 0;
    addEventListener('click', () => { w.taps++; }, true);
  });
  return () => page.evaluate(() => (window as unknown as { taps: number }).taps);
}

/** The heroes the server keeps for the player. */
export async function heroes(page: Page): Promise<{ id: string; name: string }[]> {
  return (await page.request.get('/api/characters')).json();
}

export const heroName = (page: Page): Locator => page.getByRole('button', { name: /^Name / });

/** The number in a button such as "Hit points 6". */
export async function numberIn(button: Locator): Promise<number> {
  return Number(/-?\d+/.exec((await button.getAttribute('aria-label')) ?? '')?.[0]);
}

/** What has a line around it. Nothing should: parts are told apart by ground and space. */
export const lines = (page: Page): Promise<string[]> => page.evaluate(() =>
  [...document.body.querySelectorAll('*')].filter((e) => {
    const look = getComputedStyle(e);
    const lined = ['Top', 'Right', 'Bottom', 'Left'].some((side) => parseFloat(look.getPropertyValue(`border-${side.toLowerCase()}-width`)) > 0);
    return lined && e.getClientRects().length > 0;
  }).map((e) => `${e.tagName.toLowerCase()}.${e.className}`));
