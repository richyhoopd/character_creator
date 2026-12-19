import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { App } from '../App';
import { entry, fakeServer, person } from '../test/server';
import { wideScreen } from '../test/setup';

const tap = async (name: string | RegExp) => fireEvent.click(await screen.findByRole('button', { name }));
const open = async (name: string | RegExp) => fireEvent.click(await screen.findByRole('link', { name }));
const search = async (text: string) => fireEvent.change(await screen.findByRole('searchbox'), { target: { value: text } });

const content = [
  entry('s:1', 'Fireball', { kind: 'spell', spell: { tier: 3, lists: ['wizard'], range: 'far', duration: { type: 'instant' }, target: 'many', formula: '4d6', outcome: 'damage' } }),
  entry('s:2', 'Cure Wounds', { kind: 'spell', spell: { tier: 1, lists: ['priest'], range: 'close', duration: { type: 'instant' }, target: 'one', formula: '1d6', outcome: 'healing' } }),
  entry('s:3', 'Firebrand', { kind: 'weapon' }),
];

it('searches by name and says what to do when nothing matches', async () => {
  fakeServer({ content });
  location.hash = '#/library';
  render(<App />);
  await search('fire');
  expect(await screen.findByRole('link', { name: /Fireball/ })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /Firebrand/ })).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: /Cure Wounds/ })).toBeNull();
  await search('zzz');
  expect(await screen.findByText(/Nothing called “zzz”/)).toBeInTheDocument();
  await tap('Clear search');
  expect(screen.getByRole('searchbox')).toHaveValue('');
});

it('opens a kind, filters it, and keeps the filter on the way back from an entry', async () => {
  fakeServer({ content });
  location.hash = '#/library';
  render(<App />);
  await open(/Spells/);
  await tap('Filter');
  fireEvent.change(screen.getByLabelText('Spell list'), { target: { value: 'wizard' } });
  await tap(/Show 1/);
  await open(/Fireball/);
  expect(await screen.findByRole('heading', { name: 'Fireball' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('link', { name: 'Back' }));
  expect(await screen.findByRole('link', { name: /Fireball/ })).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: /Cure Wounds/ })).toBeNull();
});

it('shows what an entry changes on one of my characters', async () => {
  fakeServer({
    content: [entry('s:ring', 'Iron ring', { effects: [{ key: 'attributes.ac.value', op: 'add', value: 1 }] })],
    characters: { c1: person('Brakka'), c2: person('Odo') },
  });
  location.hash = '#/library/s%3Aring';
  render(<App />);
  expect(await screen.findByText('+1 to Armor Class')).toBeInTheDocument();
  await tap('Try it on a hero');
  await tap(/Brakka/);
  const row = await screen.findByRole('button', { name: /Armor Class.*10.*11/ });
  fireEvent.click(row);
  expect(within(await screen.findByRole('dialog', { name: 'Armor Class' })).getByText('Iron ring')).toBeInTheDocument();
});

it('keeps the library on the screen when a reload fails', async () => {
  const server = fakeServer({ content });
  location.hash = '#/library';
  render(<App />);
  await search('fire');
  expect(await screen.findByRole('link', { name: /Fireball/ })).toBeInTheDocument();
  server.offline = true;
  document.dispatchEvent(new Event('visibilitychange'));
  await waitFor(() => expect(server.lost).toBe(1));
  await act(async () => {});
  expect(screen.getByRole('link', { name: /Fireball/ })).toBeInTheDocument();
  expect(screen.queryByText('No answer from the table')).toBeNull();

  server.offline = false;
  server.entries.set('s:9', { content: entry('s:9', 'Firefly'), custom: false, mine: false, archived: false, draft: false });
  document.dispatchEvent(new Event('visibilitychange'));
  expect(await screen.findByRole('link', { name: /Firefly/ })).toBeInTheDocument();
});

it('offers to try again when the first load fails', async () => {
  const server = fakeServer({ content });
  server.down = '/api/content';
  location.hash = '#/library';
  render(<App />);
  expect(await screen.findByText('No answer from the table')).toBeInTheDocument();
  expect(screen.queryByRole('searchbox')).toBeNull();
  server.down = null;
  await tap('Try again');
  await search('fire');
  expect(await screen.findByRole('link', { name: /Fireball/ })).toBeInTheDocument();
});

it('signs out from the account menu', async () => {
  fakeServer({ content });
  location.hash = '#/library';
  render(<App />);
  await tap('Account');
  await tap('Sign out');
  expect(await screen.findByLabelText('PIN, 6 digits')).toBeInTheDocument();
});

it('shows the list and the entry side by side on a wide screen', async () => {
  wideScreen(true);
  fakeServer({ content });
  location.hash = '#/library?kind=spell';
  render(<App />);
  await open(/Fireball/);
  expect(await screen.findByRole('heading', { name: 'Fireball' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /Cure Wounds/ })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /Fireball/ })).toHaveAttribute('aria-current');
});

it('says so when the character already has the entry', async () => {
  fakeServer({ content: [entry('s:elf', 'Elf', { kind: 'ancestry' })], characters: { c1: person('Brakka', { sources: ['s:elf'] }) } });
  location.hash = '#/library/s%3Aelf';
  render(<App />);
  await tap('Try it on a hero');
  expect(await screen.findByText(/already has this/)).toBeInTheDocument();
});

it('shows the picture of each entry in the list and on its card, next to its name', async () => {
  fakeServer({ content: [...content, entry('s:4', 'Broken', { kind: 'spell', picture: 'icons/nope' })] });
  location.hash = '#/library';
  render(<App />);
  const kind = (await screen.findByRole('link', { name: /^Spells/ })).querySelector('img');
  expect(kind).toHaveAttribute('alt', '');
  await search('broken');
  const inRow = (await screen.findByRole('link', { name: /Broken/ })).querySelector('img')!;
  expect(inRow).toHaveAttribute('alt', '');
  expect(inRow).toHaveAttribute('width', '48');
  expect(inRow).toHaveAttribute('height', '48');
  fireEvent.error(inRow);
  expect(inRow.getAttribute('src')).toBe(kind!.getAttribute('src'));
  await open(/Broken/);
  const onCard = (await screen.findByRole('heading', { name: 'Broken' })).closest('main, .pane, body')!.querySelector('.picture-hero');
  expect(onCard).toHaveAttribute('alt', '');
  expect(onCard).toHaveAttribute('width');
});

it('says what an entry does when it has no text', async () => {
  fakeServer({ content });
  location.hash = '#/library/s%3A1';
  render(<App />);
  expect(await screen.findByText(/^Deals 4d6 damage to .*far away/)).toBeInTheDocument();
});

it('gives an invented magic item to a hero, once, and lets them hold it', async () => {
  const blade = entry('x:moon', 'Moon blade', {
    kind: 'weapon',
    item: {
      costCp: 0, slots: { used: 1, perSlot: 1, freeCarry: 0 }, properties: [], magic: true,
      weapon: { melee: true, ranged: false, range: 'close', oneHanded: 'd8' },
    },
  });
  const server = fakeServer({ mine: [blade], characters: { c1: person('Brakka') } });
  server.unheard = '/api/characters/c1/items';
  location.hash = '#/library/x%3Amoon';
  render(<App />);
  await tap('Give to a hero');
  await tap(/^Brakka/);
  // The answer was lost after the hero got it: trying again must not give a second one.
  await tap('Try again');
  expect(await screen.findByText(/^Brakka has Moon blade now/)).toBeInTheDocument();
  expect(server.characters.c1!.inventory.map((i) => i.contentId)).toEqual(['x:moon']);
  await tap('Hold it');
  await waitFor(() => expect(server.characters.c1!.inventory[0]!.grip).toBe('one'));
});
