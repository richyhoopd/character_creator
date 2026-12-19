// The live session socket, typed from shared/protocol.ts.
import { io, type Socket } from 'socket.io-client';
import type { Ack, ClientEvents, ServerEvents, SessionAnswers, SessionInput, SessionMessage } from '../../shared/protocol';
import { ApiError } from './api';

export type TableSocket = Socket<ServerEvents, ClientEvents>;

/** Not connected yet: add the listeners, then call `connect()`. After every `connect` event send `session:join` again. */
export const tableSocket = (): TableSocket => io({ autoConnect: false });

const WAIT_MS = 8000;
const unreachable = () => new ApiError(0, 'OFFLINE', 'The table’s server does not answer. Check your connection and try again');

/**
 * Sends a message and gives its answer, or fails with an ApiError. Sending the same `actionId` again is safe.
 * Without a connection it fails at once: socket.io would keep the message and send it later, after the player was told it failed.
 */
export function send<M extends SessionMessage>(socket: TableSocket, message: M, input: SessionInput<M>): Promise<SessionAnswers[M]> {
  type Answered = (lost: Error | null, answer: Ack<SessionAnswers[M]>) => void;
  return new Promise((resolve, reject) => {
    if (!socket.connected) { reject(unreachable()); return; }
    // `lost`: no answer in time, or the connection ended while waiting.
    const answered: Answered = (lost, answer) => {
      if (lost) reject(unreachable());
      else if (answer.ok) resolve(answer);
      else reject(new ApiError(409, answer.error.code, answer.error.message));
    };
    const waiting = socket.timeout(WAIT_MS);
    // TypeScript cannot follow the link between the message and its own types through the event map.
    (waiting.emit as unknown as (message: M, input: SessionInput<M>, answered: Answered) => void).call(waiting, message, input, answered);
  });
}

/** One for each thing the player does. `crypto.randomUUID` does not exist on plain http. */
export const newActionId = (): string =>
  [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
