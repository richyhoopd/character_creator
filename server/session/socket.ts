// The live connection: who is there, what they ask for, and what each phone is shown after it.
import type { FastifyInstance } from 'fastify';
import { Server, type Socket } from 'socket.io';
import type { z } from 'zod';
import { sessionMessages, type Account, type ClientEvents, type ServerEvents, type SessionAnswers, type SessionMessage } from '../../shared/protocol';
import { accountFrom } from '../auth';
import type { Db } from '../db/client';
import { ApiError, refusalFor } from '../errors';
import type { Delivery } from './changes';
import { createSessions, type Caller, type Result, type Seat } from './service';

type Data = { account: Account; seat?: Seat };
type Phone = Socket<ClientEvents, ServerEvents, Record<string, never>, Data>;
type Handlers = { [M in SessionMessage]: (phone: Phone, input: z.output<(typeof sessionMessages)[M]>) => Promise<Result<SessionAnswers[M]>> };

/** A phone that goes to sleep is noticed within about twice this time. */
const PING_MS = 5000;
const CLOCK_MS = 10_000;

const personRoom = (participantId: string) => `participant:${participantId}`;
const tableRoom = (sessionId: string) => `session:${sessionId}`;

export function attachSockets(app: FastifyInstance, db: Db, now: () => number) {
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
    for (const { to, ...notice } of notices) io.to(personRoom(to)).emit('notice', notice);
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
        if (!seated.length) break;
        for (const [id, view] of await sessions.views(sessionId, seated.map((s) => s.participantId))) io.to(personRoom(id)).emit('session:view', view);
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

  async function sit(phone: Phone, seat: Seat) {
    const { seat: old } = phone.data;
    // It can have gone while the database was answering.
    if (!phone.connected) return;
    if (old && old.participantId !== seat.participantId) {
      await phone.leave(personRoom(old.participantId));
      await phone.leave(tableRoom(old.sessionId));
      track(show(old.sessionId));
    }
    phone.data.seat = seat;
    await phone.join([personRoom(seat.participantId), tableRoom(seat.sessionId)]);
  }

  const handlers: Handlers = {
    'session:create': (phone) => sessions.create(phone.data.account.id),
    'session:join': async (phone, input) => {
      const result = await sessions.join(phone.data.account.id, input);
      await sit(phone, result.answer);
      return result;
    },
    'session:add-person': (phone, input) => sessions.addPerson(callerOf(phone), input),
    'session:start': (phone, input) => sessions.start(callerOf(phone), input),
    'session:end': (phone, input) => sessions.end(callerOf(phone), input),
    'action:start': (phone, input) => sessions.startStep(seatOf(phone), input),
    'action:advance': (phone, input) => sessions.advance(seatOf(phone), input),
    'turn:end': (phone, input) => sessions.endTurn(seatOf(phone), input),
    'effect:dismiss': (phone, input) => sessions.dismiss(seatOf(phone), input),
    'self:adjust': (phone, input) => sessions.adjust(seatOf(phone), input),
    'self:status': (phone, input) => sessions.setStatus(seatOf(phone), input),
    'light:toggle': (phone, input) => sessions.toggleLight(seatOf(phone), input),
  };

  async function handle<M extends SessionMessage>(phone: Phone, message: M, args: unknown[]) {
    const last = args.at(-1);
    const answer = typeof last === 'function' ? (last as (ack: object) => void) : () => {};
    try {
      const input = sessionMessages[message].parse(args[0]) as z.output<(typeof sessionMessages)[M]>;
      const result = await handlers[message](phone, input);
      // In this order: whoever has the answer or the new view has already heard about it.
      deliver(result.notices);
      answer({ ok: true, ...result.answer });
      // A host without a seat changes a session that their own phone is not in.
      const changed = result.sessionId ?? phone.data.seat?.sessionId;
      if (changed) track(show(changed));
    } catch (error) {
      const { code, message: text } = refusalFor(error);
      answer({ ok: false, error: { code, message: text } });
    }
  }

  io.use((phone, next) => {
    accountFrom(db, phone.handshake.headers.cookie, now()).then((account) => {
      if (!account) return next(new Error('NOT_SIGNED_IN'));
      phone.data.account = account;
      next();
    }).catch((error: unknown) => next(new Error(refusalFor(error).code)));
  });

  io.on('connection', (phone) => {
    for (const message of Object.keys(sessionMessages) as SessionMessage[]) {
      phone.on(message, ((...args: unknown[]) => { if (!closing) track(handle(phone, message, args)); }) as never);
    }
    phone.on('disconnect', () => {
      if (phone.data.seat && !closing) track(show(phone.data.seat.sessionId));
    });
  });

  // ---- The clock, and closing ----

  const clock = setInterval(() => {
    for (const room of rooms.keys()) {
      const sessionId = room.startsWith('session:') && room.slice('session:'.length);
      if (sessionId) track(sessions.expire(sessionId).then((notices) => {
        if (!notices) return;
        deliver(notices);
        track(show(sessionId));
      }));
    }
  }, CLOCK_MS);
  clock.unref();

  // The app closes the HTTP server itself. The database may be closed as soon as the app is.
  app.addHook('preClose', async () => {
    closing = true;
    clearInterval(clock);
    io.disconnectSockets(true);
    io.engine.close();
    while (work.size) await Promise.all(work);
  });
}
