import { CirclePlus, Pencil, Copy, Gift, Sparkles, SlidersHorizontal, Trash2, UserRound, X } from 'lucide-react';
import { useDeferredValue, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { ContentEntry } from '../../../shared/protocol';
import { api, ApiError, messageOf } from '../api';
import { describe } from '../library/describe';
import { BLOCKS } from '../library/merge';
import { forgetSaved, wasSaved } from '../library/saved';
import { search } from '../library/search';
import { inUse, useLibrary } from '../library/store';
import { GiveToHero } from './invent/GiveToHero';
import { TryOnHero } from './invent/TryOnHero';
import { BLOCK, describeBlock, KINDS, kindName, kindPlural, languageFrom, plain, shortNote, sourceName, type Line } from '../library/words';
import { go, to } from '../route';
import { AccountSheet } from './AccountSheet';
import { Button, IconButton, LinkButton } from '../ui/Button';
import { Empty, Loading, Notice } from '../ui/feedback';
import { SearchField, Select } from '../ui/fields';
import { LongList } from '../ui/LongList';
import { Picture } from '../ui/Picture';
import { Row } from '../ui/Row';
import { Screen } from '../ui/Screen';
import { Sheet } from '../ui/Sheet';

const wide = '(min-width: 900px)';
const useWide = () => useSyncExternalStore(
  (changed) => {
    const media = window.matchMedia?.(wide);
    media?.addEventListener('change', changed);
    return () => media?.removeEventListener('change', changed);
  },
  () => window.matchMedia?.(wide).matches ?? false,
);

/** What the address keeps about the list, so going back finds it the same. */
const FILTERS = ['source', 'list', 'tier', 'tag'] as const;
type Wanted = Partial<Record<'kind' | 'q' | (typeof FILTERS)[number], string>>;
const wantedFrom = (query: URLSearchParams): Wanted =>
  Object.fromEntries((['kind', 'q', ...FILTERS] as const).flatMap((k) => (query.get(k) ? [[k, query.get(k)!]] : [])));

const matches = ({ content: c }: ContentEntry, { kind, source, list, tier, tag }: Wanted) =>
  (!kind || c.kind === kind) && (!source || c.source === source) && (!tag || c.tags.includes(tag))
  && (!list || !!c.spell?.lists.includes(list)) && (!tier || c.spell?.tier === Number(tier));

function FilterSheet({ wanted, found, onChange, onClose }: { wanted: Wanted; found: number; onChange: (next: Wanted) => void; onClose: () => void }) {
  const library = useLibrary();
  const inKind = useMemo(() => library.entries.map((e) => e.content).filter((c) => !wanted.kind || c.kind === wanted.kind), [library, wanted.kind]);
  const set = (key: keyof Wanted) => (value: string) => onChange({ ...wanted, [key]: value });
  const lists = inUse(inKind, (c) => c.spell?.lists ?? []);
  const tiers = inUse(inKind, (c) => (c.spell ? [String(c.spell.tier)] : [])).sort();
  const sources = inUse(inKind, (c) => [c.source]);
  const tags = inUse(inKind, (c) => c.tags).sort();
  return (
    <Sheet title="Filter" onClose={onClose} foot={(
      <div className="actions">
        {FILTERS.some((f) => wanted[f]) && <Button look="quiet" onClick={() => onChange({ kind: wanted.kind, q: wanted.q })}>Clear</Button>}
        <Button look="main" grow onClick={onClose}>{found ? `Show ${found}` : 'Nothing matches'}</Button>
      </div>
    )}>
      {lists.length > 0 && <Select label="Spell list" value={wanted.list ?? ''} onChange={set('list')} placeholder="Any list" clearable options={lists.map((l) => ({ value: l, label: plain(l) }))} />}
      {tiers.length > 0 && <Select label="Tier" value={wanted.tier ?? ''} onChange={set('tier')} placeholder="Any tier" clearable options={tiers.map((t) => ({ value: t, label: `Tier ${t}` }))} />}
      {sources.length > 0 && <Select label="Comes from" value={wanted.source ?? ''} onChange={set('source')} placeholder="Anywhere" clearable options={sources.map((s) => ({ value: s, label: sourceName(s) }))} />}
      {tags.length > 0 && <Select label="Marked as" value={wanted.tag ?? ''} onChange={set('tag')} placeholder="Anything" clearable options={tags.map((t) => ({ value: t, label: plain(t) }))} />}
    </Sheet>
  );
}

function List({ wanted, openId, pane }: { wanted: Wanted; openId?: string; pane: boolean }) {
  const library = useLibrary();
  const [sheet, setSheet] = useState<'filter' | 'account' | null>(null);
  // The box answers at once; a long list may follow a moment later.
  const [typed, setTyped] = useState(wanted.q ?? '');
  const text = useDeferredValue(typed.trim());
  const change = (next: Wanted) => go(to(openId ? ['library', openId] : ['library'], next), { replace: true });
  const write = (value: string) => { setTyped(value); change({ ...wanted, q: value.trim() }); };
  // Back, or a link, changed the address from outside.
  const q = wanted.q ?? '';
  useEffect(() => setTyped((old) => (old.trim() === q ? old : q)), [q]);

  const { kind, source, list, tier, tag } = wanted;
  const filters = { kind, source, list, tier, tag };
  const browsing = !kind && !text && !FILTERS.some((f) => wanted[f]);
  const found = useMemo(
    () => (browsing ? [] : search(library.entries.filter((e) => matches(e, { kind, source, list, tier, tag })), text)),
    [library, browsing, text, kind, source, list, tier, tag],
  );
  const address = JSON.stringify({ ...filters, text });
  const first = useRef(address);
  useEffect(() => { if (first.current !== address) { first.current = address; if (!pane) window.scrollTo(0, 0); } }, [address, pane]);

  const row = (e: ContentEntry) => (
    <li key={e.content.id}>
      <Row title={e.content.name} note={[e.mine && 'Yours', shortNote(e.content, !!kind)].filter(Boolean).join(' · ')} picture={e.content} href={to(['library', e.content.id], wanted)} current={openId === e.content.id} />
    </li>
  );
  const kinds = useMemo(() => {
    const counts = new Map<string, number>();
    for (const { content } of library.entries) counts.set(content.kind, (counts.get(content.kind) ?? 0) + 1);
    const place = (k: string) => { const i = KINDS.indexOf(k); return i < 0 ? KINDS.length : i; };
    return [...counts].sort(([a], [b]) => place(a) - place(b) || a.localeCompare(b));
  }, [library]);
  const own = useMemo(() => library.entries.filter((e) => e.custom), [library]);
  const active = FILTERS.filter((f) => wanted[f]);
  const word = (f: (typeof FILTERS)[number]) => (f === 'source' ? sourceName(wanted.source!) : f === 'tier' ? `Tier ${wanted.tier}` : plain(wanted[f]!));

  return (
    <Screen title={kind ? kindPlural(kind) : 'Library'} back={kind ? to(['library']) : to([])} pane={pane}
      end={!kind && <IconButton label="Account" icon={<UserRound size={24} aria-hidden />} onClick={() => setSheet('account')} />}
      under={(
        <div className="find">
          <SearchField value={typed} onChange={write} placeholder={kind ? `Search ${kindPlural(kind).toLowerCase()}` : 'Search everything'} />
          {!browsing && <Button icon={<SlidersHorizontal size={20} aria-hidden />} onClick={() => setSheet('filter')}>Filter</Button>}
        </div>
      )}
      foot={<div className="actions"><LinkButton look={openId ? 'plain' : 'main'} grow href={to(['new'], { kind })} icon={<CirclePlus size={20} aria-hidden />}>{kind ? `Create ${/^[aeiou]/i.test(kindName(kind)) ? 'an' : 'a'} ${kindName(kind).toLowerCase()}` : 'Create'}</LinkButton></div>}>
      {active.length > 0 && (
        <div className="tags" role="group" aria-label="Filters in use">
          {active.map((f) => <button key={f} type="button" className="chip" aria-label={`Remove filter: ${word(f)}`} onClick={() => change({ ...wanted, [f]: undefined })}>{word(f)}<X size={16} aria-hidden /></button>)}
        </div>
      )}
      {browsing ? (
        <>
          {library.drafts.length > 0 && (
            <section className="group" aria-label="Not finished yet">
              <h2>Not finished yet</h2>
              <p className="quiet">Only you can see these.</p>
              <ul className="rows">{library.drafts.map((e) => <li key={e.content.id}><Row title={e.content.name} note={kindName(e.content.kind)} picture={e.content} href={to(['edit', e.content.id])} /></li>)}</ul>
            </section>
          )}
          {own.length > 0 && (
            <section className="group">
              <h2>Made at this table</h2>
              <ul className="rows">{own.slice(0, 5).map(row)}</ul>
              {own.length > 5 && <LinkButton look="quiet" href={to(['library'], { source: 'custom' })}>Show all {own.length}</LinkButton>}
            </section>
          )}
          {kinds.length === 0
            ? <Empty title="The library is empty">Create the first entry, or import the rules on the server.</Empty>
            : (
              <section className="group">
                <h2>Browse</h2>
                <ul className="rows">{kinds.map(([k, n]) => <li key={k}><Row title={kindPlural(k)} picture={{ id: '', kind: k }} href={to(['library'], { kind: k })} end={<span className="count">{n}</span>} /></li>)}</ul>
              </section>
            )}
        </>
      ) : found.length ? (
        <section className="group">
          <p className="quiet" role="status">{found.length} found</p>
          <LongList key={address} items={found} remember={address}>{row}</LongList>
        </section>
      ) : (
        <Empty title={text ? `Nothing called “${text}”` : 'Nothing matches these filters'}
          action={<>
            {text && <Button onClick={() => write('')}>Clear search</Button>}
            {active.length > 0 && <Button onClick={() => change({ kind, q: wanted.q })}>Clear filters</Button>}
          </>}>
          {text ? `Check the spelling${active.length ? ', clear the filters' : ''}${kind ? ', or search the whole library' : ''}. You can also create it.` : undefined}
        </Empty>
      )}
      {sheet === 'account' && <AccountSheet onClose={() => setSheet(null)} />}
      {sheet === 'filter' && <FilterSheet wanted={wanted} found={found.length} onChange={change} onClose={() => setSheet(null)} />}
    </Screen>
  );
}

function Lines({ lines, link }: { lines: Line[]; link: (id: string) => string }) {
  const library = useLibrary();
  const known = (refs?: string[]) => (refs ?? []).filter((id) => library.get(id));
  return (
    <ul className="rows">
      {lines.map((line, i) => {
        const refs = known(line.refs);
        return (
          <li key={i}>
            {refs.length === 1 ? <Row title={line.text} note={line.note} picture={library.get(refs[0]!)!.content} href={link(refs[0]!)} /> : (
              <div className="line">
                <span className="row-main"><span>{line.text}</span>{line.note && <span className="row-note">{line.note}</span>}</span>
                {refs.length > 1 && <span className="line-refs">{refs.map((id) => <a key={id} className="chip chip-picture" href={link(id)}><Picture of={library.get(id)!.content} size={48} />{library.name(id)}</a>)}</span>}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function Entry({ id, wanted, from, pane }: { id: string; wanted: Wanted; from?: string; pane: boolean }) {
  const library = useLibrary();
  const entry = library.get(id);
  const [problem, setProblem] = useState<{ gone: boolean; message: string } | null>(null);
  const [tries, setTries] = useState(0);
  const [sheet, setSheet] = useState<'try' | 'remove' | { give: string | undefined } | null>(null);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved] = useState(() => wasSaved(id));
  useEffect(forgetSaved, []);
  const back = pane && !from ? undefined : from ? to(['library', from], wanted) : to(['library'], wanted);

  // Archived entries are not in the list, but a character may still link to one.
  const missing = !entry;
  useEffect(() => {
    if (!missing) return;
    let here = true;
    setProblem(null);
    api.content.get(id).then(
      (found) => { if (here) library.put(found); },
      (e) => { if (here) setProblem({ gone: e instanceof ApiError && e.status === 404, message: messageOf(e) }); },
    );
    return () => { here = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, missing, tries]);

  if (!entry) {
    return (
      <Screen title="Library" back={back}>
        {!problem ? <Loading what="the entry" />
          : problem.gone ? <Empty title="This entry no longer exists" action={<LinkButton href={to(['library'])}>Go to the library</LinkButton>} />
            : <Empty title="No answer from the table" action={<Button onClick={() => setTries(tries + 1)}>Try again</Button>}>{problem.message}</Empty>}
      </Screen>
    );
  }

  const { content: c, mine, archived } = entry;
  const language = languageFrom(c);
  const givable = !!c.item && !archived;
  const blocks = BLOCKS.filter((b) => c[b] !== undefined).map((b) => ({ b, lines: describeBlock(b, c[b]!, library.name) })).filter((x) => x.lines.length);
  const remove = async () => {
    setRemoving(true);
    setError(null);
    try {
      await api.content.remove(id);
      library.archive(id);
      go(to(['library'], wanted), { replace: true });
    } catch (e) {
      setError(messageOf(e));
      setRemoving(false);
    }
  };
  return (
    <Screen title={c.name} back={back}
      foot={(
        <div className="actions">
          {mine
            ? !archived && <LinkButton href={to(['edit', id])} icon={<Pencil size={20} aria-hidden />}>Edit</LinkButton>
            : <LinkButton href={to(['new'], { from: id })} icon={<Copy size={20} aria-hidden />}>Make a copy</LinkButton>}
          <Button look="main" grow aria-label="Try it on a hero" icon={<Sparkles size={20} aria-hidden />} onClick={() => setSheet('try')}>Try it<span className="long"> on a hero</span></Button>
        </div>
      )}>
      <div className="entry-head"><Picture of={c} size="hero" /><p className="entry-note">{shortNote(c)}</p></div>
      {saved && (
        <Notice kind="good">
          <p>Saved. Everyone can find it in the library.</p>
          {givable && <p>A hero has it once you give it to them.</p>}
        </Notice>
      )}
      {givable && <div className="actions"><Button look={saved ? 'main' : 'plain'} icon={<Gift size={20} aria-hidden />} onClick={() => setSheet({ give: undefined })}>Give to a hero</Button></div>}
      {archived && <Notice>This is no longer in the library. Characters that have it keep it.</Notice>}
      {c.text ? <div className="prose">{c.text}</div> : <p className="prose">{describe(c, library.lookup)}</p>}
      {language && <p>Offered as a {language} language.</p>}
      {blocks.map(({ b, lines }) => (
        <section key={b} className="group"><h2>{BLOCK[b].title}</h2><Lines lines={lines} link={(ref) => to(['library', ref], { ...wanted, from: id })} /></section>
      ))}
      {c.tags.length > 0 && <p className="quiet">Tags: {c.tags.map((t) => plain(t).toLowerCase()).join(', ')}</p>}
      {mine && !archived && (
        <div className="entry-more">
          <LinkButton look="quiet" href={to(['new'], { from: id })} icon={<Copy size={20} aria-hidden />}>Make a copy</LinkButton>
          <Button look="danger" icon={<Trash2 size={20} aria-hidden />} onClick={() => setSheet('remove')}>Remove from the library</Button>
        </div>
      )}
      {sheet === 'try' && <TryOnHero content={c} onGive={givable ? (give) => setSheet({ give }) : undefined} onClose={() => setSheet(null)} />}
      {sheet !== null && typeof sheet === 'object' && <GiveToHero content={c} heroId={sheet.give} onClose={() => setSheet(null)} />}
      {sheet === 'remove' && (
        <Sheet title={`Remove ${c.name}?`} onClose={() => setSheet(null)} foot={(
          <div className="actions">
            <Button grow onClick={() => setSheet(null)}>Keep it</Button>
            <Button look="danger" grow busy={removing} onClick={() => void remove()}>Remove</Button>
          </div>
        )}>
          <p>Nobody will find it in the library any more. Characters that already have it keep it. This cannot be undone.</p>
          {error && <Notice kind="error">{error}</Notice>}
        </Sheet>
      )}
    </Screen>
  );
}

export function Library({ id, query }: { id?: string; query: URLSearchParams }) {
  const split = useWide();
  const wanted = wantedFrom(query);
  const entry = id && <Entry key={id} id={id} wanted={wanted} from={query.get('from') ?? undefined} pane={split} />;
  if (!split) return entry || <List key={wanted.kind ?? ''} wanted={wanted} pane={false} />;
  return (
    <div className="split">
      <div className="split-list"><List key={wanted.kind ?? ''} wanted={wanted} openId={id || undefined} pane /></div>
      <div className="split-entry">{entry || <div className="screen"><Empty title="Choose something to read">Pick a type or search on the left.</Empty></div>}</div>
    </div>
  );
}
