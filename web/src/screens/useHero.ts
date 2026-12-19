import { useCallback, useEffect, useRef, useState } from 'react';
import type { CharacterView } from '../../../shared/protocol';
import { api, ApiError, messageOf } from '../api';
import { useLibrary } from '../library/store';
import { leave, settleHp } from './create/draft';

/** One change. It gets the hero as it is now, and doing it a second time must change nothing more. */
export type Work = (now: CharacterView) => Promise<CharacterView>;

export const unanswered = (e: unknown) => e instanceof ApiError && e.code === 'OFFLINE';

/**
 * The hero on the server. Changes are sent one after the other, in the order they were made. One whose answer was lost is
 * kept: `retry` looks at the hero first, then does it again.
 */
export function useHero(id: string) {
  const { lookup } = useLibrary();
  const [hero, setHero] = useState<CharacterView | null>(null);
  const [gone, setGone] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(0);
  const [canRetry, setCanRetry] = useState(false);
  const latest = useRef<CharacterView | null>(null);
  const queue = useRef(Promise.resolve());
  const unsent = useRef<Work[]>([]);

  const show = useCallback((view: CharacterView) => { latest.current = view; setHero(view); }, []);
  const keep = useCallback((works: Work[]) => { unsent.current = works; setCanRetry(works.length > 0); }, []);

  const enqueue = useCallback((step: () => Promise<void>) => {
    setWaiting((n) => n + 1);
    queue.current = queue.current.then(step).catch((e: unknown) => {
      if (e instanceof ApiError && e.status === 404 && !latest.current) setGone(true);
      else setProblem(messageOf(e));
    }).finally(() => setWaiting((n) => n - 1));
    return queue.current;
  }, []);

  const apply = useCallback(async (work: Work) => {
    show(await work(latest.current!));
    show(await settleHp(latest.current!, lookup));
  }, [lookup, show]);

  const load = useCallback(() => enqueue(async () => {
    setProblem(null);
    const view = await api.characters.get(id);
    show(view);
    // First what was cut off while the hero was made. If it is finished, that was the last of it.
    const settled = await settleHp(view, lookup);
    show(settled);
    leave(settled, lookup);
  }), [enqueue, id, lookup, show]);
  useEffect(() => { void load(); }, [load]);
  // After what is still being sent. A change without an answer is settled on the next visit.
  useEffect(() => () => {
    queue.current = queue.current.then(() => { if (latest.current && !unsent.current.length) leave(latest.current, lookup); });
  }, [lookup]);

  const change = useCallback((work: Work) => enqueue(async () => {
    if (!unsent.current.length) setProblem(null);
    try { await apply(work); } catch (e) {
      if (unanswered(e)) keep([...unsent.current, work]);
      throw e;
    }
  }), [apply, enqueue, keep]);

  const retry = useCallback(() => enqueue(async () => {
    const view = await api.characters.get(id).catch((e: unknown) => {
      if (e instanceof ApiError && e.status === 404) latest.current = null; // removed meanwhile, perhaps by what was sent
      throw e;
    });
    show(view);
    // A change cut off between its two halves is brought up to date before anything else.
    show(await settleHp(view, lookup));
    setProblem(null);
    while (unsent.current.length) {
      try { await apply(unsent.current[0]!); } catch (e) {
        if (!unanswered(e)) keep(unsent.current.slice(1));
        throw e;
      }
      keep(unsent.current.slice(1));
    }
  }), [apply, enqueue, id, keep, lookup, show]);

  return { hero, gone, problem, canRetry, busy: waiting > 0, change, retry, load, dismiss: () => setProblem(null) };
}
