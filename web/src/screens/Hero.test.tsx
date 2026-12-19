import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { CharacterData } from '../../../shared/engine/build';
import { App } from '../App';
import { ASH, CREATION, LIBRARY } from '../test/heroes';
import { entry, fakeServer } from '../test/server';

const open = (over: Partial<CharacterData> = {}) => {
  const server = fakeServer({ content: LIBRARY, characters: { ash: { ...ASH, ...over } } });
  location.hash = '#/characters/ash';
  render(<App />);
  return server;
};
const button = (name: string | RegExp) => screen.findByRole('button', { name });
const tab = async (name: string) => fireEvent.click(await button(name));
const sheet = () => within(screen.getByRole('dialog'));

it('shows every part, and each is a button', async () => {
  open();
  for (const name of [
    'Name Ash', 'Hit points 6', /^Armor class \d+$/, 'Strength 12, +1', 'Dexterity 10, +0', 'Constitution 10, +0', 'Intelligence 10, +0',
    'Wisdom 10, +0', 'Charisma 10, +0', /^Old club.*\+1/, /^Strong/,
  ]) expect(await button(name)).toBeVisible();
  await tab('Gear');
  for (const name of [/^Old club.*In hand/, /^Coins.*12 gp 3 sp/]) expect(await button(name)).toBeVisible();
  await tab('Story');
  for (const name of [/^Ancestry.*Marsh folk/, /^Class.*Torchbearer/, /^Background.*Ferry keeper/, /^Alignment.*Neutral/]) expect(await button(name)).toBeVisible();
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
  await tab('Story');
  fireEvent.click(await button(/^Ancestry/));
  expect(sheet().getByText('Born in the reeds.')).toBeVisible();
  fireEvent.click(sheet().getByRole('button', { name: 'Change ancestry' }));
  fireEvent.click(sheet().getByRole('button', { name: /Hill folk/ }));
  expect(await button(/^Ancestry.*Hill folk/)).toBeVisible();
  expect(server.characters.ash!.sources.toSorted()).toEqual(['t:class', 't:folk2', 't:past']);
});

const changeTalent = async (to: string) => {
  await tab('Story');
  fireEvent.click(await button(/^Talent/));
  fireEvent.click(sheet().getByRole('button', { name: new RegExp(`^${to}`) }));
};

const rollHp = async (die: number) => {
  fireEvent.click(await button(/^Roll hit points/));
  fireEvent.click(sheet().getByRole('button', { name: String(die) }));
  fireEvent.click(sheet().getByRole('button', { name: 'Use it' }));
};
const leaveAndComeBack = async () => {
  location.hash = '#/';
  await button(/^Make one for me/);
  location.hash = '#/characters/ash';
  await button('Name Ash');
};

it('keeps the hit die that was rolled when CON changes', async () => {
  const server = open({ hpGains: [] });
  await rollHp(6);
  expect(await button('Hit points 6')).toBeVisible();
  await changeTalent('Hardy');
  // The d8 showed 6, and CON 14 adds 2.
  expect(await button('Hit points 8')).toBeVisible();
  await changeTalent('Strong');
  expect(await button('Hit points 6')).toBeVisible();
  expect(server.characters.ash!.hpGains).toEqual([6]);
});

it('brings hit points up to date when the connection was lost in between', async () => {
  const server = open({ hpGains: [] });
  await rollHp(6);
  await button('Hit points 6');
  server.unheard = '/api/characters/ash/choices';
  await changeTalent('Hardy');
  await waitFor(() => expect(server.unheard).toBeNull());
  fireEvent.click(await button('Try again'));
  expect(await button('Hit points 8')).toBeVisible();
});

it('keeps the dice when the answer to the roll was lost', async () => {
  const server = open({ hpGains: [] });
  await button(/^Roll hit points/);
  server.unheard = '/api/characters/ash/choices';
  await rollHp(6);
  await waitFor(() => expect(server.unheard).toBeNull());
  fireEvent.click(await button('Try again'));
  await button('Hit points 6');
  await changeTalent('Hardy');
  expect(await button('Hit points 8')).toBeVisible();
});

it('leaves hit points alone when CON changes on a hero made before', async () => {
  const server = open();
  await changeTalent('Hardy');
  expect(await button('Constitution 14, +2')).toBeVisible();
  await waitFor(() => expect(server.characters.ash!.choices['t:class/0']).toEqual(['t:hardy']));
  expect(await button('Hit points 6')).toBeVisible();
  expect(server.characters.ash!.hpGains).toEqual([6]);
});

it('a finished hero keeps its hit points once it was left', async () => {
  const server = open({ hpGains: [] });
  await rollHp(6);
  await button('Hit points 6');
  await leaveAndComeBack();
  await changeTalent('Hardy');
  expect(await button('Constitution 14, +2')).toBeVisible();
  fireEvent.click(await button('Name Ash'));
  fireEvent.change(sheet().getByLabelText('Name'), { target: { value: 'Sorrel' } });
  fireEvent.click(sheet().getByRole('button', { name: 'Save' }));
  await button('Name Sorrel');
  expect(server.characters.ash!.hpGains).toEqual([6]);
});

it('an unfinished hero goes on where it was left', async () => {
  open({ hpGains: [], alignment: '' });
  await rollHp(6);
  await button('Hit points 6');
  await leaveAndComeBack();
  await changeTalent('Hardy');
  expect(await button('Hit points 8')).toBeVisible();
});

it('choosing the rest keeps the dice that were rolled and the extra spells', async () => {
  for (const die of [1, 5, 8]) {
    const server = open({ choices: {}, hpGains: [], inventory: [], gp: 0, sp: 0, extraSpells: ['t:glow'] });
    await rollHp(die);
    await button(`Hit points ${die}`);
    fireEvent.click(await button('Choose the rest for me'));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Choose the rest for me' })).toBeNull());
    const c = server.characters.ash!;
    expect(c.hpGains).toEqual([die + (c.choices['t:class/0']![0] === 't:hardy' ? 2 : 0)]);
    expect(c.extraSpells).toEqual(['t:glow']);
    cleanup();
  }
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
  await tab('Story');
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

it('shows that hit points are not rolled yet, and offers the roll', async () => {
  open({ hpGains: [] });
  fireEvent.click(await button('Hit points, not rolled yet'));
  expect(sheet().getByText('Not rolled yet.')).toBeVisible();
  fireEvent.click(sheet().getByRole('button', { name: 'Roll' }));
  fireEvent.click(sheet().getByRole('button', { name: '5' }));
  fireEvent.click(sheet().getByRole('button', { name: 'Use it' }));
  expect(await button('Hit points 5')).toBeVisible();
});

it('asks for a class before hit points', async () => {
  open({ hpGains: [], sources: ['t:folk', 't:past'], choices: {} });
  fireEvent.click(await button('Hit points, not rolled yet'));
  expect(sheet().getByText(/^Choose a class first/)).toBeVisible();
  fireEvent.click(sheet().getByRole('button', { name: 'Choose a class' }));
  expect(sheet().getByRole('button', { name: /Torchbearer/ })).toBeVisible();
});

it('links to new abilities and other gear before the first game only', async () => {
  open();
  await tab('Story');
  expect(await screen.findByRole('link', { name: 'Roll abilities again' })).toHaveAttribute('href', '#/characters/ash/abilities?only=1');
  await tab('Gear');
  expect(screen.getByRole('link', { name: 'Change gear' })).toHaveAttribute('href', '#/characters/ash/gear?only=1');
  cleanup();
  open({ xp: 1 });
  await tab('Story');
  expect(screen.queryByRole('link', { name: 'Roll abilities again' })).toBeNull();
  await tab('Gear');
  expect(screen.queryByRole('link', { name: 'Change gear' })).toBeNull();
});

it('goes on step by step with a hero that is not finished', async () => {
  open({ hpGains: [] });
  expect(await screen.findByRole('link', { name: 'Step by step' })).toHaveAttribute('href', '#/characters/ash/class');
});

it('shows a thing once when the rules list it twice, and never says "Choose 1"', async () => {
  const server = fakeServer({
    content: [...LIBRARY, ...CREATION, entry('t:charge', 'Charge'), entry('t:charge2', 'Charge', { kind: 'class-ability' }),
      entry('t:rider', 'Rider', { kind: 'class', hitDie: 'd8', grants: [{ ref: 't:charge' }, { ref: 't:charge2' }, { rollOn: 'c:guard-table' }] })],
    characters: { ash: { ...ASH, sources: ['t:rider', 't:folk', 't:past'], choices: { 't:rider/2': ['9'], 't:rider/2/9/0': ['str', 'str'] } } },
  });
  location.hash = '#/characters/ash';
  render(<App />);
  await tab('Actions');
  expect(await screen.findAllByRole('button', { name: /^Charge/ })).toHaveLength(1);
  await tab('Story');
  expect(screen.queryByText(/Choose 1/)).toBeNull();
  expect(screen.queryByText(/Class Talents/)).toBeNull();
  expect(server.characters.ash).toBeDefined();
});

it('has a picture on every row', async () => {
  open();
  await tab('Gear');
  expect((await button(/^Coins/)).querySelector('.picture')).not.toBeNull();
  await tab('Story');
  for (const name of [/^Alignment/, /^Talent/]) expect((await button(name)).querySelector('.picture')).not.toBeNull();
  fireEvent.click(await button(/^Alignment/));
  for (const row of sheet().getAllByRole('button', { name: /Lawful|Neutral|Chaotic/ })) expect(row.querySelector('.picture')).not.toBeNull();
});
