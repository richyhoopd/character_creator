import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ActionRequest, RollStep, Step } from '../../../shared/engine/actions/types';
import { deriveSheet } from '../../../shared/engine/derive';
import type { Notice, SessionView } from '../../../shared/protocol';
import { App } from '../App';
import { lookupOver } from '../library/lookup';
import { ASH, LIBRARY } from '../test/heroes';
import { entry, fakeServer } from '../test/server';

type Answer = { ok: true; step?: Step } | ({ ok: true } & Pick<NonNullable<SessionView['me']>, 'character' | 'sheet' | 'state'>) | { ok: false; error: { code: string; message: string } };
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
const sit = async (view: SessionView, path = '#/table/ABCD?hero=ash', content = LIBRARY) => {
  fakeServer({ content, characters: { ash: ASH } });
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
afterEach(() => { vi.useRealTimers(); });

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

it('shows only what the newest action gave to read aloud', async () => {
  await sit(table());
  const hearAll = (...all: Notice[]) => act(() => { for (const n of all) hear('notice', n); });
  hearAll({ kind: 'say', text: 'Tell Bram: one.', from: 'a' });
  hearAll({ kind: 'say', text: 'Tell Bram: two.', from: 'b' }, { kind: 'say', text: 'Tell Cora: two.', from: 'b' });
  expect(screen.queryByText(/Tell Bram: one\./)).toBeNull();
  expect(screen.getByText(/Tell Bram: two\./)).toBeVisible();
  expect(screen.getByText(/Tell Cora: two\./)).toBeVisible();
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

it('takes the dice away when the server refuses another target, also after closing', async () => {
  await sit(table());
  line.reply = ({ message, input }) => (message !== 'action:start' ? { ok: true }
    : (input.request as ActionRequest).targets.length ? { ok: false, error: { code: 'NOT_USABLE', message: 'Wren cannot be chosen' } } : { ok: true, step: d20() });
  await tap(/^Old club/);
  expect(await screen.findByRole('heading', { name: 'Roll to hit' })).toBeVisible();
  const [first] = sentAs('action:start');
  await tap('Wren');
  expect(await screen.findByText('Wren cannot be chosen')).toBeVisible();
  expect(screen.queryByRole('heading', { name: 'Roll to hit' })).toBeNull();
  // The server still holds the first one. It must not come back as a roll without a name.
  await tell(table({ me: me({ pending: { actionId: first!.actionId as string, step: d20() } }) }));
  await tap('Close');
  expect(await screen.findByRole('button', { name: 'End my turn' })).toBeVisible();
  expect(sentAs('action:advance')).toEqual([]);
});

it('a host who also plays keeps their dice through a reconnect, and still sees the end', async () => {
  line.reply = ({ message }) => (message === 'action:start' ? { ok: true, step: d20() } : { ok: true });
  await sit(table(), '#/table/ABCD?hero=ash&host=1');
  await tap(/^Old club/);
  await screen.findByRole('heading', { name: 'Roll to hit' });
  await tap('1');
  await tap('4');
  act(() => { line.connected = false; hear('disconnect', 'transport close'); });
  await act(async () => { line.connected = true; hear('connect'); });
  await tell(table({ me: undefined }));
  expect(screen.getByRole('textbox', { name: 'd20' })).toHaveValue('14');
  await tell(table({ me: undefined, session: { id: 's', code: 'ABCD', status: 'ended' } }));
  expect(await screen.findByRole('heading', { name: 'The session is over' })).toBeVisible();
});

it('keeps trying to come back after a refused connection and a server error, and stops at a real refusal', async () => {
  await sit(table());
  vi.useFakeTimers();
  const refuse = (code: string) => { line.reply = () => ({ ok: false, error: { code, message: 'No.' } }); };
  const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  refuse('INTERNAL');
  act(() => { line.connected = false; hear('disconnect', 'transport close'); hear('connect_error', new Error('INTERNAL')); });
  await pass(1000);
  expect(sentAs('session:join')).toHaveLength(2);
  expect(screen.getByText(/No connection/)).toBeVisible();
  expect(screen.queryByText('You are not at this table')).toBeNull();
  refuse('FORBIDDEN');
  await pass(2000);
  expect(screen.getByText('You are not at this table')).toBeVisible();
  await pass(20_000);
  expect(sentAs('session:join')).toHaveLength(3);
});

it('says why oil cannot be lit without a lantern', async () => {
  const thing = { costCp: 0, slots: { used: 1, perSlot: 1, freeCarry: 0 }, properties: [] };
  const content = [...LIBRARY, entry('t:lamp', 'Lantern', { kind: 'gear', item: thing }),
    entry('t:oil', 'Oil', { kind: 'gear', item: { ...thing, light: { minutes: 60, near: 1, needs: 't:lamp' } } })];
  const own = (id: string, broken = false) => ({ id, contentId: id, mods: [], quantity: 1, grip: null, broken, stashed: false });
  const withPack = (...inventory: ReturnType<typeof own>[]) => table({ me: me({ character: { ...ASH, inventory } }) });
  await sit(withPack(own('t:oil'), own('t:lamp', true)), undefined, content);
  expect(await screen.findByText('You need this in your pack: Lantern')).toBeVisible();
  expect(screen.queryByRole('button', { name: /^Oil/ })).toBeNull();
  await tell(withPack(own('t:oil'), own('t:lamp')));
  await tap(/^Oil/);
  expect(sentAs('light:toggle')).toMatchObject([{ itemId: 't:oil' }]);
});

it('shows all of my hero from my picture, only to read, and comes back to the game', async () => {
  await sit(table());
  await tap('See all of Ash');
  expect(screen.getByRole('heading', { level: 2, name: 'Ash' })).toBeVisible();
  expect(screen.getByRole('button', { name: /^Hit points \d+ of \d+$/ })).toBeVisible();
  await tap('Gear');
  expect(screen.queryByRole('button', { name: 'Add to gear' })).toBeNull();
  expect(sentAs('session:look')).toHaveLength(0);
  await tap('Back');
  expect(await screen.findByRole('button', { name: 'See all of Ash' })).toBeVisible();
});

it('shows the hero of another person, and nothing for a person without a phone', async () => {
  const people = [...table().participants, { id: 'p3', name: 'Tom', hasPhone: false, connected: false, status: 'up' as const }];
  const wren = me({ character: { ...ASH, name: 'Wren' } });
  line.reply = ({ message }) => (message === 'session:look' ? { ok: true, character: wren.character, sheet: wren.sheet, state: wren.state } : { ok: true });
  await sit(table({ participants: people }));
  await tap('The table');
  expect(screen.queryByRole('button', { name: /^Tom/ })).toBeNull();
  await tap(/^Wren/);
  expect(await screen.findByRole('heading', { level: 2, name: 'Wren' })).toBeVisible();
  expect(sentAs('session:look')).toMatchObject([{ participantId: 'p2' }]);
  await tap('Back');
  expect(await screen.findByRole('button', { name: /^Wren/ })).toBeVisible();
});
