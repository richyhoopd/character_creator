import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from './Button';

const CHUNK = 60;
/** How many rows each address had, so going back finds the same row in place. */
const shownAt = new Map<string, number>();

/**
 * Rows a screenful at a time; more arrive before the end is reached. Give it a `key` that changes with the search.
 * `remember`: a name under which the length is kept for the next visit.
 */
export function LongList<T>({ items, children, remember }: { items: T[]; children: (item: T) => ReactNode; remember?: string }) {
  const [shown, setShown] = useState(() => (remember && shownAt.get(remember)) || CHUNK);
  const end = useRef<HTMLDivElement>(null);
  const left = items.length - shown;
  useEffect(() => { if (remember) shownAt.set(remember, shown); }, [remember, shown]);
  useEffect(() => {
    if (left <= 0 || typeof IntersectionObserver === 'undefined') return;
    const watch = new IntersectionObserver(([seen]) => { if (seen?.isIntersecting) setShown((n) => n + CHUNK); }, { rootMargin: '800px' });
    watch.observe(end.current!);
    return () => watch.disconnect();
  }, [left]);
  return (
    <>
      <ul className="rows">{items.slice(0, shown).map(children)}</ul>
      {left > 0 && <div ref={end} className="more"><Button look="quiet" onClick={() => setShown((n) => n + CHUNK)}>Show more</Button></div>}
    </>
  );
}
