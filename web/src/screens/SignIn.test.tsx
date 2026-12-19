import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it } from 'vitest';
import { App } from '../App';
import { fakeServer } from '../test/server';

/** This phone has signed in before. */
const known = () => localStorage.setItem('table-companion:name', 'Brakka');
const boxes = () => [...document.querySelectorAll('.pin > span')].map((s) => s.className);
const press = (digits: string) => { for (const d of digits) fireEvent.click(screen.getByRole('button', { name: d })); };
const signIn = () => fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

it('signs in with the button only, and a late tap on it makes no hero', async () => {
  known();
  const server = fakeServer({ signedIn: false, players: { Brakka: '123456' } });
  render(<App />);
  fireEvent.change(await screen.findByLabelText('Your name'), { target: { value: 'Brakka' } });
  press('123456');
  expect(server.requests).not.toContain('POST /api/auth/login');
  signIn();
  const make = await screen.findByRole('button', { name: /^Make one for me/ });
  fireEvent.click(make);
  expect(server.requests.filter((r) => r.startsWith('POST /api/characters'))).toEqual([]);
  // A moment later the same button works.
  await waitFor(() => { fireEvent.click(make); expect(server.requests).toContain('POST /api/characters/random'); }, { timeout: 2000 });
});

it('keeps the name and says what went wrong after a wrong PIN', async () => {
  known();
  fakeServer({ signedIn: false, players: { Brakka: '123456' } });
  render(<App />);
  fireEvent.change(await screen.findByLabelText('Your name'), { target: { value: 'Brakka' } });
  press('999999');
  signIn();
  expect(await screen.findByRole('alert')).toHaveTextContent('Name or PIN is wrong');
  expect(screen.getByLabelText('Your name')).toHaveValue('Brakka');
  expect(screen.getByLabelText('PIN, 6 digits')).toHaveValue('');
});

it('makes a new player, and only when asked to', async () => {
  const server = fakeServer({ signedIn: false });
  render(<App />);
  fireEvent.change(await screen.findByLabelText('Your name'), { target: { value: 'Odo' } });
  press('123456');
  expect(server.requests).not.toContain('POST /api/auth/register');
  fireEvent.click(screen.getByRole('button', { name: 'Create player' }));
  expect(await screen.findByRole('button', { name: /^Make one for me/ })).toBeInTheDocument();
});

it('says what to do when the server cannot be reached', async () => {
  known();
  const server = fakeServer({ signedIn: false, players: { Brakka: '123456' } });
  render(<App />);
  fireEvent.change(await screen.findByLabelText('Your name'), { target: { value: 'Brakka' } });
  server.offline = true;
  press('123456');
  signIn();
  expect(await screen.findByRole('alert')).toHaveTextContent(/Check your connection/);
});

it('opens on Create player on a phone without one, and on Sign in where somebody has signed in', async () => {
  fakeServer({ signedIn: false });
  const first = render(<App />);
  expect(await screen.findByRole('button', { name: 'Create player' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'I have a player' }));
  expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
  first.unmount();
  known();
  render(<App />);
  expect(await screen.findByRole('button', { name: 'Sign in' })).toBeInTheDocument();
});

it('sends a taken name back to the name field and keeps the PIN', async () => {
  fakeServer({ signedIn: false, players: { Brakka: '123456' } });
  render(<App />);
  fireEvent.change(await screen.findByLabelText('Your name'), { target: { value: 'Brakka' } });
  press('654321');
  fireEvent.click(screen.getByRole('button', { name: 'Create player' }));
  const name = screen.getByLabelText('Your name');
  await waitFor(() => expect(name).toHaveAccessibleDescription(/already a player called Brakka/));
  expect(name).toHaveFocus();
  const pin = screen.getByLabelText('PIN, 6 digits');
  expect(pin).toHaveValue('654321');
  expect(pin).toBeValid();
  expect(pin).toHaveAccessibleDescription(/cannot be recovered/);
});

it('lights the box for the next digit, also when the keypad has the focus', async () => {
  fakeServer({ signedIn: false });
  render(<App />);
  await screen.findByLabelText('PIN, 6 digits');
  const lit = () => boxes().map((c) => /pin-next/.test(c)).indexOf(true);
  expect(lit()).toBe(0);
  press('12');
  expect(lit()).toBe(2);
  press('3456');
  expect(lit()).toBe(-1);
});
