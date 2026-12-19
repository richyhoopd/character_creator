import { Check, WandSparkles } from 'lucide-react';
import { useState } from 'react';
import type { NewCharacter } from '../../../../shared/protocol';
import { api } from '../../api';
import { useLibrary } from '../../library/store';
import { Button } from '../../ui/Button';
import { fair } from '../../ui/DiceInput';
import { FieldError, NameField } from '../../ui/fields';
import { Row } from '../../ui/Row';
import { ALIGNMENTS } from './alignments';
import type { StepProps } from './Create';
import { keep, kept, NEW_NAME, originOf } from './draft';

type Alignment = NonNullable<NewCharacter['alignment']>;
type Written = { name: string; alignment: Alignment | '' };

/** The last step: who the hero is. A name is there already, from the names of the ancestry when it has some. */
export function Name({ hero: { id, character: c }, busy, only, act, frame }: StepProps) {
  const { entries, lookup } = useLibrary();
  const slot = `name:${id}`;
  const suggest = () => {
    // An ancestry without names of its own takes one from all the others.
    const own = originOf(c, 'ancestry', lookup)?.names;
    const lists = own ? [own] : entries.flatMap((e) => (!e.archived && e.content.names) || []);
    const rows = lists.flatMap((list) => lookup.get(list)?.table?.rows ?? []);
    return rows[fair(rows.length || 1) - 1]?.text ?? '';
  };
  const [written, setWritten] = useState<Written>(() =>
    kept<Written>(slot) ?? { name: c.name === NEW_NAME ? suggest() : c.name, alignment: c.alignment as Alignment | '' });
  const [tried, setTried] = useState(false);
  const write = (next: Written) => { keep(slot, next); setWritten(next); };
  const { name, alignment } = written;
  const [suggested, setSuggested] = useState(c.name === NEW_NAME ? name : undefined);

  const finish = () => {
    setTried(true);
    if (!name.trim() || !alignment) return;
    keep(slot, null);
    act((now) => api.characters.update(now.id, { name: name.trim(), alignment }));
  };

  return frame(
    <div className="actions">
      <Button icon={<WandSparkles size={20} aria-hidden />} disabled={busy}
        onClick={() => {
          const next = suggest() || name;
          setSuggested(next);
          write({ name: next, alignment: ALIGNMENTS[fair(ALIGNMENTS.length) - 1]!.value });
        }}>Surprise me</Button>
      <Button look="main" grow busy={busy} onClick={finish}>{only ? 'Done' : 'Finish'}</Button>
    </div>,
    <>
      <NameField value={name} suggested={suggested} maxLength={60} onChange={(v) => write({ ...written, name: v })}
        error={tried && !name.trim() ? 'Give your hero a name' : undefined} />
      <section className="stack" aria-label="Alignment">
        <h2>Alignment: pick one</h2>
        {tried && !alignment && <FieldError>Pick an alignment</FieldError>}
        <ul className="rows">
          {ALIGNMENTS.map((a) => (
            <li key={a.value}><Row title={a.label} note={a.note} picture={a.picture} pressed={alignment === a.value} end={alignment === a.value ? <Check size={20} aria-hidden /> : null} onClick={() => write({ ...written, alignment: a.value })} /></li>
          ))}
        </ul>
      </section>
    </>,
    name.trim(),
  );
}
