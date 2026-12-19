import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { ActionRequest, RollStep, Step } from '../../../shared/engine/actions/types';
import { deriveSheet } from '../../../shared/engine/derive';
import type { Notice, SessionView } from '../../../shared/protocol';
import { App } from '../App';
import { lookupOver } from '../library/lookup';
import { ASH, LIBRARY } from '../test/heroes';
import { fakeServer } from '../test/server';

type Answer = { ok: true; step?: Step } | { ok: false; error: { code: string; message: string } };
type Sent = { message: string; input: Record<string, unknown> };

/** The line to the table: it keeps what was sent, and `reply` says what comes back (`lost`: nothing does). */
const line = vi.hoisted(() => ({
  listeners: new Map<string, ((value: never) => void)[]>(),
  sent: [] as Sent[],
  connected: false,
  reply: (() => ({ ok: true })) as (sent: Sent) => Answer | 'lost',
}));
vi.mock('socket.io-client', () => ({
  io: () => {
    const socket = {
      get connected() { return line.connected; },
      on: (event: string, heard: (value: never) => void) => { line.listeners.set(event, [...(line.listeners.get(event) ?? []), heard]); },
      connect: () => { line.connected = true; hear('connect'); },
      disconnect: () => { line.connected = false; },
      removeAllListeners: () => line.listeners.clear(),
      timeout: () => ({
        emit: (message: string, input: Record<string, unknown>, answered: (lost: Error | null, answer?: Answer) => void) => {
          const sent = { message, input };
          line.sent.push(sent);
          const answer = line.reply(sent);
          queueMicrotask(() => (answer === 'lost' ? answered(new Error('timeout')) : answered(null, answer)));
        },
      }),
    };
    return socket;
  },
}));
const hear = (event: string, value?: unknown) => { for (const heard of line.listeners.get(event) ?? []) heard(value as never); };
const sentAs = (message: string) => line.sent.filter((s) => s.message === message).map((s) => s.input);

const d20 = (count = 1): RollStep => ({ id: 'hit', type: 'roll', title: 'Roll to hit', dice: [{ count, sides: 20, ...(count === 2 && { keep: 'high' as const }) }], bonus: 1, parts: [] });
const SAY: Step = { id: 'verdict', type: 'confirm', say: '15. Say: "15 to hit."', options: [{ id: 'hit', label: 'Hit' }, { id: 'miss', label: 'Miss' }] };
const me = (over: Partial<NonNullable<SessionView['me']>> = {}): NonNullable<SessionView['me']> => ({
  participantId: 'p1', character: ASH, sheet: deriveSheet(ASH, lookupOver(LIBRARY)), effects: [], casting: [],
  state: { hp: 6, luck: 0, status: 'up', lostSpells: [], uses: {}, lights: [] } as unknown as NonNullable<SessionView['me']>['state'], ...over,
});
const table = (over: Partial<SessionView> = {}): SessionView => ({
  session: { id: 's', code: 'ABCD', status: 'active' }, log: [], me: me(),
  participants: [{ id: 'p1', name: 'Ash', hasPhone: true, connected: true, status: 'up' }, { id: 'p2', name: 'Wren', hasPhone: true, connected: true, status: 'up' }], ...over,
});
const tell = (view: SessionView) => act(() => hear('session:view', view));
const sit = async (view: SessionView, path = '#/table/ABCD?hero=ash') => {
  fakeServer({ content: LIBRARY, characters: { ash: ASH } });
  location.hash = path;
  render(<App />);
  await waitFor(() => expect(line.listeners.has('session:view')).toBe(true));
  await tell(view);
};
const tap = async (name: string | RegExp) => fireEvent.click(await screen.findByRole('button', { name }));
const type = async (...keys: string[]) => { for (const key of [...keys, 'Next']) await tap(key); };

beforeEach(() => {
  line.listeners.clear();
  line.sent.length = 0;
  line.connected = false;
  line.reply = () => ({ ok: true });
});

it('plays an attack from the dice to what happened, with the help chosen', async () => {
  line.reply = ({ message, input }) => {
    if (message === 'action:start') return { ok: true, step: d20((input.request as ActionRequest).options?.advantage === 1 ? 2 : 1) };
    if (input.stepId === 'hit') return { ok: true, step: SAY };
    if (input.stepId === 'verdict') return { ok: true, step: { type: 'done', summary: 'Miss.', mutations: [] } as unknown as Step };
    return { ok: true };
  };
  await sit(table());
  await tap(/^Old club/);
  fireEvent.click(await screen.findByRole('radio', { name: 'Advantage' }));
  await waitFor(() => expect(sentAs('action:start')).toHaveLength(2));
  const [first, second] = sentAs('action:start');
  expect(second).toMatchObject({ request: { type: 'attack', targets: [], options: { advantage: 1 } } });
  expect(second!.actionId).not.toBe(first!.actionId);
  await type('1', '4', 'Next', '9'); // two dice
  await tap('Miss');
  expect(await screen.findByRole('heading', { name: 'Miss' })).toBeVisible();
  expect(sentAs('action:advance')).toEqual([
    { actionId: second!.actionId, stepId: 'hit', input: { dice: [14, 9] } },
    { actionId: second!.actionId, stepId: 'verdict', input: { option: 'miss' } },
  ]);
  await tap('Done');
  expect(await screen.findByRole('button', { name: 'End my turn' })).toBeEnabled();
});

it('sends a lost message again as the same action, so nothing happens twice', async () => {
  await sit(table());
  let lost = 1;
  line.reply = ({ message }) => (message === 'turn:end' && lost-- > 0 ? 'lost' : { ok: true });
  await tap('End my turn');
  await waitFor(() => expect(sentAs('turn:end')).toHaveLength(2));
  const [first, again] = sentAs('turn:end');
  expect(again).toEqual(first);
});

it('stops everything without a connection, and comes back to the step that was waiting', async () => {
  await sit(table());
  expect(await screen.findByRole('button', { name: 'End my turn' })).toBeEnabled();
  act(() => { line.connected = false; hear('disconnect', 'transport close'); });
  expect(screen.getByText(/No connection/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'End my turn' })).toBeDisabled();
  await act(async () => { line.connected = true; hear('connect'); });
  expect(sentAs('session:join')).toHaveLength(2);
  await tell(table({ me: me({ pending: { actionId: 'a1', step: SAY } }) }));
  expect(screen.queryByText(/No connection/)).toBeNull();
  await tap('Hit');
  expect(sentAs('action:advance')).toEqual([{ actionId: 'a1', stepId: 'verdict', input: { option: 'hit' } }]);
});

it('keeps what must be read aloud until the player dismisses it', async () => {
  await sit(table());
  act(() => { for (const n of [{ kind: 'say', text: 'You take 5.' }, { kind: 'received', text: 'Wren blessed you.' }] as Notice[]) hear('notice', n); });
  await tap('End my turn');
  await waitFor(() => expect(screen.queryByText('Wren blessed you.')).toBeNull());
  const aloud = screen.getByText(/You take 5\./).closest<HTMLElement>('.notice')!;
  fireEvent.click(within(aloud).getByRole('button', { name: 'Dismiss' }));
  expect(screen.queryByText(/You take 5\./)).toBeNull();
});

it('a hero at 0 HP can only get up or die, and dying is asked twice', async () => {
  await sit(table({ me: me({ state: { ...me().state, hp: 0, status: 'down' } }) }));
  expect(await screen.findByRole('heading', { name: 'Down' })).toBeVisible();
  expect(screen.queryByRole('button', { name: /^Old club/ })).toBeNull();
  await tap('Died');
  expect(line.sent.filter((s) => s.message !== 'session:join')).toEqual([]);
  await tap('Not yet');
  expect(screen.getByRole('button', { name: 'Back up' })).toBeEnabled();
});

it('somebody who only runs the game sees the table and ends it with its code', async () => {
  await sit(table({ me: undefined }), '#/table/ABCD?host=1');
  expect(await screen.findByText('Wren')).toBeVisible();
  await tap('End the session');
  await tap('End it');
  expect(sentAs('session:end')).toEqual([{ code: 'ABCD' }]);
});

it('a focus check waits at the top of the game: it opens, closes and opens again, and the rest still works', async () => {
  const focus = { actionId: 'focus-p1-0a1b2c3d', step: { ...d20(2), title: 'Keep focus on Hush', advantage: [{ label: 'Lucky charm', op: 'add' as const, value: 1 }] }, spellId: 'hush' };
  line.reply = ({ message }) => (message === 'turn:end' ? { ok: false, error: { code: 'FOCUS_DUE', message: 'Roll to keep focus before you end your turn' } } : { ok: true });
  // What a phone gets after it is opened again: the main screen, not the check.
  await sit(table({ me: me({ pending: focus, due: [focus] }) }));
  await tap(/^HP 6/);
  expect(await screen.findByRole('heading', { name: 'Hit points' })).toBeVisible();
  await tap('Close');
  await tap('End my turn');
  expect(await screen.findByText(/Roll to keep focus/)).toBeVisible();
  await tap(/^Keep focus on/);
  expect(await screen.findByText('Advantage from Lucky charm.')).toBeVisible();
  await tap('Close');
  await tap(/^Keep focus on/);
  await type('1', '4', 'Next', '9');
  expect(sentAs('action:advance')).toEqual([{ actionId: focus.actionId, stepId: 'hit', input: { dice: [14, 9] } }]);
});
