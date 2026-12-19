// Test helper: one phone at the table, on a real socket. Everything waits for events, never for a fixed time.
import type { AddressInfo } from 'node:net';
import type { FastifyInstance } from 'fastify';
import { io, type Socket } from 'socket.io-client';
import type { ActionRequest, TargetRef } from '../../shared/engine/actions/types';
import type { Ack, ClientEvents, Notice, ServerEvents, SessionAnswers, SessionInput, SessionMessage, SessionView } from '../../shared/protocol';
import type { Browser } from './api';

/** What somebody with a seat is shown. */
type Seated = SessionView & { me: NonNullable<SessionView['me']> };

let made = 0;
export const newId = () => `action-${String(++made).padStart(6, '0')}`;

export class Phone {
  readonly socket: Socket<ServerEvents, ClientEvents>;
  readonly views: SessionView[] = [];
  readonly notices: Notice[] = [];
  private waiting = new Set<() => void>();

  constructor(app: FastifyInstance, readonly who: Browser | undefined, readonly characterId: string) {
    const { port } = app.server.address() as AddressInfo;
    const cookie = who?.cookie();
    this.socket = io(`http://127.0.0.1:${port}`, { forceNew: true, reconnection: false, ...(cookie && { extraHeaders: { cookie } }) });
    this.socket.on('session:view', (view) => { this.views.push(view); this.waiting.forEach((check) => check()); });
    this.socket.on('notice', (notice) => { this.notices.push(notice); this.waiting.forEach((check) => check()); });
  }

  /** The last one. A host without a seat has no `me` in it: look at `views` for those. */
  get view(): Seated { return this.views.at(-1) as Seated; }
  get id(): string { return this.view.me.participantId; }
  said = (kind: Notice['kind']) => this.notices.filter((n) => n.kind === kind).map((n) => n.text);

  /** Resolves as soon as it is true. If it never is, the test times out and this says what it waited for. */
  until(what: (phone: this) => boolean): Promise<void> {
    return new Promise((resolve, reject) => {
      const late = setTimeout(() => {
        this.waiting.delete(check);
        reject(new Error(`Never happened: ${what}\nnotices: ${JSON.stringify(this.notices)}\nstate: ${JSON.stringify(this.view?.me?.state)}`));
      }, 4000);
      const check = () => {
        if (!what(this)) return;
        clearTimeout(late);
        this.waiting.delete(check);
        resolve();
      };
      this.waiting.add(check);
      check();
    });
  }

  send<M extends SessionMessage>(message: M, input: SessionInput<M>): Promise<Ack<SessionAnswers[M]>> {
    return this.socket.timeout(4000).emitWithAck(message, ...([input] as never)) as Promise<Ack<SessionAnswers[M]>>;
  }

  /** Sends it and expects it to work. */
  async ok<M extends SessionMessage>(message: M, input: SessionInput<M>): Promise<{ ok: true } & SessionAnswers[M]> {
    const answer = await this.send(message, input);
    if (!answer.ok) throw new Error(`${message}: ${JSON.stringify(answer.error)}`);
    return answer;
  }

  /** Sends it and expects a refusal. */
  async refused<M extends SessionMessage>(message: M, input: SessionInput<M>): Promise<string> {
    const answer = await this.send(message, input);
    if (answer.ok) throw new Error(`${message} was accepted`);
    return answer.error.code;
  }

  /** Starts an action and answers every roll but the last, which comes back ready to be sent. */
  async upToLast(request: ActionRequest, ...rolls: number[][]) {
    const actionId = newId();
    let { step } = await this.ok('action:start', { actionId, request });
    for (const dice of rolls.slice(0, -1)) ({ step } = await this.ok('action:advance', { actionId, stepId: stepId(step), input: { dice } }));
    return { actionId, stepId: stepId(step), input: { dice: rolls.at(-1)! } };
  }

  async act(request: ActionRequest, ...rolls: number[][]) {
    return this.ok('action:advance', await this.upToLast(request, ...rolls));
  }

  cast = (subject: string, targets: TargetRef[], ...rolls: number[][]) =>
    this.act({ type: 'spell', subject, targets }, ...(rolls.length ? rolls : [[15]]));
  endTurn = () => this.ok('turn:end', { actionId: newId() });

  close() { this.socket.disconnect(); }
}

const stepId = (step: { type: string; id?: string }) => step.id ?? step.type;
