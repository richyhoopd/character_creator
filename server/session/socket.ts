// The live connection: who is there, what they ask for, and what each phone is shown after it.
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { Server, type Socket } from 'socket.io';
import type { z } from 'zod';
import { sessionMessages, type Account, type ClientEvents, type ServerEvents, type SessionAnswers, type SessionMessage } from '../../shared/protocol';
import { Attempts, tooMany } from '../attempts';
import { accountFrom } from '../auth';
import type { Db } from '../db/client';
import { ApiError, refusalFor } from '../errors';
import { addressOf } from '../proxy';
import type { Delivery } from './changes';
import { createSessions, type Caller, type Result, type Seat } from './service';

/** `hosting`: the open sessions this account had made when the phone connected. */
type Data = { account: Account; seat?: Seat; hosting: string[] };
type Phone = Socket<ClientEvents, ServerEvents, Record<string, never>, Data>;
type Handlers = { [M in SessionMessage]: (phone: Phone, input: z.output<(typeof sessionMessages)[M]>) => Promise<Result<SessionAnswers[M]>> };

/** A phone that goes to sleep is noticed within about twice this time. */
const PING_MS = 5000;
const CODES_MS = 10 * 60_000;

const personRoom = (participantId: string) => `participant:${participantId}`;
const tableRoom = (sessionId: string) => `session:${sessionId}`;
/** Hosts without a seat. */
const hostRoom = (sessionId: string) => `host:${sessionId}`;

/** Returns what to call when a session was changed from somewhere else. */
export function attachSockets(app: FastifyInstance, db: Db, now: () => number, clockMs: number, behindProxy: boolean): (sessionId: string) => void {
  const io = new Server<ClientEvents, ServerEvents, Record<string, never>, Data>(app.server, {
    serveClient: false, maxHttpBufferSize: 64 * 1024, pingInterval: PING_MS, pingTimeout: PING_MS,
  });
  const { rooms } = io.of('/').adapter;
  const sessions = createSessions({ db, now, isConnected: (id) => rooms.has(personRoom(id)) });

  /** What is still running, so that closing can wait for it. */
  const work = new Set<Promise<void>>();
  let closing = false;
  const track = (job: Promise<void>) => {
    const tracked: Promise<void> = job.catch((error: unknown) => { refusalFor(error); }).finally(() => work.delete(tracked));
    work.add(tracked);
  };

  // ---- Out ----

  const deliver = (notices: Delivery[]) => {
    const from = randomUUID();
    for (const { to, ...notice } of notices) io.to(personRoom(to)).emit('notice', { ...notice, from });
  };

  const showing = new Map<string, { again: boolean }>();
  /** One at a time for each session, so that an older view never arrives after a newer one. */
  async function show(sessionId: string) {
    const busy = showing.get(sessionId);
    if (busy) {
      busy.again = true;
      return;
    }
    const turn = { again: true };
    showing.set(sessionId, turn);
    try {
      while (turn.again && !closing) {
        turn.again = false;
        const seated = [...(rooms.get(tableRoom(sessionId)) ?? [])].flatMap((id) => io.of('/').sockets.get(id)?.data.seat ?? []);
        if (!seated.length && !rooms.has(hostRoom(sessionId))) break;
        const views = await sessions.views(sessionId, seated.map((s) => s.participantId));
        for (const [id, view] of views.seated) io.to(personRoom(id)).emit('session:view', view);
        io.to(hostRoom(sessionId)).emit('session:view', views.host);
        // That was the last one. The host may go on to make another session.
        if (views.host.session.status === 'ended') io.in(hostRoom(sessionId)).socketsLeave(hostRoom(sessionId));
      }
    } finally {
      showing.delete(sessionId);
    }
  }

  // ---- In ----

  const seatOf = ({ data: { seat } }: Phone): Seat => {
    if (!seat) throw new ApiError(403, 'FORBIDDEN', 'Join a session first');
    return seat;
  };

  const callerOf = ({ data: { account, seat } }: Phone): Caller => ({ accountId: account.id, seat });

  async function stand(phone: Phone) {
    const { seat } = phone.data;
    if (!seat) return;
    phone.data.seat = undefined;
    await phone.leave(personRoom(seat.participantId));
    await phone.leave(tableRoom(seat.sessionId));
    track(show(seat.sessionId));
  }

  async function sit(phone: Phone, seat: Seat) {
    // It can have gone while the database was answering.
    if (!phone.connected) return;
    if (phone.data.seat?.participantId !== seat.participantId) await stand(phone);
    for (const room of phone.rooms) if (room.startsWith('host:')) await phone.leave(room);
    phone.data.seat = seat;
    await phone.join([personRoom(seat.participantId), tableRoom(seat.sessionId)]);
  }

  const handlers: Handlers = {
    'session:create': async (phone) => {
      const result = await sessions.create(phone.data.account.id);
      const { seat } = phone.data;
      // Whoever is still playing keeps seeing that session.
      if (seat && await sessions.hasEnded(seat.sessionId)) await stand(phone);
      if (!phone.data.seat && phone.connected) await phone.join(hostRoom(result.answer.sessionId));
      return result;
    },
    'session:join': async (phone, input) => {
      const result = await sessions.join(phone.data.account.id, input);
      await sit(phone, result.answer);
      return result;
    },
    'session:add-person': (phone, input) => sessions.addPerson(callerOf(phone), input),
    'session:start': (phone, input) => sessions.start(callerOf(phone), input),
    'session:end': (phone, input) => sessions.end(callerOf(phone), input),
    'session:look': (phone, input) => sessions.look(callerOf(phone), input),
    'action:start': (phone, input) => sessions.startStep(seatOf(phone), input),
    'action:advance': (phone, input) => sessions.advance(seatOf(phone), input),
    'turn:end': (phone, input) => sessions.endTurn(seatOf(phone), input),
    'effect:dismiss': (phone, input) => sessions.dismiss(seatOf(phone), input),
    'self:adjust': (phone, input) => sessions.adjust(seatOf(phone), input),
    'self:status': (phone, input) => sessions.setStatus(seatOf(phone), input),
    'light:toggle': (phone, input) => sessions.toggleLight(seatOf(phone), input),
  };

  const codesByAccount = new Attempts(now, 10, CODES_MS);
  const codesByAddress = new Attempts(now, 30, CODES_MS);

  /** Runs what needs a session code. Wrong codes count against the account and the address, so nobody finds one by trying. */
  async function guarded<T>(phone: Phone, run: () => Promise<T>): Promise<T> {
    const address = addressOf(behindProxy, phone.handshake.headers, phone.handshake.address);
    const counted: [Attempts, string][] = [[codesByAccount, phone.data.account.id], ...(address ? [[codesByAddress, address] as [Attempts, string]] : [])];
    const refund = (those: [Attempts, string][]) => { for (const [attempts, key] of those) attempts.refund(key); };
    for (const [i, [attempts, key]] of counted.entries()) {
      const wait = attempts.start(key);
      if (wait === undefined) continue;
      refund(counted.slice(0, i));
      throw tooMany('Too many wrong codes', wait);
    }
    try {
      const result = await run();
      refund(counted);
      return result;
    } catch (error) {
      if (!(error instanceof ApiError && (error.status === 404 || error.status === 403))) refund(counted);
      throw error;
    }
  }

  async function handle<M extends SessionMessage>(phone: Phone, message: M, args: unknown[]) {
    const last = args.at(-1);
    const answer = typeof last === 'function' ? (last as (ack: object) => void) : () => {};
    try {
      const input = sessionMessages[message].parse(args[0]) as z.output<(typeof sessionMessages)[M]>;
      const run = () => handlers[message](phone, input);
      const result = await ('code' in input && input.code ? guarded(phone, run) : run());
      // In this order: whoever has the answer or the new view has already heard about it.
      deliver(result.notices);
      answer({ ok: true, ...result.answer });
      // Nothing changed. A new view would also make every phone that is looking ask again.
      if (message === 'session:look') return;
      // A host without a seat changes a session that their own phone is not in.
      const changed = result.sessionId ?? phone.data.seat?.sessionId;
      if (changed) track(show(changed));
    } catch (error) {
      const { code, message: text } = refusalFor(error);
      answer({ ok: false, error: { code, message: text } });
    }
  }

  io.use((phone, next) => {
    accountFrom(db, phone.handshake.headers.cookie, now()).then(async (account) => {
      if (!account) return next(new Error('NOT_SIGNED_IN'));
      phone.data.account = account;
      phone.data.hosting = await sessions.hostedBy(account.id);
      next();
    }).catch((error: unknown) => next(new Error(refusalFor(error).code)));
  });

  io.on('connection', (phone) => {
    for (const message of Object.keys(sessionMessages) as SessionMessage[]) {
      phone.on(message, ((...args: unknown[]) => { if (!closing) track(handle(phone, message, args)); }) as never);
    }
    for (const sessionId of phone.data.hosting) {
      void phone.join(hostRoom(sessionId));
      if (!closing) track(show(sessionId));
    }
    phone.on('disconnect', () => {
      if (phone.data.seat && !closing) track(show(phone.data.seat.sessionId));
    });
  });

  // ---- The clock, and closing ----

  async function look(sessionId: string, at: number) {
    await sessions.seen(sessionId, at);
    const notices = await sessions.expire(sessionId);
    if (!notices) return;
    deliver(notices);
    track(show(sessionId));
  }

  let ticking = false;
  async function tick() {
    if (ticking) return;
    ticking = true;
    try {
      // One time for all of it: a session that was seen in this round cannot be forgotten in it.
      const at = now();
      const here = new Set([...rooms.keys()].flatMap((room) => /^(?:session|host):(.*)$/.exec(room)?.[1] ?? []));
      // One that fails must not stop the clock for the others, but it must not count as forgotten either.
      const looked = await Promise.allSettled([...here].map((id) => look(id, at)));
      const failed = looked.filter((l) => l.status === 'rejected');
      for (const { reason } of failed) refusalFor(reason);
      if (!failed.length && !closing) for (const id of await sessions.endForgotten(at)) track(show(id));
    } finally {
      ticking = false;
    }
  }
  const clock = setInterval(() => track(tick()), clockMs);
  clock.unref();

  // The app closes the HTTP server itself. The database may be closed as soon as the app is.
  app.addHook('preClose', async () => {
    closing = true;
    clearInterval(clock);
    io.disconnectSockets(true);
    io.engine.close();
    while (work.size) await Promise.all(work);
  });

  return (sessionId) => { if (!closing) track(show(sessionId)); };
}
