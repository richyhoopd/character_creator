import { CirclePlus, Copy, Plus, X } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { tidy, USUAL } from '../../editor/draft';
import { WordsField } from '../../editor/parts';
import { inside, type FieldProblem } from '../../editor/problems';
import { answer, BLOCKS, type Block, type Draft, type Question } from '../../library/merge';
import { inUse, useLibrary } from '../../library/store';
import { BLOCK, describeBlock, KINDS, kindName, languageFrom, plain, TAG_MEANING, type NameOf } from '../../library/words';
import { Button, IconButton } from '../../ui/Button';
import { Notice } from '../../ui/feedback';
import { Choice, FieldError, Select } from '../../ui/fields';
import { Row } from '../../ui/Row';
import { Sheet } from '../../ui/Sheet';
import { BlockForm, onLine, type ChangeBlock } from './PartEditor';

export function BlockPicker({ draft, onPick, onClose }: { draft: Draft; onPick: (block: Block) => void; onClose: () => void }) {
  const free = BLOCKS.filter((b) => draft[b] === undefined);
  const usual = (USUAL[draft.kind] ?? []).filter((b) => free.includes(b));
  const rest = free.filter((b) => !usual.includes(b));
  const list = (blocks: Block[]) => (
    <ul className="rows">{blocks.map((b) => <li key={b}><Row title={BLOCK[b].title} note={BLOCK[b].about} end={<Plus size={20} aria-hidden />} onClick={() => onPick(b)} /></li>)}</ul>
  );
  return (
    <Sheet title="Add a block" onClose={onClose}>
      {usual.length > 0 && <section className="group"><h3>Usual for this type</h3>{list(usual)}</section>}
      {rest.length > 0 && <section className="group">{usual.length > 0 && <h3>Anything goes</h3>}{list(rest)}</section>}
    </Sheet>
  );
}

export function Questions({ draft, questions, name, onDone, onClose }: { draft: Draft; questions: Question[]; name: NameOf; onDone: (d: Draft) => void; onClose: () => void }) {
  const [picked, setPicked] = useState<Partial<Record<Block, number>>>({});
  const left = questions.filter((q) => picked[q.block] === undefined).length;
  return (
    <Sheet title="Keep only one" onClose={onClose}
      foot={<div className="actions"><Button look="main" grow disabled={left > 0} onClick={() => onDone(answer(draft, questions, picked))}>{left ? `${questions.length - left} of ${questions.length} answered` : 'Combine'}</Button></div>}>
      <p>Everything else is joined.</p>
      {questions.map(({ block, options }) => (
        <Choice key={block} label={BLOCK[block].question} list value={picked[block] === undefined ? undefined : String(picked[block])} onChange={(v) => setPicked({ ...picked, [block]: Number(v) })}
          options={options.map(({ from, value }, i) => ({
            value: String(i), note: from,
            label: block === 'hitDie' ? String(value) || 'No die yet' : describeBlock(block, value as never, name).map((l) => (l.note ? `${l.note}: ${l.text}` : l.text)).join('. ') || 'Nothing',
          }))} />
      ))}
    </Sheet>
  );
}

/** Every part an entry can have, with its keys and formulas. The card shows the usual ones. */
export function AdvancedForm({ draft, gone, problems, name, noteOf, update, changeBlock, removeBlock, onAdd, onCombine }: {
  draft: Draft; gone?: Block; problems: FieldProblem[]; name: NameOf; noteOf: (block: Block) => ReactNode;
  update: (next: Partial<Draft>, touched?: string) => void; changeBlock: (block: Block) => ChangeBlock; removeBlock: (block: Block) => void;
  onAdd: () => void; onCombine: () => void;
}) {
  const library = useLibrary();
  const contents = useMemo(() => library.entries.map((e) => e.content), [library]);
  const tags = useMemo(() => inUse(contents, (c) => c.tags), [contents]);
  const kinds = useMemo(() => [...new Set([...KINDS, ...contents.map((c) => c.kind), draft.kind])], [contents, draft.kind]);
  const language = languageFrom(tidy(draft));
  const shown = BLOCKS.filter((b) => draft[b] !== undefined || gone === b);
  return (
    <>
      <Select label="Type" value={draft.kind} onChange={(v) => update({ kind: v }, 'kind')} options={kinds.map((k) => ({ value: k, label: kindName(k) }))}
        hint={draft.kind !== 'class' && (draft.hitDie !== undefined || draft.titles !== undefined) ? 'Only the type Class can be picked as a class at level 1' : undefined} />
      {shown.map((block) => {
        const mine = inside(problems, block);
        if (draft[block] === undefined) return <div key={block}>{noteOf(block)}</div>;
        return (
          <section key={block} id={`block-${block}`} className={`block${mine.length ? ' block-bad' : ''}`} aria-labelledby={`title-${block}`}>
            <header className="block-head">
              <h2 id={`title-${block}`} tabIndex={-1}>{BLOCK[block].title}</h2>
              <IconButton label={`Remove the block ${BLOCK[block].title}`} icon={<X size={20} aria-hidden />} onClick={() => removeBlock(block)} />
            </header>
            <BlockForm block={block} draft={draft} change={changeBlock(block)} name={name} problems={mine} />
            {mine.filter((p) => !onLine(p.path)).map((p) => <FieldError key={p.path + p.message}>{p.message}</FieldError>)}
            {noteOf(block)}
          </section>
        );
      })}
      <div className="actions actions-wrap">
        {shown.length < BLOCKS.length && <Button icon={<CirclePlus size={20} aria-hidden />} onClick={onAdd}>Add a block</Button>}
        <Button icon={<Copy size={20} aria-hidden />} onClick={onCombine}>Combine with something that exists</Button>
      </div>
      <div className="stack">
        <WordsField label="Tags" value={draft.tags} add="Add a tag" own="Find or name a tag" onChange={(t) => update({ tags: t }, 'tags')}
          words={[...new Set(['common', 'rare', ...tags])].map((t) => ({ value: t, label: plain(t).toLowerCase(), note: TAG_MEANING[t] }))} />
        {language && <Notice>With this tag and no blocks, it is offered as a {language} language.</Notice>}
      </div>
    </>
  );
}
