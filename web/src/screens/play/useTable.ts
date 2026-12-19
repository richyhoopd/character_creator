import { useCallback, useEffect, useRef, useState } from 'react';
import type { Notice, SessionAnswers, SessionInput, SessionMessage, SessionView } from '../../../../shared/protocol';
import { ApiError, messageOf } from '../../api';
import { send, tableSocket, type TableSocket } from '../../socket';

export type Told = Notice & { key: number };
export type Say = <M extends SessionMessage>(message: M, input: SessionInput<M>) => Promise<SessionAnswers[M]>;

const unanswered = (e: unknown) => e instanceof ApiError && e.code === 'OFFLINE';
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
    const seated = () => {
      if (over || !s.connected) return;
      ready.current = true;
      setOnline(true);
      for (const go of waiting.current.splice(0)) go();
    };
    const sit = () => {
      if (!heroId) { seated(); return; }
      send(s, 'session:join', { code, characterId: heroId }).then(seated, (e: unknown) => {
        if (over) return;
        if (!unanswered(e)) setRefused(e instanceof ApiError ? e : new ApiError(0, 'ERROR', messageOf(e)));
        else if (s.connected) sit(); // no answer, but the line is open
      });
    };
    s.on('connect', sit);
    s.on('disconnect', (why) => {
      ready.current = false;
      setOnline(false);
      // socket.io comes back by itself, except when the server hung up.
      if (why === 'io server disconnect') s.connect();
    });
    s.on('connect_error', (e) => {
      if (e.message === 'NOT_SIGNED_IN') setRefused(new ApiError(401, 'NOT_SIGNED_IN', 'Sign in again to come back to the table'));
    });
    s.on('session:view', (v) => { if (v.session.code === code) setView(v); });
    s.on('notice', (n) => setNotices((all) => [...all, { ...n, key: ++told }]));
    s.connect();
    // A phone that was asleep should not wait for the next try.
    const wake = () => { if (document.visibilityState === 'visible' && !s.connected) s.connect(); };
    document.addEventListener('visibilitychange', wake);
    return () => {
      over = true;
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
  /** The next action clears the news. What has to be read aloud stays until the player dismisses it. */
  const clearNews = useCallback(() => setNotices((all) => all.filter((n) => n.kind === 'say')), []);
  return { view, online, refused, notices, say, dismiss, clearNews };
}
export type Table = ReturnType<typeof useTable>;
