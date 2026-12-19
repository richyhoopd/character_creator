import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { CharacterData, OwnedItem } from '../../../shared/engine/build';
import { App } from '../App';
import { ASH, CREATION, LIBRARY } from '../test/heroes';
import { entry, fakeServer } from '../test/server';

const KEEN = entry('t:keen', 'Keen edge', { effects: [{ key: 'roll.attack.damage.all', op: 'add', value: 2, scope: 'this' }] });
const NOVICE = entry('t:novice', 'Level 0', { kind: 'class', tags: ['level-0'] });
const item = (id: string, contentId: string, over: Partial<OwnedItem> = {}): OwnedItem =>
  ({ id, contentId, mods: [], quantity: 1, grip: null, broken: false, stashed: false, ...over });
const open = (over: Partial<CharacterData> = {}, path = '#/characters/ash') => {
  const server = fakeServer({ content: [...LIBRARY, ...CREATION, KEEN, NOVICE], characters: { ash: { ...ASH, ...over } } });
  location.hash = path;
  render(<App />);
  return server;
};
const tap = async (name: string | RegExp) => fireEvent.click(await screen.findByRole('button', { name }));
const sheet = () => within(screen.getByRole('dialog'));
const sent = (server: { requests: string[] }, what: string) => server.requests.filter((r) => r.includes(what)).length;

it('shows a level 0 hero without gear the way to level 1', async () => {
  open({ level: 0, sources: ['t:novice', 't:folk', 't:past'], choices: {}, hpGains: [], gp: 0, sp: 0, cp: 0, inventory: [] });
  const link = await screen.findByRole('link', { name: 'Level up to 1' });
  expect(link).toHaveAttribute('href', '#/characters/ash/level-up');
  expect(screen.queryByRole('button', { name: 'Choose the rest for me' })).toBeNull();
});

it('asks what to put away, and puts away only that', async () => {
  const server = open({ inventory: [item('i1', 't:club', { grip: 'one' }), item('i2', 'c:maul'), item('i3', 'c:coat', { grip: 'worn' })] });
  await tap('Gear');
  await tap(/^Great maul/);
  await tap('Use both hands');
  expect(sheet().getByText('Old club')).toBeVisible();
  expect(server.characters.ash!.inventory.map((i) => i.grip)).toEqual(['one', null, 'worn']);
  await tap('Put away and hold Great maul');
  await waitFor(() => expect(server.characters.ash!.inventory.map((i) => i.grip)).toEqual([null, 'two', 'worn']));
});

it('shows the attack a power changed', async () => {
  const server = open();
  await tap('Gear');
  await tap(/^Old club/);
  await tap('Add a power');
  await tap(/^Keen edge/);
  await waitFor(() => expect(server.characters.ash!.inventory[0]!.mods).toEqual(['t:keen']));
  await tap('Close');
  await tap('Actions');
  expect(await screen.findByRole('button', { name: /^Old club.*1d4 ?\+ ?2 damage/ })).toBeVisible();
});

it('adds coins once when the answer is lost', async () => {
  const server = open();
  await tap('Gear');
  await tap(/^Coins/);
  fireEvent.change(sheet().getByLabelText('Gold'), { target: { value: '5' } });
  server.unheard = '/api/characters/ash/coins';
  fireEvent.click(sheet().getByRole('button', { name: 'Add' }));
  await tap('Try again');
  expect(await screen.findByRole('button', { name: /^Coins.*17 gp/ })).toBeVisible();
  expect(sent(server, '/coins')).toBe(1);
  expect(server.characters.ash!.gp).toBe(17);
});

it('uses up the last one, and once only when the answer is lost', async () => {
  const server = open({ inventory: [item('i1', 'c:rope', { quantity: 3 })] });
  await tap('Gear');
  await tap(/^Long rope/);
  server.unheard = '/api/characters/ash/items/i1';
  await tap('Use one');
  await waitFor(() => expect(server.unheard).toBeNull());
  fireEvent.click(await screen.findByRole('button', { name: 'Try again', hidden: true }));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Try again', hidden: true })).toBeNull());
  expect(server.characters.ash!.inventory[0]!.quantity).toBe(2);
});

it('gains one level when the answer is lost', async () => {
  const server = open({ xp: 25 }, '#/characters/ash/level-up');
  await tap('5');
  server.unheard = '/api/characters/ash/level-up';
  await tap('Level up');
  await tap('Try again');
  expect(await screen.findByRole('heading', { name: /^Ash, level 2$/ })).toBeVisible();
  expect(server.characters.ash).toMatchObject({ level: 2, hpGains: [6, 5] });
  expect(sent(server, '/level-up')).toBe(1);
});

it('shows the hero as it is when another phone raised it', async () => {
  const server = open({ xp: 25 }, '#/characters/ash/level-up');
  await tap('5');
  server.characters.ash = { ...server.characters.ash!, level: 2, xp: 0, hpGains: [6, 1] };
  await tap('Level up');
  expect(await screen.findByText(/already raised to level 2/)).toBeVisible();
  expect(server.characters.ash).toMatchObject({ level: 2, hpGains: [6, 1] });
});
