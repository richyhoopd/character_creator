import { Check, Hammer, Plus } from 'lucide-react';
import { useDeferredValue, useMemo, useState } from 'react';
import type { Content } from '../../../shared/content';
import type { ContentEntry } from '../../../shared/protocol';
import { gist } from '../library/describe';
import { search } from '../library/search';
import { useLibrary } from '../library/store';
import { kindPlural, shortNote } from '../library/words';
import { Button } from './Button';
import { Empty } from './feedback';
import { SearchField, Select } from './fields';
import { LongList } from './LongList';
import { Readable } from './Readable';
import { Row } from './Row';
import { Sheet } from './Sheet';

/** A sheet to find entries by name. One: the tap is the choice. Several: they are ticked, then confirmed below. */
export function ContentPicker({ title, kinds, ids, filter, note, onMake, multiple, count, start = [], action = 'Use', onPick, onClose }: {
  title: string;
  /** Only these kinds; with more than one, or none given, the player can narrow by kind. */
  kinds?: string[];
  /** Only these entries. */
  ids?: string[];
  filter?: (entry: ContentEntry) => boolean;
  /** The line under each name, where the usual one does not tell them apart. */
  note?: (content: Content) => string;
  /** For what is not in the list. */
  onMake?: () => void;
  multiple?: boolean;
  /** Exactly this many, with `multiple`. */
  count?: number;
  /** Already ticked, with `multiple`. */
  start?: string[];
  /** The word on the button, with `multiple`: "Use 2". */
  action?: string;
  onPick: (ids: string[]) => void;
  onClose: () => void;
}) {
  const library = useLibrary();
  const [typed, setTyped] = useState('');
  const [kind, setKind] = useState('');
  const [picked, setPicked] = useState<string[]>(start);
  const text = useDeferredValue(typed);

  const offered = useMemo(
    () => (ids ? ids.map(library.get).filter((e): e is ContentEntry => !!e) : library.entries)
      .filter((e) => (!kinds || kinds.includes(e.content.kind)) && (!filter || filter(e))),
    [library, ids, kinds, filter],
  );
  const inside = useMemo(() => [...new Set(offered.map((e) => e.content.kind))].sort((a, b) => kindPlural(a).localeCompare(kindPlural(b))), [offered]);
  const found = useMemo(() => search(offered, text).filter((e) => !kind || e.content.kind === kind), [offered, text, kind]);

  const full = count !== undefined && picked.length >= count;
  const tap = (id: string) => {
    if (!multiple) return onPick([id]);
    setPicked((old) => (old.includes(id) ? old.filter((x) => x !== id) : count === 1 ? [id] : full ? old : [...old, id]));
  };
  const ready = count === undefined ? picked.length > 0 : picked.length === count;

  return (
    <Sheet title={title} onClose={onClose} tall
      fixed={<>
        <SearchField value={typed} onChange={setTyped} />
        {inside.length > 1 && <Select label="Type" hideLabel value={kind} onChange={setKind} placeholder="All types" clearable options={inside.map((k) => ({ value: k, label: kindPlural(k) }))} />}
      </>}
      foot={multiple && (
        <div className="actions">
          <Button look="main" grow disabled={!ready} onClick={() => onPick(picked)}>
            {count !== undefined && !ready ? `${picked.length} of ${count} picked` : picked.length ? `${action} ${picked.length}` : 'Pick at least one'}
          </Button>
        </div>
      ) || onMake && <div className="actions"><Button grow icon={<Hammer size={20} aria-hidden />} onClick={onMake}>Make your own</Button></div>}>
      {found.length === 0
        ? (
          <Empty title={text ? `Nothing called “${text}”` : 'Nothing to pick here yet'}
            action={(text || kind) && <Button onClick={() => { setTyped(''); setKind(''); }}>Show everything</Button>} />
        ) : (
          <LongList key={`${text}|${kind}`} items={found}>
            {({ content, mine }) => {
              const on = picked.includes(content.id);
              // Spells that a hero is offered: what they do is what tells them apart.
              const offer = !!ids && !!content.spell;
              const said = note ? note(content) : offer ? gist(content, library.lookup) : shortNote(content);
              const row = (
                  <Row title={content.name} note={[mine && 'Yours', said].filter(Boolean).join(' · ')} picture={content} onClick={() => tap(content.id)} pressed={multiple ? on : undefined}
                    end={multiple ? <span className={`tick-box${on ? ' tick-on' : ''}`}>{on && <Check size={18} aria-hidden />}</span> : <Plus size={20} aria-hidden />} />
              );
              return <li key={content.id}>{offer ? <Readable entry={content} picked={on} full={full && count !== 1} onPick={() => tap(content.id)}>{row}</Readable> : row}</li>;
            }}
          </LongList>
        )}
    </Sheet>
  );
}
