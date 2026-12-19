import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { CharacterData } from '../../../shared/engine/build';
import { App } from '../App';
import { ASH, LIBRARY } from '../test/heroes';
import { fakeServer } from '../test/server';

const open = (over: Partial<CharacterData> = {}) => {
  const server = fakeServer({ content: LIBRARY, characters: { ash: { ...ASH, ...over } } });
  location.hash = '#/characters/ash';
  render(<App />);
  return server;
};
const button = (name: string | RegExp) => screen.findByRole('button', { name });
const sheet = () => within(screen.getByRole('dialog'));

it('shows every part, and each is a button', async () => {
  open();
  for (const name of [
    'Name Ash', 'Hit points 6', /^Armor class \d+$/, 'Strength 12, +1', 'Dexterity 10, +0', 'Constitution 10, +0', 'Intelligence 10, +0',
    'Wisdom 10, +0', 'Charisma 10, +0', /^Ancestry.*Marsh folk/, /^Class.*Torchbearer/, /^Background.*Ferry keeper/, /^Alignment.*Neutral/,
    /^Old club.*\+1/, /^Strong/, /^Old club.*In hand/, /^Coins.*12 gp 3 sp/,
  ]) expect(await button(name)).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Another one' })).toBeNull();
});

it('lists gear as gear, not as a talent', async () => {
  open();
  await button(/^Strong/);
  const talents = screen.getByRole('heading', { name: 'Talents' }).closest('section')!;
  expect(within(talents).getAllByRole('button')).toHaveLength(1);
  expect(within(talents).getByRole('button', { name: /^Strong/ })).toBeVisible();
});

it('says how far an attack reaches', async () => {
  open();
  expect(await button(/^Old club.*damage, close/)).toBeVisible();
});

it('opens a number to the parts it is made of', async () => {
  open();
  fireEvent.click(await button('Strength 12, +1'));
  expect(sheet().getByText('Strong')).toBeVisible();
});

it('changes the name', async () => {
  const server = open();
  fireEvent.click(await button('Name Ash'));
  fireEvent.change(sheet().getByLabelText('Name'), { target: { value: 'Sorrel' } });
  fireEvent.click(sheet().getByRole('button', { name: 'Save' }));
  expect(await button('Name Sorrel')).toBeVisible();
  expect(server.characters.ash!.name).toBe('Sorrel');
});

it('reads about the ancestry, then changes only that', async () => {
  const server = open();
  fireEvent.click(await button(/^Ancestry/));
  expect(sheet().getByText('Born in the reeds.')).toBeVisible();
  fireEvent.click(sheet().getByRole('button', { name: 'Change ancestry' }));
  fireEvent.click(sheet().getByRole('button', { name: /Hill folk/ }));
  expect(await button(/^Ancestry.*Hill folk/)).toBeVisible();
  expect(server.characters.ash!.sources.toSorted()).toEqual(['t:class', 't:folk2', 't:past']);
});

const changeTalent = async (to: string) => {
  fireEvent.click(await button(/^Talent/));
  fireEvent.click(sheet().getByRole('button', { name: new RegExp(`^${to}`) }));
};

it('keeps the hit die that was rolled when CON changes', async () => {
  const server = open();
  await changeTalent('Hardy');
  // The d8 showed 6, and CON 14 adds 2.
  expect(await button('Hit points 8')).toBeVisible();
  await changeTalent('Strong');
  expect(await button('Hit points 6')).toBeVisible();
  expect(server.characters.ash!.hpGains).toEqual([6]);
});

it('brings hit points up to date on the next visit when the connection was lost in between', async () => {
  const server = open();
  await button('Hit points 6');
  server.unheard = '/api/characters/ash/choices';
  await changeTalent('Hardy');
  await waitFor(() => expect(server.unheard).toBeNull());
  fireEvent.click(await button('Try again'));
  expect(await button('Hit points 8')).toBeVisible();
});

it('asks for hit points when the class has another die', async () => {
  const server = open({ hpGains: [] });
  fireEvent.click(await button(/^Roll hit points/));
  fireEvent.click(sheet().getByRole('button', { name: '7' }));
  fireEvent.click(sheet().getByRole('button', { name: 'Use it' }));
  expect(await button('Hit points 7')).toBeVisible();
  expect(server.characters.ash!.hpGains).toEqual([7]);
});

it('finishes a hero without changing what is there', async () => {
  const server = open({ choices: {}, hpGains: [] });
  fireEvent.click(await button('Choose the rest for me'));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Choose the rest for me' })).toBeNull());
  expect(server.characters.ash).toMatchObject({ name: 'Ash', gp: 12, inventory: ASH.inventory });
  expect(server.characters.ash!.hpGains).toHaveLength(1);
});

it('removes a hero only after asking', async () => {
  const server = open();
  fireEvent.click(await button('Remove hero'));
  expect(server.characters.ash).toBeDefined();
  fireEvent.click(sheet().getByRole('button', { name: 'Remove' }));
  expect(await button(/^Make one for me/)).toBeVisible();
  expect(server.characters.ash).toBeUndefined();
});

it('says so when the hero does not exist', async () => {
  fakeServer({ content: LIBRARY });
  location.hash = '#/characters/nobody';
  render(<App />);
  expect(await screen.findByText('This hero is not here')).toBeVisible();
});
