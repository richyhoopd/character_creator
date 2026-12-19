import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { App } from '../App';
import { ASH, LIBRARY } from '../test/heroes';
import { fakeServer, person } from '../test/server';

const button = (name: string | RegExp) => screen.findByRole('button', { name });
const posts = (server: { requests: string[] }) => server.requests.filter((r) => r === 'POST /api/characters/random').length;

it('offers both ways in when there are no heroes', async () => {
  fakeServer({ content: LIBRARY });
  render(<App />);
  expect(await button(/^Make one for me/)).toBeVisible();
  expect(await button(/^I’ll choose/)).toBeVisible();
});

it('lists picture, name, ancestry, class and level', async () => {
  fakeServer({ content: LIBRARY, characters: { ash: ASH, rue: person('Rue', { level: 3 }) } });
  render(<App />);
  const row = await screen.findByRole('link', { name: /Ash/ });
  expect(row).toHaveTextContent('Marsh folk');
  expect(row).toHaveTextContent('Torchbearer');
  expect(row).toHaveTextContent('Level 1');
  expect(row.querySelectorAll('img')).toHaveLength(2);
  expect(row).toHaveAttribute('href', '#/characters/ash');
  expect(screen.getByRole('link', { name: /Rue/ })).toHaveTextContent('Level 3');
  expect(await button('Make one for me')).toBeVisible();
  expect(await button('I’ll choose')).toBeVisible();
});

it('makes a whole hero with one tap, and a double tap makes only one', async () => {
  const server = fakeServer({ content: LIBRARY });
  render(<App />);
  const make = await button(/^Make one for me/);
  fireEvent.click(make); fireEvent.click(make);
  expect(await button(/^Hit points/)).toBeVisible();
  expect(Object.keys(server.characters)).toHaveLength(1);
  expect(posts(server)).toBe(1);
});

it('finds the same hero when the answer was lost and it is asked again', async () => {
  const server = fakeServer({ content: LIBRARY });
  server.unheard = '/api/characters/random';
  render(<App />);
  fireEvent.click(await button(/^Make one for me/));
  expect(await screen.findByRole('alert')).toBeVisible();
  const [made] = Object.values(server.characters);
  fireEvent.click(await button(/^Make one for me/));
  expect(await button(`Name ${made!.name}`)).toBeVisible();
  expect(Object.keys(server.characters)).toHaveLength(1);
});

it('makes a new hero after the lost one was seen in the list', async () => {
  const server = fakeServer({ content: LIBRARY });
  server.unheard = '/api/characters/random';
  const first = render(<App />);
  fireEvent.click(await button(/^Make one for me/));
  await screen.findByRole('alert');
  first.unmount();
  render(<App />);
  await screen.findByRole('link', { name: /Random/ });
  fireEvent.click(await button('Make one for me'));
  await button(/^Hit points/);
  expect(Object.keys(server.characters)).toHaveLength(2);
});

it('puts another hero in the place of this one, and Back goes to the list', async () => {
  const server = fakeServer({ content: LIBRARY });
  render(<App />);
  fireEvent.click(await button(/^Make one for me/));
  const before = (await button(/^Name /)).getAttribute('aria-label');
  const another = await button('Another one');
  fireEvent.click(another); fireEvent.click(another);
  await waitFor(() => expect(screen.getByRole('button', { name: /^Name / })).not.toHaveAttribute('aria-label', before!));
  expect(posts(server)).toBe(2);
  expect(Object.keys(server.characters)).toHaveLength(1);
  fireEvent.click(screen.getByRole('link', { name: 'Back' }));
  expect(within(await screen.findByRole('list')).getAllByRole('link')).toHaveLength(1);
});

it('does not roll twice when the answer to Another one was lost', async () => {
  const server = fakeServer({ content: LIBRARY });
  render(<App />);
  fireEvent.click(await button(/^Make one for me/));
  await button('Another one');
  server.unheard = '/api/characters/random';
  fireEvent.click(await button('Another one'));
  await waitFor(() => expect(server.unheard).toBeNull());
  const [now] = Object.values(server.characters);
  expect(await button(`Name ${now!.name}`)).toBeVisible();
  expect(posts(server)).toBe(2);
});

it('starts a hero to choose by hand, which can be finished at once', async () => {
  const server = fakeServer({ content: LIBRARY });
  render(<App />);
  fireEvent.click(await button(/^I’ll choose/));
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Abilities' })).toBeVisible());
  location.hash = `#/characters/${Object.keys(server.characters)[0]}`;
  fireEvent.click(await button(/^Ancestry/));
  fireEvent.click(await button(/Hill folk/));
  expect(await button(/^Ancestry.*Hill folk/)).toBeVisible();
  fireEvent.click(await button('Choose the rest for me'));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Choose the rest for me' })).toBeNull());
  const [made] = Object.values(server.characters);
  expect(made!.sources).toContain('t:folk2');
  expect(made!.sources).toHaveLength(3);
});

it('says what to do when the list does not arrive', async () => {
  const server = fakeServer({ content: LIBRARY, characters: { ash: ASH } });
  server.down = '/api/characters';
  render(<App />);
  const again = await button('Try again');
  server.down = null;
  fireEvent.click(again);
  expect(await screen.findByRole('link', { name: /Ash/ })).toBeVisible();
});
