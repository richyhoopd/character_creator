// The pieces every block editor is made of: lines that can be changed or removed, and lists of words or entries.
import { ChevronDown, CirclePlus, Plus, X } from 'lucide-react';
import { createContext, use, useMemo, useState, type ReactNode } from 'react';
import { slug } from '../../../shared/engine/build';
import { useLibrary } from '../library/store';
import { plain } from '../library/words';
import { Button, IconButton } from '../ui/Button';
import { ContentPicker } from '../ui/ContentPicker';
import { Empty } from '../ui/feedback';
import { FieldError, SearchField, Select, TextField, type Option } from '../ui/fields';
import { Row } from '../ui/Row';
import { Sheet } from '../ui/Sheet';
import { inside, type FieldProblem } from './problems';

/** `removed` says what was taken away, so the editor can offer it back. */
export type Change<T> = (next: T, removed?: string) => void;

export const DICE = ['d4', 'd6', 'd8', 'd10', 'd12'];
export const dieOptions: Option[] = DICE.map((d) => ({ value: d, label: d }));
export const without = <T,>(list: T[], at: number) => list.filter((_, i) => i !== at);
export const replaced = <T,>(list: T[], at: number, value: T) => list.map((x, i) => (i === at ? value : x));

/** Things said in one sentence each: tap to change, cross to remove, one button to add. */
export function EditList<T>({ items, say, onChange, add, empty, problems = [], path = '', full, sheet }: {
  items: T[];
  say: (item: T) => { text: string; note?: string };
  onChange: Change<T[]>;
  /** The word on the button. */
  add?: string;
  empty: string;
  problems?: FieldProblem[];
  path?: string;
  /** Why nothing more can be added, once that is so. */
  full?: string;
  /** The form: for a new one, or for the one given. */
  sheet: (a: { value?: T; onDone: (value: T) => void; onClose: () => void }) => ReactNode;
}) {
  const [open, setOpen] = useState<number | 'new' | null>(null);
  const done = (value: T) => {
    onChange(open === 'new' ? [...items, value] : replaced(items, open as number, value));
    setOpen(null);
  };
  return (
    <>
      {items.length > 0 ? (
        <ul className="rows">
          {items.map((item, i) => {
            const { text, note } = say(item);
            return (
              <li key={i}>
                <div className="edit-row">
                  <Row title={text} note={note} onClick={() => setOpen(i)} />
                  <IconButton label={`Remove: ${text}`} icon={<X size={20} aria-hidden />} onClick={() => onChange(without(items, i), text)} />
                </div>
                {inside(problems, `${path}[${i}]`).map((p) => <FieldError key={p.path + p.message}>{p.message}</FieldError>)}
              </li>
            );
          })}
        </ul>
      ) : <p className="quiet">{empty}</p>}
      <div><Button icon={<Plus size={20} aria-hidden />} disabled={!!full} onClick={() => setOpen('new')}>{add ?? 'Add'}</Button></div>
      {full && <p className="quiet">{full}</p>}
      {open !== null && sheet({ value: open === 'new' ? undefined : items[open], onDone: done, onClose: () => setOpen(null) })}
    </>
  );
}

const OTHER = 'other…';

/** A list of the usual values whose last option opens a field for any other one. A stored value that is not in the list is shown as it is. */
export function SelectOrWrite({ label, hint, value, options, placeholder, clearable, other, write, example, say = (v) => v, clean = (t) => t.trim(), bad, error, onChange }: {
  label: string; hint?: string; value?: string; options: Option[]; placeholder?: string; clearable?: boolean; error?: string;
  /** The last option, and the label and example of the field it opens. */
  other: string; write: string; example?: string;
  say?: (value: string) => string; clean?: (typed: string) => string; bad?: (typed: string) => string | undefined;
  onChange: (value: string | undefined) => void;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  const stored = value && typed === null && !options.some((o) => o.value === value) ? [{ value, label: say(value) }] : [];
  return (
    <div className="stack">
      <Select label={label} hint={hint} error={typed === null ? error : undefined} placeholder={placeholder} clearable={clearable} value={typed === null ? value ?? '' : OTHER}
        options={[...options, ...stored, { value: OTHER, label: other }]}
        onChange={(v) => { if (v === OTHER) setTyped(value ? say(value) : ''); else { setTyped(null); onChange(v || undefined); } }} />
      {typed !== null && <TextField label={write} placeholder={example} value={typed} maxLength={100} autoCapitalize="none" spellCheck={false} error={(typed && bad?.(typed)) || error}
        onChange={(t) => { setTyped(t); onChange(clean(t) || undefined); }} />}
    </div>
  );
}

export type Word = { value: string; label: string; note?: string };

/** A short list to pick from, with a search box once it is long. `own` lets the player write one that is not there. */
export function WordPicker({ title, words, own, onPick, onClose }: {
  title: string; words: Word[]; own?: string; onPick: (value: string) => void; onClose: () => void;
}) {
  const [typed, setTyped] = useState('');
  const text = typed.trim().toLowerCase();
  const found = words.filter((w) => w.label.toLowerCase().includes(text));
  const fresh = own && slug(typed) && !words.some((w) => slug(w.value) === slug(typed)) ? slug(typed) : '';
  return (
    <Sheet title={title} onClose={onClose} tall={words.length > 8}
      fixed={(own || words.length > 8) && <SearchField value={typed} onChange={setTyped} label={own ?? 'Search'} placeholder={own ?? 'Search by name'} />}>
      {found.length || fresh ? (
        <ul className="rows">
          {fresh && <li><Row title={`Use “${plain(fresh).toLowerCase()}”`} note="A new one" end={<CirclePlus size={20} aria-hidden />} onClick={() => onPick(fresh)} /></li>}
          {found.map((w) => <li key={w.value}><Row title={w.label} note={w.note} end={<Plus size={20} aria-hidden />} onClick={() => onPick(w.value)} /></li>)}
        </ul>
      ) : <Empty title={typed ? `Nothing called “${typed}”` : 'Nothing to pick here yet'} action={typed && <Button onClick={() => setTyped('')}>Show everything</Button>} />}
    </Sheet>
  );
}

/** A field that holds several things by name. */
function Chips({ label, hint, names, add, empty, onAdd, onRemove }: {
  label?: string; hint?: string; names: string[]; add: string; empty?: string; onAdd: () => void; onRemove: (at: number) => void;
}) {
  return (
    <div className="field" role="group" aria-label={label}>
      {label && <span className="field-label" aria-hidden>{label}</span>}
      {hint && <span className="field-hint">{hint}</span>}
      {!names.length && empty && <span className="quiet">{empty}</span>}
      <div className="tags">
        {names.map((name, i) => <button key={i} type="button" className="chip" aria-label={`Remove ${name}`} onClick={() => onRemove(i)}>{name}<X size={16} aria-hidden /></button>)}
        <button type="button" className="chip" onClick={onAdd}><Plus size={16} aria-hidden />{add}</button>
      </div>
    </div>
  );
}

export function WordsField({ label, hint, value, onChange, words, add, empty, own }: {
  label?: string; hint?: string; value: string[]; onChange: (value: string[]) => void; words: Word[]; add: string; empty?: string; own?: string;
}) {
  const [open, setOpen] = useState(false);
  const name = (v: string) => words.find((w) => w.value === v)?.label ?? plain(v).toLowerCase();
  return (
    <>
      <Chips label={label} hint={hint} names={value.map(name)} add={add} empty={empty} onAdd={() => setOpen(true)} onRemove={(i) => onChange(without(value, i))} />
      {open && <WordPicker title={add} own={own} words={words.filter((w) => !value.includes(w.value))} onClose={() => setOpen(false)} onPick={(v) => { onChange([...value, v]); setOpen(false); }} />}
    </>
  );
}

export function EntriesField({ label, hint, value, onChange, kinds, add, empty }: {
  label?: string; hint?: string; value: string[]; onChange: (value: string[]) => void; kinds?: string[]; add: string; empty?: string;
}) {
  const library = useLibrary();
  const [open, setOpen] = useState(false);
  const taken = useMemo(() => new Set(value), [value]);
  const filter = useMemo(() => (e: { content: { id: string } }) => !taken.has(e.content.id), [taken]);
  return (
    <>
      <Chips label={label} hint={hint} names={value.map(library.name)} add={add} empty={empty} onAdd={() => setOpen(true)} onRemove={(i) => onChange(without(value, i))} />
      {open && <ContentPicker title={add} kinds={kinds} filter={filter} multiple action="Add" onClose={() => setOpen(false)} onPick={(ids) => { onChange([...value, ...ids]); setOpen(false); }} />}
    </>
  );
}

/** A field that holds one entry. */
export function EntryField({ label, value, onChange, kinds, filter, clearable, error }: {
  label: string; value?: string; onChange: (id: string | undefined) => void; kinds?: string[];
  filter?: Parameters<typeof ContentPicker>[0]['filter']; clearable?: boolean; error?: string;
}) {
  const library = useLibrary();
  const [open, setOpen] = useState(false);
  return (
    <div className="field" role="group" aria-label={label}>
      <span className="field-label" aria-hidden>{label}</span>
      <div className="entry-field">
        <span className={value ? undefined : 'quiet'}>{value ? library.name(value) : 'Nothing picked'}</span>
        {value && clearable && <IconButton label={`Remove ${library.name(value)}`} icon={<X size={20} aria-hidden />} onClick={() => onChange(undefined)} />}
        <Button onClick={() => setOpen(true)}>{value ? 'Change' : 'Pick one'}</Button>
      </div>
      {error && <FieldError>{error}</FieldError>}
      {open && <ContentPicker title={label} kinds={kinds} filter={filter} onClose={() => setOpen(false)} onPick={([id]) => { onChange(id); setOpen(false); }} />}
    </div>
  );
}

/** For what few people need: keys and formulas. */
/** On the card itself: no keys and no formulas, only a word on where they are. */
export const Plainly = createContext(false);
export function Advanced({ children, start = false }: { children: ReactNode; start?: boolean }) {
  const [open, setOpen] = useState(start);
  if (use(Plainly)) return start ? <p className="quiet">Some finer details are under Advanced.</p> : null;
  return (
    <details className="advanced" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Advanced<ChevronDown size={20} aria-hidden /></summary>
      {open && <div className="stack">{children}</div>}
    </details>
  );
}

export const FORMULA_HINT = 'Dice, numbers and values of the character, such as 1d6 + @level.value';
