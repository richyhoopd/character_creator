// Everything that happens in a session. Each write is one transaction that locks the session and everybody in it (see
// LOCK ORDER in ../characters.ts), and leaves a row in `session_log` that answers the same message if it comes again.
import { randomInt, randomUUID } from 'node:crypto';
import { and, desc, eq, inArray, lte, ne, sql } from 'drizzle-orm';
import type { z } from 'zod';
import {
  advanceAction, NotUsable, startAction, type ActionContext, type ActionRequest, type ActionState, type Light, type Mutation, type SessionState, type Step,
} from '../../shared/engine/actions';
import type { CharacterData } from '../../shared/engine/build';
import { deriveSheet, lightLacks } from '../../shared/engine/derive';
import type { ActiveEffect, sessionMessages, SessionSummary, SessionView } from '../../shared/protocol';
import { loadCharacter } from '../characters';
import { contentLookup } from '../content';
import type { Db, Queryable } from '../db/client';
import { activeEffects, participants, pendingActions, sessionLog, sessions } from '../db/schema';
import { ApiError, notFound } from '../errors';
import { Changes, listed, sameName, spellIn, type Delivery } from './changes';
import { isPlayer, openTable, saveTable, sessionRow, sheetOf, type Pending, type Player, type Running, type SessionRow, type Table } from './store';
import { entryFor, takeStock } from './summary';

/** The place of a socket: which participant it speaks for. */
export type Seat = { sessionId: string; participantId: string };
/** Who sends a message about the session itself. The host needs no seat for those. */
export type Caller = { accountId: string; seat?: Seat };
/** `sessionId`: the session that may have changed. */
export type Result<A = object> = { answer: A; notices: Delivery[]; sessionId?: string };
type Place = { sessionId: string; participantId?: string };
type Change<A> = { answer: A; text?: string };
type Input<M extends keyof typeof sessionMessages> = z.output<(typeof sessionMessages)[M]>;
type Deps = { db: Db; now: () => number; isConnected: (participantId: string) => boolean };
type LogEntry = { participantId?: string; text?: string };

const MAX_PEOPLE = 30;
/** A session ends by itself after this long without a phone, so that a forgotten one does not keep its characters. */
const FORGOTTEN_MS = 12 * 3600_000;
/** How exactly it is known when a phone was last there. */
const SEEN_MS = 60_000;
const LOG_SHOWN = 50;
const SUMMARY_SHOWN = 200;
/** No I, L or O: they are read aloud and typed in. */
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ';

const forbidden = (message: string) => new ApiError(403, 'FORBIDDEN', message);
const alreadyPlaying = () => new ApiError(409, 'ALREADY_PLAYING', 'This character is already in another session');
const nameTaken = (name: string) => new ApiError(409, 'NAME_TAKEN', `Somebody here is already called ${name}`);
const COUNTED = { xp: 'XP', gp: 'gold', sp: 'silver', cp: 'copper' } as const;
const shorten = (text: string) => (text.length > SUMMARY_SHOWN ? `${text.slice(0, SUMMARY_SHOWN)}…` : text);

const fresh = (hp: number): SessionState => ({ hp, status: 'up', lostSpells: [], uses: {}, luck: 0, lights: [] });

function mustBe(session: SessionRow, ...allowed: string[]) {
  if (session.status === 'ended') throw new ApiError(409, 'SESSION_ENDED', 'This session has ended');
  if (!allowed.includes(session.status)) throw new ApiError(409, 'NOT_STARTED', 'The session has not started yet');
}

function mustBeUp({ state: { status } }: Player) {
  if (status === 'down') throw new ApiError(409, 'DOWN', 'You are down. Press Back up first');
  if (status === 'died') throw new ApiError(409, 'DIED', 'This character has died');
}

export function createSessions({ db, now, isConnected }: Deps) {
  /** Runs once for each action and step. Whatever `change` throws leaves everything as it was. */
  const once = <A extends object>(
    { sessionId, participantId }: Place, actionId: string, stepId: string, allowed: string[],
    change: (c: Changes, tx: Queryable) => Promise<Change<A>> | Change<A>,
  ): Promise<Result<A>> => db.transaction(async (tx) => {
    const session = await sessionRow(tx, sessionId, true);
    const [done] = await tx.select().from(sessionLog)
      .where(and(eq(sessionLog.sessionId, sessionId), eq(sessionLog.actionId, actionId), eq(sessionLog.stepId, stepId)));
    if (done) {
      if ((done.entry as LogEntry).participantId !== participantId) throw forbidden('That is not your action');
      return { answer: done.response as A, notices: [], sessionId };
    }
    mustBe(session, ...allowed);
    const table = await openTable(tx, sessionId, true);
    const c = new Changes(table, now(), isConnected, participantId);
    c.expire();
    const { answer, text } = await change(c, tx);
    await saveTable(tx, table);
    await writeLog(tx, sessionId, actionId, stepId, answer, { participantId, text: [text, ...c.lines].filter(Boolean).join(' ') });
    return { answer, notices: c.notices, sessionId };
  });

  const writeLog = (tx: Queryable, sessionId: string, actionId: string, stepId: string, response: object, entry: LogEntry) =>
    // Not the start of the transaction: two that waited for each other would be in the wrong order.
    tx.insert(sessionLog).values({ sessionId, actionId, stepId, response, entry, at: sql`clock_timestamp()` });

  const playing = <A extends object>(
    seat: Seat, actionId: string, stepId: string, change: (c: Changes, me: Player, tx: Queryable) => Promise<Change<A>> | Change<A>,
  ) => once(seat, actionId, stepId, ['active'], (c, tx) => change(c, c.player(seat.participantId), tx));

  /** For messages about the session itself. They bring no action ID: doing them twice does no harm. */
  const running = async <A extends object>(caller: Caller, code: string | undefined, change: (c: Changes, tx: Queryable) => Promise<Change<A>>) =>
    once(await placeOf(caller, code), randomUUID(), 'only', ['lobby', 'active'], change);

  /** The session a caller may run: the one they sit in, or one they made. */
  async function placeOf({ accountId, seat }: Caller, code: string | undefined): Promise<Place> {
    if (code !== undefined) {
      const { id: sessionId, hostAccountId } = await withCode(db, code);
      if (seat?.sessionId === sessionId) return seat;
      if (hostAccountId !== accountId) throw forbidden('That is not your session');
      return { sessionId };
    }
    if (seat && (await sessionRow(db, seat.sessionId, false)).status !== 'ended') return seat;
    const open = await db.select({ sessionId: sessions.id }).from(sessions)
      .where(and(eq(sessions.hostAccountId, accountId), ne(sessions.status, 'ended'))).limit(2);
    if (open.length > 1) throw new ApiError(409, 'WHICH_SESSION', 'You have more than one session open. Say which one with its code');
    const place = open[0] ?? seat;
    if (!place) throw forbidden('Join a session first');
    return place;
  }

  async function withCode(tx: Queryable, code: string): Promise<SessionRow> {
    // Codes are used again once a session has ended.
    const [found] = await tx.select().from(sessions).where(eq(sessions.code, code))
      .orderBy(sql`${sessions.status} = 'ended'`, desc(sessions.endedAt)).limit(1);
    if (!found) throw notFound('Session');
    return found;
  }

  /** Stores what an action decided and says who has to hear about it. `actionId` is the caster's open action. */
  async function applyMutations(
    tx: Queryable, sessionId: string, casterId: string, actionId: string, mutations: Mutation[], open?: Changes,
  ): Promise<Delivery[]> {
    const c = open ?? new Changes(await openTable(tx, sessionId, true), now(), isConnected, casterId);
    const action = c.table.pending.find((p) => p.participantId === casterId && p.state.actionId === actionId);
    // Finished first, so that going down or losing focus below does not count it as still open.
    c.table.pending = c.table.pending.filter((p) => p !== action);
    c.apply(mutations, casterId, action?.state.action.request);
    if (!open) await saveTable(tx, c.table);
    return c.notices;
  }

  // ---- The table ----

  const create = (accountId: string): Promise<Result<{ sessionId: string; code: string }>> => db.transaction(async (tx) => {
    const used = new Set((await tx.select({ code: sessions.code }).from(sessions).where(ne(sessions.status, 'ended'))).map((s) => s.code));
    let code: string;
    do code = Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join(''); while (used.has(code));
    const [row] = await tx.insert(sessions).values({ code, hostAccountId: accountId, lastSeenAt: new Date(now()) }).returning({ id: sessions.id });
    return { answer: { sessionId: row!.id, code }, notices: [], sessionId: row!.id };
  });

  const join = (accountId: string, { code, characterId }: Input<'session:join'>): Promise<Result<Seat>> => db.transaction(async (tx) => {
    const session = await sessionRow(tx, (await withCode(tx, code)).id, true);
    mustBe(session, 'lobby', 'active');
    const character = await loadCharacter(tx, accountId, characterId, true).catch((error: unknown) => {
      throw error instanceof ApiError ? forbidden('That is not your character') : error;
    });
    await tx.update(sessions).set({ lastSeenAt: new Date(now()) }).where(eq(sessions.id, session.id));
    const people = await tx.select().from(participants).where(eq(participants.sessionId, session.id));
    const mine = people.find((p) => p.characterId === characterId);
    if (mine) return { answer: { sessionId: session.id, participantId: mine.id }, notices: [] };

    const [elsewhere] = await tx.select().from(participants).where(and(eq(participants.characterId, characterId), participants.live));
    // Death ends a session for that character, and only that session.
    const died = (elsewhere?.state as SessionState | undefined)?.status === 'died';
    if (elsewhere && !died) throw alreadyPlaying();
    if (people.length >= MAX_PEOPLE) throw new ApiError(409, 'SESSION_FULL', `A session has room for ${MAX_PEOPLE} people`);
    const lookup = await contentLookup(tx, [character]);
    const hpMax = deriveSheet(character, lookup).hpMax.value;
    if (hpMax < 1) throw notReady(character);
    const baseline = takeStock(character, lookup);
    if (elsewhere) {
      const done = entryFor({ characterId, name: elsewhere.name, died }, elsewhere.baseline, character, lookup);
      await tx.update(participants).set({ live: false, baseline: { ...(elsewhere.baseline ?? baseline), done } }).where(eq(participants.id, elsewhere.id));
    }
    let name = character.name;
    for (let n = 2; people.some((p) => sameName(p.name, name)); n++) name = `${character.name} (${n})`;
    const [row] = await tx.insert(participants)
      .values({ sessionId: session.id, name, accountId, characterId, state: fresh(hpMax), baseline }).returning({ id: participants.id });
    return { answer: { sessionId: session.id, participantId: row!.id }, notices: [] };
  });
  const notReady = ({ name }: { name: string }) => new ApiError(409, 'NOT_READY', `${name} has no hit points yet. Finish the character first`);

  const addPerson = (caller: Caller, { code, name }: Input<'session:add-person'>) => running(caller, code, async ({ table }, tx) => {
    const taken = table.people.find((p) => sameName(p.name, name));
    if (taken) throw nameTaken(taken.name);
    if (table.people.length >= MAX_PEOPLE) throw new ApiError(409, 'SESSION_FULL', `A session has room for ${MAX_PEOPLE} people`);
    const [row] = await tx.insert(participants).values({ sessionId: table.session.id, name }).returning({ id: participants.id });
    return { answer: { participantId: row!.id } };
  });

  /** Starting again changes nothing. */
  const start = (caller: Caller, { code }: Input<'session:start'>) => running(caller, code, async (c, tx) => {
    if (c.table.session.status === 'active') return { answer: {} };
    for (const person of c.table.people.filter(isPlayer)) {
      const hpMax = sheetOf(c.table, person).hpMax.value;
      if (hpMax < 1) throw notReady(person);
      c.setState(person.id, fresh(hpMax));
      await tx.update(participants).set({ baseline: takeStock(person.character, c.table.lookup) }).where(eq(participants.id, person.id));
    }
    await tx.update(sessions).set({ status: 'active', startedAt: new Date(now()) }).where(eq(sessions.id, c.table.session.id));
    return { answer: {}, text: 'The session starts.' };
  });

  const end = (caller: Caller, { code }: Input<'session:end'>) => running(caller, code, async ({ table: { session } }, tx) => {
    if (session.hostAccountId !== caller.accountId) throw forbidden('Only the person who made the session can end it');
    return { answer: await endSession(tx, session.id), text: 'The session has ended.' };
  });

  /** Everything permanent is stored already. This says what it was, drops the rest and lets the characters go. */
  async function endSession(tx: Queryable, sessionId: string): Promise<SessionSummary> {
    const { people, lookup } = await openTable(tx, sessionId, true);
    const characters = people.flatMap((p) => {
      if (p.baseline?.done) return [p.baseline.done];
      if (!isPlayer(p) || !p.characterId) return [];
      return [entryFor({ characterId: p.characterId, name: p.name, died: p.state.status === 'died' }, p.baseline ?? null, p.character, lookup)];
    }).sort((a, b) => a.name.localeCompare(b.name));
    const summary = { characters };
    await tx.update(sessions).set({ status: 'ended', endedAt: new Date(now()), summary }).where(eq(sessions.id, sessionId));
    await tx.update(participants).set({ live: false }).where(eq(participants.sessionId, sessionId));
    await tx.delete(activeEffects).where(eq(activeEffects.sessionId, sessionId));
    if (people.length) await tx.delete(pendingActions).where(inArray(pendingActions.participantId, people.map((p) => p.id)));
    return summary;
  }

  // ---- Actions ----

  function contextOf({ table }: Changes, me: Player, { targets }: ActionRequest): ActionContext {
    const aimedAt = new Set(targets.flatMap((t) => ('participantId' in t ? [t.participantId] : [])));
    return {
      participantId: me.id, character: me.character, sheet: sheetOf(table, me), session: me.state, lookup: table.lookup,
      targets: Object.fromEntries(table.people.filter(isPlayer).filter((p) => aimedAt.has(p.id)).map((p) => [p.id, sheetOf(table, p)])),
    };
  }

  /** Keeps the open step, or applies what was decided. */
  async function proceed(c: Changes, me: Player, tx: Queryable, pending: Pending, next: { state: ActionState; step: Step }): Promise<{ answer: { step: Step }; text?: string }> {
    const { step } = next;
    const row: Pending = { ...pending, state: { ...pending.state, action: next.state } };
    c.table.pending = [...c.table.pending.filter((p) => p.id !== row.id), row];
    if (step.type !== 'done') return { answer: { step } };
    const text = c.story(next.state, step.mutations, me.id) ?? `${me.name}: ${shorten(step.summary)}`;
    await applyMutations(tx, c.table.session.id, me.id, row.state.actionId, step.mutations, c);
    return { answer: { step }, text };
  }

  const startStep = (seat: Seat, { actionId, request }: Input<'action:start'>) => playing(seat, actionId, 'start', async (c, me, tx) => {
    mustBeUp(me);
    const { table } = c;
    for (const t of request.targets) {
      if ('participantId' in t) {
        if (!c.person(t.participantId)) throw forbidden('That is not somebody in this session');
      } else {
        const taken = table.people.find((p) => sameName(p.name, t.other));
        if (taken) throw nameTaken(taken.name);
      }
    }
    let due = false;
    if (request.type === 'focus') {
      const spellId = spellIn(request.subject);
      if (!c.hasFocus(me.id, spellId)) throw new ApiError(409, 'NOT_FOCUSING', 'You are not keeping focus on that');
      // This answers the check that was asked for, now with targets.
      const asked = table.pending.find((p) => p.participantId === me.id && p.state.due && spellIn(p.state.action.request.subject) === spellId);
      due = !!asked;
      table.pending = table.pending.filter((p) => p !== asked);
    }
    table.pending = table.pending.filter((p) => p.participantId !== me.id || p.state.due);
    const next = startAction(contextOf(c, me, request), request);
    return proceed(c, me, tx, { id: randomUUID(), participantId: me.id, state: { actionId, due, action: next.state } }, next);
  });

  const focusIds = (participantId: string) => `focus-${participantId}-`;

  const advance = (seat: Seat, { actionId, stepId, input }: Input<'action:advance'>) => playing(seat, actionId, stepId, async (c, me, tx) => {
    const pending = c.table.pending.find((p) => p.participantId === me.id && p.state.actionId === actionId);
    if (!pending) {
      const [started] = await tx.select({ entry: sessionLog.entry }).from(sessionLog)
        .where(and(eq(sessionLog.sessionId, seat.sessionId), eq(sessionLog.actionId, actionId))).limit(1);
      const mine = actionId.startsWith(focusIds(me.id)) || (started?.entry as LogEntry | undefined)?.participantId === me.id;
      if (!mine) throw forbidden('That is not your action');
      mustBeUp(me);
      throw new ApiError(409, 'STALE_STEP', 'That action is over');
    }
    mustBeUp(me);
    const { action } = pending.state;
    if (action.stepId !== stepId) throw new ApiError(409, 'STALE_STEP', 'That step is already answered');
    return proceed(c, me, tx, pending, advanceAction(contextOf(c, me, action.request), action, input));
  });

  /** Counts my rounds, and asks for a focus check on each spell I am holding: the answer belongs to my next turn. */
  const endTurn = (seat: Seat, { actionId }: Input<'turn:end'>) => playing(seat, actionId, 'only', (c, me) => {
    const { table } = c;
    if (table.pending.some((p) => p.participantId === me.id && p.state.due)) {
      throw new ApiError(409, 'FOCUS_DUE', 'Roll to keep focus before you end your turn');
    }
    table.pending = table.pending.filter((p) => p.participantId !== me.id);
    c.countRound(me.id);
    const held = new Set(table.effects.filter((row) => row.focus && row.casterId === me.id).map((row) => row.sourceContentId));
    for (const subject of held) {
      const request: ActionRequest = { type: 'focus', subject, targets: [] };
      try {
        const { state } = startAction(contextOf(c, c.player(me.id), request), request);
        const id = `${focusIds(me.id)}${randomUUID().slice(0, 8)}`;
        table.pending = [...table.pending, { id: randomUUID(), participantId: me.id, state: { actionId: id, due: true, action: state } }];
      } catch (error) {
        // Nothing to roll with any more. The spell then stays until somebody ends it.
        if (!(error instanceof NotUsable)) throw error;
      }
    }
    return { answer: {}, text: `${me.name} ends the turn.` };
  });

  const dismiss = (seat: Seat, { actionId, effectId }: Input<'effect:dismiss'>) => playing(seat, actionId, 'only', async (c, me, tx) => {
    const row = c.table.effects.find((e) => e.id === effectId);
    if (!row) {
      const [elsewhere] = await tx.select({ id: activeEffects.id }).from(activeEffects)
        .where(and(eq(activeEffects.id, effectId), ne(activeEffects.sessionId, seat.sessionId)));
      throw elsewhere ? forbidden('That effect is in another session') : notFound('Effect');
    }
    if (row.targetId !== me.id && row.casterId !== me.id) throw forbidden('Only the caster or the one who has it can end it');
    c.end((e) => e === row);
    return { answer: {} };
  });

  // ---- My own numbers ----

  const adjust = (seat: Seat, { actionId, hp, luck, ...kept }: Input<'self:adjust'>) => playing(seat, actionId, 'only', (c, me) => {
    const said = new Map<string, string[]>();
    const tell = (verb: string, what: string) => said.set(verb, [...(said.get(verb) ?? []), what]);
    const add = (label: string, value: number, change: number, less = 'spends') => {
      if (value + change < 0) throw new ApiError(409, 'NOT_ENOUGH', `There is not enough ${label}`);
      const many = Math.abs(change);
      tell(change < 0 ? less : 'gets', `${many} ${label !== 'luck' ? label : many === 1 ? 'luck token' : 'luck tokens'}`);
      return value + change;
    };
    if (luck) c.setState(me.id, { luck: add('luck', me.state.luck, luck) });
    const changes: Partial<CharacterData> = {};
    for (const key of ['xp', 'gp', 'sp', 'cp'] as const) if (kept[key]) changes[key] = add(COUNTED[key], me.character[key], kept[key], key === 'xp' ? 'loses' : 'spends');
    if (Object.keys(changes).length) c.setCharacter(me.id, changes);
    if (hp) {
      if (me.state.status === 'died') throw new ApiError(409, 'DIED', 'This character has died');
      tell(hp < 0 ? 'loses' : 'heals', `${Math.abs(hp)} HP`);
      c.setHp(me.id, me.state.hp + hp);
    }
    return { answer: {}, ...(said.size && { text: `${me.name} ${listed([...said].map(([verb, what]) => `${verb} ${listed(what)}`))}.` }) };
  });

  const setStatus = (seat: Seat, { actionId, status, hp = 1 }: Input<'self:status'>) => playing(seat, actionId, 'only', (c, me) => {
    if (me.state.status === 'died') {
      if (status === 'died') return { answer: { hp: 0 } };
      throw new ApiError(409, 'DIED', 'This character has died');
    }
    if (status !== 'up') {
      c.fall(me.id, status);
      return { answer: { hp: 0 } };
    }
    // Somebody healed me before my tap arrived: that stands.
    if (me.state.status === 'up') return { answer: { hp: me.state.hp } };
    c.setHp(me.id, hp);
    const { state } = c.player(me.id);
    return { answer: { hp: state.hp }, text: `${me.name} is up with ${state.hp} HP.` };
  });

  const toggleLight = (seat: Seat, { actionId, itemId }: Input<'light:toggle'>) => playing(seat, actionId, 'only', (c, me) => {
    mustBeUp(me);
    const burning = me.state.lights;
    const lit = burning.find((l) => l.itemId === itemId);
    if (lit) {
      c.setState(me.id, { lights: burning.filter((l) => l !== lit) });
      return { answer: {}, text: `${me.name} puts out ${lit.label}.` };
    }
    const item = me.character.inventory.find((i) => i.id === itemId);
    const content = item && c.table.lookup.get(item.contentId);
    if (!content) throw notFound('Item');
    if (!content.item?.light) throw new NotUsable(`${content.name} gives no light.`);
    if (item.broken) throw new NotUsable(`${content.name} is broken.`);
    const lacks = lightLacks(me.character, content, c.table.lookup);
    if (lacks) throw new NotUsable(`${content.name} needs this in your pack: ${lacks}.`);
    c.useUp(me.id, itemId, 1);
    const light: Light = { id: randomUUID(), itemId, label: content.name, endsAt: new Date(now() + content.item.light.minutes * 60_000).toISOString() };
    c.setState(me.id, { lights: [...burning, light] });
    return { answer: {}, text: `${me.name} lights ${content.name}.` };
  });

  // ---- The clock ----

  /** Ends what ran out while nobody did anything. Undefined when there was nothing to end. */
  async function expire(sessionId: string): Promise<Delivery[] | undefined> {
    const at = new Date(now()).toISOString();
    const [over] = await db.select({ id: sessions.id }).from(sessions).where(and(eq(sessions.id, sessionId), eq(sessions.status, 'active'), sql`(
      exists (select 1 from ${activeEffects} e where e.session_id = ${sessionId} and e.expires_at <= ${at}::timestamptz)
      or exists (select 1 from ${participants} p, jsonb_array_elements(p.state->'lights') light
        where p.session_id = ${sessionId} and (light->>'endsAt')::timestamptz <= ${at}::timestamptz))`));
    if (!over) return undefined;
    return db.transaction(async (tx) => {
      const table = await openTable(tx, sessionId, true);
      if (table.session.status !== 'active') return undefined;
      const c = new Changes(table, now(), isConnected);
      c.expire();
      await saveTable(tx, table);
      if (c.lines.length) await writeLog(tx, sessionId, randomUUID(), 'only', {}, { text: c.lines.join(' ') });
      return c.notices;
    });
  }

  /** There is a phone in this session at `at`. */
  const seen = (sessionId: string, at: number) => db.update(sessions).set({ lastSeenAt: new Date(at) })
    .where(and(eq(sessions.id, sessionId), ne(sessions.status, 'ended'), lte(sessions.lastSeenAt, new Date(at - SEEN_MS))));

  /** Ends the sessions that had no phone for 12 hours at `at`, and says which. */
  async function endForgotten(at: number): Promise<string[]> {
    const forgotten = and(ne(sessions.status, 'ended'), lte(sessions.lastSeenAt, new Date(at - FORGOTTEN_MS)));
    const ended: string[] = [];
    for (const { id } of await db.select({ id: sessions.id }).from(sessions).where(forgotten)) {
      await db.transaction(async (tx) => {
        // Again with the lock: somebody may just have come back.
        const [still] = await tx.select({ id: sessions.id }).from(sessions).where(and(eq(sessions.id, id), forgotten)).for('update');
        if (!still) return;
        await endSession(tx, id);
        await writeLog(tx, id, randomUUID(), 'only', {}, { text: 'The session has ended: nobody was here for 12 hours.' });
        ended.push(id);
      });
    }
    return ended;
  }

  // ---- What each phone shows ----

  /** The open sessions this account made. */
  const hostedBy = async (accountId: string): Promise<string[]> =>
    (await db.select({ id: sessions.id }).from(sessions).where(and(eq(sessions.hostAccountId, accountId), ne(sessions.status, 'ended')))).map((s) => s.id);

  const hasEnded = async (sessionId: string) => (await sessionRow(db, sessionId, false)).status === 'ended';

  /** Everybody at a table may read everybody's hero, as they could by asking. */
  const look = async (caller: Caller, { code, participantId }: Input<'session:look'>) => {
    const { sessionId } = await placeOf(caller, code);
    const answer = await db.transaction(async (tx) => {
      const table = await openTable(tx, sessionId, false);
      const person = table.people.filter(isPlayer).find((p) => p.id === participantId);
      if (!person) throw notFound('Hero');
      return { character: person.character, sheet: sheetOf(table, person), state: person.state };
    }, { isolationLevel: 'repeatable read', accessMode: 'read only' });
    return { answer, notices: [] };
  };

  /** What these participants see, and a host without a seat, all from the same moment. */
  const views = (sessionId: string, ids: string[]): Promise<{ host: SessionView; seated: Map<string, SessionView> }> => db.transaction(async (tx) => {
    const table = await openTable(tx, sessionId, false);
    const rows = await tx.select({ at: sessionLog.at, entry: sessionLog.entry }).from(sessionLog)
      .where(and(eq(sessionLog.sessionId, sessionId), sql`${sessionLog.entry}->>'text' <> ''`))
      .orderBy(desc(sessionLog.at), desc(sessionLog.id)).limit(LOG_SHOWN);
    const log = rows.reverse().map(({ at, entry }) => ({ at: at.toISOString(), text: (entry as LogEntry).text! }));
    const seated = table.people.filter(isPlayer).filter((p) => ids.includes(p.id));
    return { host: viewFor(table, log), seated: new Map(seated.map((p) => [p.id, { ...viewFor(table, log), me: mineOf(table, p) }])) };
  }, { isolationLevel: 'repeatable read', accessMode: 'read only' });

  function viewFor({ session: { id, code, status, summary }, people }: Table, log: SessionView['log']): SessionView {
    return {
      session: { id, code, status },
      participants: people.map((p) => ({ id: p.id, name: p.name, hasPhone: !!p.accountId, connected: isConnected(p.id), ...(p.state && { status: p.state.status }) }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      log,
      ...(summary && { summary }),
    };
  }

  function mineOf(table: Table, me: Player): SessionView['me'] {
    const { people, effects, pending } = table;
    const shown = (row: Running): ActiveEffect => ({
      id: row.id, sourceId: row.sourceContentId, targetName: row.targetName, casterName: people.find((p) => p.id === row.casterId)!.name,
      effects: row.effects, focus: row.focus,
      ...(row.roundsLeft !== null && { roundsLeft: row.roundsLeft }), ...(row.expiresAt && { expiresAt: row.expiresAt.toISOString() }),
    });
    const mine = pending.filter((p) => p.participantId === me.id);
    const open = mine.find((p) => !p.state.due) ?? mine[0];
    const due = mine.filter((p) => p.state.due)
      .map(({ state: { actionId, action } }) => ({ actionId, step: action.step, spellId: spellIn(action.request.subject) }));
    return {
      participantId: me.id, character: me.character, sheet: sheetOf(table, me), state: me.state,
      effects: effects.filter((row) => row.targetId === me.id).map(shown),
      casting: effects.filter((row) => row.casterId === me.id).map(shown),
      ...(open && { pending: { actionId: open.state.actionId, step: open.state.action.step } }),
      ...(due.length > 0 && { due }),
    };
  }

  return {
    create, join, addPerson, start, end, startStep, advance, endTurn, dismiss, adjust, setStatus, toggleLight, expire, seen, endForgotten, hostedBy, hasEnded, views, look, applyMutations,
    endSession,
  };
}
export type Sessions = ReturnType<typeof createSessions>;
