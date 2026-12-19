// The live session socket, typed from shared/protocol.ts.
import { io, type Socket } from 'socket.io-client';
import type { Ack, ClientEvents, ServerEvents, SessionAnswers, SessionInput, SessionMessage } from '../../shared/protocol';
import { ApiError } from './api';

export type TableSocket = Socket<ServerEvents, ClientEvents>;

/** Not connected yet: add the listeners, then call `connect()`. After every `connect` event send `session:join` again. */
export const tableSocket = (): TableSocket => io({ autoConnect: false });

const WAIT_MS = 8000;

/** Sends a message and gives its answer, or fails with an ApiError. Sending the same `actionId` again is safe. */
export function send<M extends SessionMessage>(socket: TableSocket, message: M, input: SessionInput<M>): Promise<SessionAnswers[M]> {
  return new Promise((resolve, reject) => {
    const unreachable = () => reject(new ApiError(0, 'OFFLINE', 'The table’s server does not answer. Check your connection and try again'));
    const timer = setTimeout(unreachable, WAIT_MS);
    const ack = (answer: Ack<SessionAnswers[M]>) => {
      clearTimeout(timer);
      if (answer.ok) resolve(answer);
      else reject(new ApiError(409, answer.error.code, answer.error.message));
    };
    // TypeScript cannot follow the link between the message and its own types through the event map.
    (socket.emit as (message: M, input: SessionInput<M>, ack: (answer: Ack<SessionAnswers[M]>) => void) => void).call(socket, message, input, ack);
  });
}

/** One for each thing the player does. `crypto.randomUUID` does not exist on plain http. */
export const newActionId = (): string =>
  [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
