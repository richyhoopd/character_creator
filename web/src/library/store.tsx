// Everything in the library, loaded once and kept in memory: about a thousand entries. Searches never wait for the network.
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Content } from '../../../shared/content';
import type { Lookup } from '../../../shared/engine/build';
import type { ContentEntry } from '../../../shared/protocol';
import { api, messageOf } from '../api';
import { lookupOfEntries } from './lookup';

export type Library = {
  /** What can be found and picked, in name order. */
  entries: ContentEntry[];
  /** What this account has not finished. Only for its own list: nothing else offers them. */
  drafts: ContentEntry[];
  /** Any entry by ID, also archived ones that were opened. */
  get: (id: string) => ContentEntry | undefined;
  name: (id: string) => string;
  lookup: Lookup;
  /** Adds or replaces an entry the server just answered with. */
  put: (entry: ContentEntry) => void;
  /** After an entry was archived. */
  archive: (id: string) => void;
};

type State = { library: Library | null; error: string | null; reload: () => void };

const Context = createContext<State | null>(null);

const byName = (a: ContentEntry, b: ContentEntry) => a.content.name.localeCompare(b.content.name, 'en', { sensitivity: 'base' });

export function LibraryProvider({ children }: { children: ReactNode }) {
  const [all, setAll] = useState<Map<string, ContentEntry> | null>(null);
  const [error, setError] = useState<string | null>(null);

  /** Saved or archived while the list was on its way: that answer is older, so these win. */
  const changed = useRef(new Map<string, ContentEntry>());

  const load = useCallback(async () => {
    setError(null);
    changed.current = new Map();
    try {
      const entries = await api.content.all();
      // Entries opened by their own address may be archived: the list does not bring them, so they stay.
      setAll((old) => new Map([...[...(old ?? [])].filter(([, e]) => e.archived), ...entries.map((e): [string, ContentEntry] => [e.content.id, e]),
        ...changed.current]));
    } catch (e) {
      setError(messageOf(e));
    }
  }, []);

  useEffect(() => {
    void load();
    // Others at the table add entries too: look again when the player comes back to the app.
    const back = () => { if (document.visibilityState === 'visible') void load(); };
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, [load]);

  const library = useMemo((): Library | null => {
    if (!all) return null;
    const put = (entry: ContentEntry) => {
      changed.current.set(entry.content.id, entry);
      setAll((old) => new Map(old).set(entry.content.id, entry));
    };
    return {
      entries: [...all.values()].filter((e) => !e.archived && !e.draft).sort(byName),
      drafts: [...all.values()].filter((e) => !e.archived && e.draft).sort(byName),
      get: (id) => all.get(id),
      name: (id) => all.get(id)?.content.name ?? 'something that no longer exists',
      lookup: lookupOfEntries([...all.values()]),
      put,
      archive: (id) => { const entry = all.get(id); if (entry) put({ ...entry, archived: true }); },
    };
  }, [all]);

  // A failed reload is not worth a word while there is a library to show.
  const state = useMemo(() => ({ library, error: library ? null : error, reload: () => void load() }), [library, error, load]);
  return <Context value={state}>{children}</Context>;
}

export function useLibraryState(): State {
  const state = use(Context);
  if (!state) throw new Error('This needs a LibraryProvider around it');
  return state;
}

/** Only under a screen that already waited for the library. */
export function useLibrary(): Library {
  const { library } = useLibraryState();
  if (!library) throw new Error('The library is not loaded yet');
  return library;
}

/** The tags, spell lists and kinds in use, with the most used first. */
export function inUse(contents: Content[], of: (c: Content) => string[]): string[] {
  const counts = new Map<string, number>();
  for (const c of contents) for (const value of of(c)) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([value]) => value);
}
