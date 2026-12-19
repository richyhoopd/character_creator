import { useCallback, useEffect, useRef, useState } from 'react';
import type { Notice, SessionAnswers, SessionInput, SessionMessage, SessionView } from '../../../../shared/protocol';
import { ApiError, messageOf } from '../../api';
import { send, tableSocket, type TableSocket } from '../../socket';

export type Told = Notice & { key: number };
export type Say = <M extends SessionMessage>(message: M, input: SessionInput<M>) => Promise<SessionAnswers[M]>;

const unanswered = (e: unknown) => e instanceof ApiError && e.code === 'OFFLINE';
/** Trouble of the moment: the seat is still there, so ask again. */
const passing = (e: unknown) => e instanceof ApiError && ['INTERNAL', 'TOO_MANY_ATTEMPTS'].includes(e.code);
let told = 0;

/**
 * The live table. `online`: connected, and back in my seat when I have one. A message with an `actionId` whose answer
 * was lost is sent again by itself, with the same ID, so nothing happens twice and nothing is forgotten.
 */
export function useTable(code: string, heroId: string | undefined) {
  const [view, setView] = useState<SessionView | null>(null);
  const [online, setOnline] = useState(false);
  const [refused, setRefused] = useState<ApiError | null>(null);
  const [notices, setNotices] = useState<Told[]>([]);
  const socket = useRef<TableSocket | null>(null);
  const ready = useRef(false);
  const waiting = useRef<(() => void)[]>([]);

  useEffect(() => {
    const s = tableSocket();
    socket.current = s;
    let over = false;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const later = (again: () => void) => {
      clearTimeout(timer);
      timer = setTimeout(again, Math.min(1000 * 2 ** tries++, 5000));
    };
    const seated = () => {
      if (over || !s.connected) return;
      tries = 0;
      ready.current = true;
      setRefused(null);
      setOnline(true);
      for (const go of waiting.current.splice(0)) go();
    };
    const sit = () => {
      if (!heroId) { seated(); return; }
      send(s, 'session:join', { code, characterId: heroId }).then(seated, (e: unknown) => {
        if (over) return;
        if (passing(e)) { if (s.connected) later(sit); }
        else if (!unanswered(e)) setRefused(e instanceof ApiError ? e : new ApiError(0, 'ERROR', messageOf(e)));
        else if (s.connected) sit(); // no answer, but the line is open
      });
    };
    s.on('connect', sit);
    s.on('disconnect', (why) => {
      clearTimeout(timer);
      ready.current = false;
      setOnline(false);
      // socket.io comes back by itself, except when the server hung up.
      if (why === 'io server disconnect') s.connect();
    });
    s.on('connect_error', (e) => {
      if (e.message === 'NOT_SIGNED_IN') setRefused(new ApiError(401, 'NOT_SIGNED_IN', 'Sign in again to come back to the table'));
      else if (!s.active) later(() => s.connect()); // socket.io does not try again after the server said no
    });
    s.on('session:view', (v) => {
      // A host who also plays gets the view of the host first, without their hero. The one with the hero follows.
      if (v.session.code === code && (!heroId || v.me || v.session.status === 'ended')) setView(v);
    });
    s.on('notice', (n) => {
      const key = ++told;
      // Only the newest is read aloud. One action can have something for several people.
      const old = (o: Told) => n.kind === 'say' && o.kind === 'say' && (!n.from || o.from !== n.from);
      setNotices((all) => [...all.filter((o) => !old(o)), { ...n, key }]);
    });
    s.connect();
    // A phone that was asleep should not wait for the next try.
    const wake = () => { if (document.visibilityState === 'visible' && !s.connected) { clearTimeout(timer); s.connect(); } };
    document.addEventListener('visibilitychange', wake);
    return () => {
      over = true;
      clearTimeout(timer);
      ready.current = false;
      document.removeEventListener('visibilitychange', wake);
      s.removeAllListeners();
      s.disconnect();
    };
  }, [code, heroId]);

  const say: Say = useCallback(async (message, input) => {
    for (;;) {
      try {
        return await send(socket.current!, message, input);
      } catch (e) {
        if (!unanswered(e) || !('actionId' in input)) throw e;
        if (!ready.current) await new Promise<void>((go) => { waiting.current.push(go); });
      }
    }
  }, []);

  const dismiss = useCallback((key: number) => setNotices((all) => all.filter((n) => n.key !== key)), []);
  /** The next action clears the news. What has to be read aloud stays until it is dismissed or there is something newer to read. */
  const clearNews = useCallback(() => setNotices((all) => all.filter((n) => n.kind === 'say')), []);
  return { view, online, refused, notices, say, dismiss, clearNews };
}
export type Table = ReturnType<typeof useTable>;
