import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { App } from '../App';
import { fakeServer } from '../test/server';

const press = (digits: string) => { for (const d of digits) fireEvent.click(screen.getByRole('button', { name: d })); };

it('signs in as soon as the sixth digit is pressed', async () => {
  fakeServer({ signedIn: false, players: { Brakka: '123456' } });
  render(<App />);
  fireEvent.change(await screen.findByLabelText('Your name'), { target: { value: 'Brakka' } });
  press('123456');
  expect(await screen.findByRole('searchbox')).toBeInTheDocument();
});

it('keeps the name and says what went wrong after a wrong PIN', async () => {
  fakeServer({ signedIn: false, players: { Brakka: '123456' } });
  render(<App />);
  fireEvent.change(await screen.findByLabelText('Your name'), { target: { value: 'Brakka' } });
  press('999999');
  expect(await screen.findByRole('alert')).toHaveTextContent('Name or PIN is wrong');
  expect(screen.getByLabelText('Your name')).toHaveValue('Brakka');
  expect(screen.getByLabelText('PIN, 6 digits')).toHaveValue('');
});

it('makes a new player, and only when asked to', async () => {
  const server = fakeServer({ signedIn: false });
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: 'I am new here' }));
  fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'Odo' } });
  press('123456');
  expect(server.requests).not.toContain('POST /api/auth/register');
  fireEvent.click(screen.getByRole('button', { name: 'Create player' }));
  expect(await screen.findByRole('searchbox')).toBeInTheDocument();
});

it('says what to do when the server cannot be reached', async () => {
  const server = fakeServer({ signedIn: false, players: { Brakka: '123456' } });
  render(<App />);
  fireEvent.change(await screen.findByLabelText('Your name'), { target: { value: 'Brakka' } });
  server.offline = true;
  press('123456');
  expect(await screen.findByRole('alert')).toHaveTextContent(/Check your connection/);
});
