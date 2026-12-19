import { useMemo, useState } from 'react';
import type { Grant, Query } from '../../../shared/content';
import { inUse, useLibrary } from '../library/store';
import { describeGrant, kindPlural, KINDS, many, plain, type NameOf } from '../library/words';
import { Button } from '../ui/Button';
import { ContentPicker } from '../ui/ContentPicker';
import { Choice, FieldError, Select, Stepper } from '../ui/fields';
import { Row } from '../ui/Row';
import { Sheet } from '../ui/Sheet';
import { EditList, EntriesField, EntryField, WordsField, type Change } from './parts';
import type { FieldProblem } from './problems';
import { ALL_TIERS, withStored } from './values';

type Type = 'ref' | 'choose' | 'rollOn' | 'distribute' | 'oneOf';
const TYPES: { type: Type; title: string; note: string; start: Grant }[] = [
  { type: 'ref', title: 'One thing', note: 'A talent, a spell, an item: always the same', start: { ref: '' } },
  { type: 'choose', title: 'A choice', note: 'The player picks from a list', start: { choose: 1, from: [] } },
  { type: 'rollOn', title: 'A roll on a table', note: 'The dice decide', start: { rollOn: '' } },
  { type: 'distribute', title: 'Points for ability scores', note: 'The player spreads them', start: { distribute: 2, max: 2 } },
  { type: 'oneOf', title: 'One of these', note: 'The player picks one of several lines', start: { oneOf: [] } },
];
const typeOf = (g: Grant): Type => TYPES.find(({ type }) => type in g)!.type;

const LEVELS = Array.from({ length: 20 }, (_, i) => i + 1);
const levelOptions = (stored: number) => withStored(LEVELS, stored).map((l) => ({ value: String(l), label: l > 1 ? `At level ${l}` : 'From the start' }));

function FromQuery({ value, onChange }: { value: Query; onChange: (q: Query) => void }) {
  const library = useLibrary();
  const contents = useMemo(() => library.entries.map((e) => e.content), [library]);
  const lists = useMemo(() => inUse(contents, (c) => c.spell?.lists ?? []), [contents]);
  const tags = useMemo(() => inUse(contents.filter((c) => !value.kind || c.kind === value.kind), (c) => c.tags), [contents, value.kind]);
  const found = useMemo(() => (Object.keys(value).length ? library.lookup.query(value).length : 0), [library, value]);
  const set = (change: Query) => onChange(Object.fromEntries(Object.entries({ ...value, ...change }).filter(([, v]) => v !== undefined && v !== '' && !(Array.isArray(v) && !v.length))));
  return (
    <>
      <Select label="Type" value={value.kind ?? ''} placeholder="Any type" clearable onChange={(kind) => set({ kind })}
        options={withStored([...new Set<string>([...KINDS, ...contents.map((c) => c.kind)])], value.kind).map((k) => ({ value: k, label: kindPlural(k) }))} />
      {(!value.kind || value.kind === 'spell' || value.list !== undefined || value.tier !== undefined) && <>
        <Select label="Spell list" value={value.list ?? ''} placeholder="Any list" clearable onChange={(list) => set({ list })} options={withStored(lists, value.list).map((l) => ({ value: l, label: plain(l) }))} />
        <Select label="Tier" value={value.tier === undefined ? '' : String(value.tier)} placeholder="Any tier" clearable onChange={(t) => set({ tier: t ? Number(t) : undefined })}
          options={withStored(ALL_TIERS, value.tier).map((t) => ({ value: String(t), label: `Tier ${t}` }))} />
      </>}
      <WordsField label="With these tags" value={value.tags ?? []} onChange={(t) => set({ tags: t })} add="Add a tag to match" words={tags.map((t) => ({ value: t, label: plain(t).toLowerCase() }))} />
      <p className="quiet" role="status">{Object.keys(value).length ? `${many(found, 'entry', 'entries')} match now. New ones will be offered too.` : 'Narrow it by type, list, tier or tag.'}</p>
    </>
  );
}

function problemOf(g: Grant): string | undefined {
  if ('ref' in g && !g.ref) return 'Pick what it gives';
  if ('rollOn' in g && !g.rollOn) return 'Pick a table';
  if ('choose' in g) {
    if (!Array.isArray(g.from)) return Object.keys(g.from).length ? undefined : 'Say what they can pick from';
    if (g.from.length < g.choose) return g.from.length ? `Add ${many(g.choose - g.from.length, 'more entry', 'more entries')}, or let them pick fewer` : 'Add what they can pick from';
  }
  if ('oneOf' in g && g.oneOf.length < 2) return 'Add at least two lines to pick between';
  return undefined;
}

export function GrantSheet({ value, name, inside = false, onDone, onClose }: { value?: Grant; name: NameOf; inside?: boolean; onDone: (grant: Grant) => void; onClose: () => void }) {
  const [grant, setGrant] = useState<Grant | null>(value ?? null);
  const [tried, setTried] = useState(false);

  // The most common one takes a single tap once it is found.
  if (grant && !value && 'ref' in grant) return <ContentPicker title="What does it give?" onPick={([ref]) => onDone({ ref: ref! })} onClose={() => setGrant(null)} />;
  if (!grant) {
    return (
      <Sheet title="What does it give?" onClose={onClose}>
        <ul className="rows">
          {TYPES.filter((t) => !inside || t.type !== 'oneOf').map((t) => <li key={t.type}><Row title={t.title} note={t.note} onClick={() => setGrant(t.start)} /></li>)}
        </ul>
      </Sheet>
    );
  }

  const type = TYPES.find((t) => t.type === typeOf(grant))!;
  const problem = tried ? problemOf(grant) : undefined;
  const set = (change: object) => setGrant({ ...grant, ...change } as Grant);
  return (
    <Sheet title={type.title} onClose={onClose}
      foot={(
        <div className="actions">
          {!value && <Button look="quiet" onClick={() => { setTried(false); setGrant(null); }}>Back</Button>}
          <Button look="main" grow onClick={() => { if (problemOf(grant)) setTried(true); else onDone(grant); }}>Done</Button>
        </div>
      )}>
      {'ref' in grant && <EntryField label="It gives" value={grant.ref || undefined} onChange={(ref) => set({ ref })} />}
      {'choose' in grant && <>
        <Stepper label="How many they pick" min={1} max={100} value={grant.choose} onChange={(choose) => set({ choose })} />
        <Choice label="They pick from" value={Array.isArray(grant.from) ? 'these' : 'all'} onChange={(v) => set({ from: v === 'these' ? [] : {} })}
          options={[{ value: 'these', label: 'A list I make' }, { value: 'all', label: 'All of a type' }]} />
        {Array.isArray(grant.from)
          ? <EntriesField value={grant.from} onChange={(from) => set({ from })} add="Add entries" empty="Nothing to pick from yet." label="They can pick" />
          : <FromQuery value={grant.from} onChange={(from) => set({ from })} />}
      </>}
      {'rollOn' in grant && <>
        <Choice label="Which table" value={grant.rollOn === 'class-talents' ? 'class' : 'one'} onChange={(v) => set({ rollOn: v === 'class' ? 'class-talents' : '' })}
          options={[{ value: 'one', label: 'One in particular' }, { value: 'class', label: 'The talents of their class' }]} />
        {grant.rollOn !== 'class-talents' && <EntryField label="Table" filter={hasTable} value={grant.rollOn || undefined} onChange={(id) => set({ rollOn: id })} />}
      </>}
      {'distribute' in grant && <>
        <Stepper label="Points to spread" min={1} max={Math.max(20, grant.distribute)} value={grant.distribute} onChange={(n) => set({ distribute: n, max: Math.min(grant.max, n) })} />
        <Stepper label="In one ability, at most" min={1} max={grant.distribute} value={grant.max} onChange={(max) => set({ max })} />
      </>}
      {'oneOf' in grant && <GrantList value={grant.oneOf} onChange={(oneOf) => set({ oneOf })} name={name} inside add="Add a line" empty="Add the lines to pick between." path="" />}
      {!inside && <Select label="When they get it" value={String(Math.max(1, grant.atLevel ?? 1))} options={levelOptions(Math.max(1, grant.atLevel ?? 1))}
        onChange={(l) => { const { atLevel: _, ...rest } = grant; setGrant((l === '1' ? rest : { ...rest, atLevel: Number(l) }) as Grant); }} />}
      {problem && <FieldError>{problem}</FieldError>}
    </Sheet>
  );
}
const hasTable = (e: { content: { table?: unknown } }) => !!e.content.table;

export function GrantList({ value, onChange, name, inside, add, empty = 'Nothing yet. Add a talent, a choice or a roll.', problems, path }: {
  value: Grant[]; onChange: Change<Grant[]>; name: NameOf; inside?: boolean; add?: string; empty?: string; problems?: FieldProblem[]; path: string;
}) {
  return (
    <EditList items={value} onChange={onChange} add={add} empty={empty} problems={problems} path={path}
      say={(g) => ({ text: describeGrant(g, name) })} sheet={(a) => <GrantSheet {...a} name={name} inside={inside} />} />
  );
}
