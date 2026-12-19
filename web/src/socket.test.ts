// The real client against a real socket.io server: what a lost connection does to a message.
import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { io } from 'socket.io-client';
import { Server } from 'socket.io';
import { send, type TableSocket } from './socket';

let http: HttpServer;
let table: Server;
let socket: TableSocket;
let heard: string[];
let silent: boolean;

beforeEach(async () => {
  heard = [];
  silent = false;
  http = createServer();
  table = new Server(http, { cors: { origin: '*' } });
  table.on('connection', (s) => s.onAny((message: string, _input: unknown, ack?: (a: unknown) => void) => {
    heard.push(message);
    if (!silent) ack?.({ ok: true, id: 's1' });
  }));
  await new Promise<void>((done) => http.listen(0, '127.0.0.1', done));
  socket = io(`http://127.0.0.1:${(http.address() as AddressInfo).port}`, { autoConnect: false });
});
afterEach(async () => {
  socket.disconnect();
  await table.close();
});

const connected = () => new Promise<void>((done) => { socket.once('connect', () => done()); socket.connect(); });
const create = () => send(socket, 'session:create', { name: 'Friday' } as never);

it('gives the answer of the server', async () => {
  await connected();
  expect(await create()).toMatchObject({ ok: true, id: 's1' });
});

it('never sends a request it reported as failed, not even after a reconnect', async () => {
  await connected();
  socket.disconnect();
  await expect(create()).rejects.toMatchObject({ code: 'OFFLINE' });
  // As the app does: join again on every connect. What was buffered would arrive before this.
  await connected();
  await send(socket, 'session:join', { sessionId: 's1' } as never);
  expect(heard).toEqual(['session:join']);
}, 12_000);

it('fails as soon as the connection is lost while it waits', async () => {
  await connected();
  silent = true;
  const started = Date.now();
  const asked = create();
  await vi.waitFor(() => expect(heard).toEqual(['session:create']));
  table.disconnectSockets(true);
  await expect(asked).rejects.toMatchObject({ code: 'OFFLINE' });
  expect(Date.now() - started).toBeLessThan(2000);
}, 12_000);
