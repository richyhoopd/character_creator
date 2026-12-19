import { CirclePlus, Copy, Plus, Sparkles, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { validateContent, type Content } from '../../../shared/content';
import { slug } from '../../../shared/engine/build';
import { useAccount } from '../account';
import { api, ApiError, messageOf } from '../api';
import { ActionForm, HitDieForm, ItemForm, LanguagesForm, ProficiencyForm, SpellcastingForm, SpellForm, TableForm, TitlesForm } from '../editor/blocks';
import { draftOf, keepDraft, missing, movesChoices, readDraft, startBlock, startDraft, tidy, USUAL } from '../editor/draft';
import { EffectList } from '../editor/EffectForm';
import { GrantList } from '../editor/GrantForm';
import { WordsField, type Change } from '../editor/parts';
import { inside, inWords, type FieldProblem } from '../editor/problems';
import { answer, BLOCKS, merge, type Block, type Draft, type Question } from '../library/merge';
import { markSaved } from '../library/saved';
import { inUse, useLibrary } from '../library/store';
import { TryIt } from '../library/TryIt';
import { BLOCK, describeBlock, KINDS, kindName, languageFrom, plain, TAG_MEANING, type NameOf } from '../library/words';
import { ownPicture, pictureFor } from '../pictures/pictures';
import { go, to } from '../route';
import { Button, IconButton, LinkButton } from '../ui/Button';
import { ContentPicker } from '../ui/ContentPicker';
import { Empty, Notice } from '../ui/feedback';
import { Choice, FieldError, Select, TextArea, TextField } from '../ui/fields';
import { Picture } from '../ui/Picture';
import { PicturePicker } from '../ui/PicturePicker';
import { Row } from '../ui/Row';
import { Screen } from '../ui/Screen';
import { Sheet } from '../ui/Sheet';

/** The engine knows these properties by name. */
const RULES = ['finesse', 'thrown', 'two-handed'];
/** A copy has another id, so it carries the picture with it. */
const withPicture = (draft: Draft, picture: string | undefined): Draft => (picture ? { ...draft, picture } : draft);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function BlockPicker({ draft, onPick, onClose }: { draft: Draft; onPick: (block: Block) => void; onClose: () => void }) {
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

function Questions({ draft, questions, name, onDone, onClose }: { draft: Draft; questions: Question[]; name: NameOf; onDone: (d: Draft) => void; onClose: () => void }) {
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
            label: block === 'hitDie' ? String(value) : describeBlock(block, value as never, name).map((l) => (l.note ? `${l.note}: ${l.text}` : l.text)).slice(0, 4).join('. ') || 'Nothing',
          }))} />
      ))}
    </Sheet>
  );
}

function BlockForm({ block, draft, change, name, problems }: { block: Block; draft: Draft; change: (value: unknown, removed?: string) => void; name: NameOf; problems: FieldProblem[] }) {
  const props = <B extends Block>(b: B) => ({ value: draft[b] as NonNullable<Draft[B]>, onChange: change as Change<NonNullable<Draft[B]>>, name, problems });
  switch (block) {
    case 'grants': return <GrantList {...props('grants')} path="grants" />;
    case 'effects': return <EffectList {...props('effects')} path="effects" onItem={draft.item && (draft.item.weapon ? 'weapon' : 'item')} />;
    case 'hitDie': return <HitDieForm {...props('hitDie')} />;
    case 'proficiency': return <ProficiencyForm {...props('proficiency')} />;
    case 'languages': return <LanguagesForm {...props('languages')} />;
    case 'spellcasting': return <SpellcastingForm {...props('spellcasting')} />;
    case 'titles': return <TitlesForm {...props('titles')} />;
    case 'item': return <ItemForm {...props('item')} />;
    case 'spell': return <SpellForm {...props('spell')} />;
    case 'action': return <ActionForm {...props('action')} />;
    case 'table': return <TableForm {...props('table')} />;
  }
}
/** Lists that show a problem beside its own line. */
const onLine = (path: string) => /^(grants|effects|titles)\[|^table\.rows\[|^spell\.(applies|criticalApplies)\[/.test(path);

export function ContentEditor({ id, from, kind, onDone, onClose }: {
  id?: string; from?: string; kind?: string;
  /** Opened over a screen that waits for the new entry: told when it is saved, or given up. */
  onDone?: (content: Content) => void; onClose?: () => void;
}) {
  const library = useLibrary();
  const entry = id === undefined ? undefined : library.get(id);
  const origin = from === undefined ? undefined : library.get(from)?.content;
  if (id !== undefined && !entry) return <Screen title="Edit" back={to(['library'])}><Empty title="This entry no longer exists" action={<LinkButton href={to(['library'])}>Go to the library</LinkButton>} /></Screen>;
  if (entry && (!entry.mine || entry.archived)) {
    return (
      <Screen title={entry.content.name} back={to(['library', id!])}>
        <Empty title={entry.archived ? 'This is no longer in the library' : 'Only who made it can change it'} action={<LinkButton href={to(['new'], { from: id })} icon={<Copy size={20} aria-hidden />}>Make a copy</LinkButton>}>A copy is yours to change as you like.</Empty>
      </Screen>
    );
  }
  return <Form id={id} saved={entry?.content} origin={origin} kind={kind} slot={id ?? (from ? `copy:${from}` : onDone ? `new:${kind}` : 'new')} onDone={onDone} onClose={onClose} />;
}

function Form({ id, saved, origin, kind, slot, onDone, onClose }: {
  id?: string; saved?: Content; origin?: Content; kind?: string; slot: string; onDone?: (content: Content) => void; onClose?: () => void;
}) {
  const library = useLibrary();
  const { account } = useAccount();
  // What the form starts from. It stays while the screen is open, also if the library loads again behind it.
  const [base] = useState<Draft>(() => (saved ? draftOf(saved) : origin ? withPicture({ ...draftOf(origin), name: `${origin.name} copy` }, ownPicture(origin)) : startDraft(kind)));
  const [kept] = useState(() => readDraft(account.id, slot));
  const [draft, setDraft] = useState<Draft>(kept ?? base);
  const [restored, setRestored] = useState(kept !== null && !same(kept, base));
  const [gone, setGone] = useState<{ block: Block; before: Draft[Block]; text: string } | null>(null);
  const [problems, setProblems] = useState<FieldProblem[]>([]);
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [sheet, setSheet] = useState<'block' | 'start' | 'try' | 'picture' | null>(null);
  const [asking, setAsking] = useState<{ draft: Draft; questions: Question[] } | null>(null);
  const added = useRef<Block | null>(null);
  const finished = useRef(false);

  useEffect(() => { if (!finished.current) keepDraft(account.id, slot, same(draft, base) ? null : draft); }, [account.id, slot, draft, base]);
  useEffect(() => {
    if (!added.current) return;
    const section = document.getElementById(`block-${added.current}`);
    added.current = null;
    section?.scrollIntoView({ block: 'start' });
    section?.querySelector('h2')?.focus({ preventScroll: true });
  });
  useEffect(() => {
    const first = problems[0] && document.getElementById(`block-${problems[0].path.match(/^\w+/)?.[0]}`);
    if (!first) return;
    first.scrollIntoView({ block: 'start' });
    first.querySelector<HTMLElement>('h2, input')?.focus({ preventScroll: true });
  }, [problems.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const own = id ?? 'custom:draft';
  const name: NameOf = (ref) => (ref === own ? draft.name || 'This entry' : library.name(ref));
  const update = (next: Partial<Draft>, touched?: string) => {
    setDraft((old) => ({ ...old, ...next }));
    setFailure(null);
    if (touched) setProblems((old) => old.filter((p) => !inside([p], touched).length));
  };
  const changeBlock = (block: Block) => (value: unknown, removed?: string) => {
    setGone(removed ? { block, before: draft[block], text: removed } : null);
    update({ [block]: value }, block);
  };
  const removeBlock = (block: Block) => {
    setGone({ block, before: draft[block], text: BLOCK[block].title });
    setDraft(({ [block]: _, ...rest }) => rest as Draft);
    setProblems((old) => old.filter((p) => !inside([p], block).length));
  };
  const undo = () => { if (gone) { update({ [gone.block]: gone.before }, gone.block); setGone(null); } };
  const addBlock = (block: Block) => {
    const lists = inUse(library.entries.map((e) => e.content), (c) => c.spell?.lists ?? []);
    added.current = block;
    setGone(null);
    update({ [block]: startBlock(block, draft.kind, block === 'spellcasting' && lists.length === 1 ? lists[0] : '') });
    setSheet(null);
  };

  const startFrom = (ids: string[]) => {
    const picked = ids.map((x) => library.get(x)?.content).filter((c): c is Content => !!c).map((c) => withPicture(draftOf(c), ownPicture(c)));
    setSheet(null);
    if (!picked.length) return;
    const blank = !draft.text.trim() && !draft.tags.length && BLOCKS.every((b) => draft[b] === undefined || same(draft[b], base[b]));
    const merged = merge(blank ? picked : [{ ...draft, name: draft.name || 'What you have' }, ...picked]);
    const called = draft.name.trim() || (blank && picked.length === 1 ? `${picked[0]!.name} copy` : blank ? merged.draft.name : '');
    const next = { draft: withPicture({ ...merged.draft, name: called }, draft.picture ?? picked.find((c) => c.picture)?.picture), questions: merged.questions };
    if (next.questions.length) setAsking(next);
    else { setGone(null); setProblems([]); setDraft(next.draft); }
  };
  const startOver = () => { setDraft(base); setRestored(false); setGone(null); setProblems([]); setFailure(null); };

  const refuse = (errors: FieldProblem[]) => {
    const known = (x: string) => x === own || !!library.get(x);
    setProblems(errors.map((e) => ({ path: e.path, message: inWords(e.message, name, known) })).filter((e, i, all) => all.findIndex((x) => same(x, e)) === i));
  };
  const content = (): Content => ({ ...tidy(draft), id: own, source: 'custom' });
  const tryIt = () => {
    const lacking = missing(draft);
    const checked = lacking.length ? null : validateContent(content(), (x) => library.get(x)?.content);
    const errors = checked ? (checked.ok ? [] : checked.errors) : lacking;
    if (errors.length) refuse(errors);
    else { setProblems([]); setSheet('try'); }
  };
  const save = async () => {
    if (saving) return;
    const lacking = missing(draft);
    if (lacking.length) return refuse(lacking);
    setSaving(true);
    setFailure(null);
    setProblems([]);
    try {
      const done = id === undefined ? await api.content.create(content()) : await api.content.update(id, content());
      finished.current = true;
      keepDraft(account.id, slot, null);
      library.put(done);
      if (onDone) return onDone(done.content);
      markSaved(done.content.id);
      go(to(['library', done.content.id], { kind: done.content.kind }), { replace: true });
    } catch (e) {
      if (e instanceof ApiError && e.errors?.length) refuse(e.errors);
      else setFailure(messageOf(e));
      setSaving(false);
    }
  };

  const contents = useMemo(() => library.entries.map((e) => e.content), [library]);
  const tags = useMemo(() => inUse(contents, (c) => c.tags), [contents]);
  const kinds = useMemo(() => [...new Set([...KINDS, ...contents.map((c) => c.kind), draft.kind])], [contents, draft.kind]);
  const language = languageFrom(tidy(draft));
  const moved = !!saved && movesChoices(saved.grants, draft.grants);
  const rule = (saved ?? origin)?.kind === 'property' ? RULES.find((r) => r === slug((saved ?? origin)!.name)) : undefined;
  const shown = BLOCKS.filter((b) => draft[b] !== undefined || gone?.block === b);
  const general = problems.filter((p) => p.path !== 'name' && !BLOCKS.some((b) => inside([p], b).length));
  const dirty = !same(draft, base);

  return (
    <Screen title={saved ? 'Edit' : 'Create'} narrow onBack={onClose} back={onClose ? undefined : id === undefined ? (origin ? to(['library', origin.id]) : to(['library'], { kind })) : to(['library', id])}
      foot={<>
        {(failure || problems.length > 0) && <div className="foot-note">{failure
          ? <Notice kind="error">Not saved. {failure}. What you wrote stays on this device.</Notice>
          : <p role="status" className="foot-problem">Not saved yet: {problems.length === 1 ? 'one thing needs' : `${problems.length} things need`} another look.</p>}</div>}
        <div className="actions">
          <Button icon={<Sparkles size={20} aria-hidden />} onClick={tryIt}>Try it</Button>
          <Button look="main" grow busy={saving} onClick={() => void save()}>Save</Button>
        </div>
      </>}>
      {restored && dirty && <Notice actions={<Button onClick={startOver}>Start over</Button>}>This is what you had not saved yet.</Notice>}
      {!saved && !origin && <div><Button icon={<Copy size={20} aria-hidden />} onClick={() => setSheet('start')}>Start from something that exists</Button></div>}

      <div id="block-name"><TextField label="Name" value={draft.name} maxLength={200} onChange={(v) => update({ name: v }, 'name')} error={problems.find((p) => p.path === 'name')?.message} autoComplete="off" /></div>
      {rule && slug(draft.name) !== rule && <Notice>The {rule} rule only works on a property called exactly “{(saved ?? origin)!.name}”.</Notice>}
      <Select label="Type" value={draft.kind} onChange={(v) => update({ kind: v }, 'kind')} options={kinds.map((k) => ({ value: k, label: kindName(k) }))}
        hint={draft.kind !== 'class' && (draft.hitDie !== undefined || draft.titles !== undefined) ? 'Only the type Class can be picked as a class at level 1' : undefined} />
      <button type="button" className="row-link" onClick={() => setSheet('picture')}>
        <Picture of={{ ...draft, id: own }} size={64} /><span className="row-main"><span className="row-title">Choose a picture</span></span>
      </button>
      <TextArea label="What it says" value={draft.text} onChange={(v) => update({ text: v }, 'text')} />

      {shown.map((block) => {
        const mine = inside(problems, block);
        const back = gone?.block === block ? gone : null;
        const warn = block === 'grants' && moved;
        const here = draft[block] !== undefined;
        const note = (back || warn) && (
          <Notice actions={back && <Button onClick={undo}>Undo</Button>}>
            {back && `Removed: ${back.text}. `}{warn && 'Characters that already have this entry may have to choose again.'}
          </Notice>
        );
        if (!here) return <div key={block}>{note}</div>;
        return (
          <section key={block} id={`block-${block}`} className={`block${mine.length ? ' block-bad' : ''}`} aria-labelledby={`title-${block}`}>
            <header className="block-head">
              <h2 id={`title-${block}`} tabIndex={-1}>{BLOCK[block].title}</h2>
              <IconButton label={`Remove the block ${BLOCK[block].title}`} icon={<X size={20} aria-hidden />} onClick={() => removeBlock(block)} />
            </header>
            <BlockForm block={block} draft={draft} change={changeBlock(block)} name={name} problems={mine} />
            {mine.filter((p) => !onLine(p.path)).map((p) => <FieldError key={p.path + p.message}>{p.message}</FieldError>)}
            {note}
          </section>
        );
      })}
      {general.map((p) => <FieldError key={p.path + p.message}>{p.message}</FieldError>)}
      {shown.length < BLOCKS.length && <div><Button icon={<CirclePlus size={20} aria-hidden />} onClick={() => setSheet('block')}>Add a block</Button></div>}

      <div className="stack">
        <WordsField label="Tags" value={draft.tags} add="Add a tag" own="Find or name a tag" onChange={(t) => update({ tags: t }, 'tags')}
          words={[...new Set(['common', 'rare', ...tags])].map((t) => ({ value: t, label: plain(t).toLowerCase(), note: TAG_MEANING[t] }))} />
        {language && <Notice>With this tag and no blocks, it is offered as a {language} language.</Notice>}
      </div>

      {sheet === 'block' && <BlockPicker draft={draft} onPick={addBlock} onClose={() => setSheet(null)} />}
      {sheet === 'start' && <ContentPicker title="Start from" multiple onPick={startFrom} onClose={() => setSheet(null)} />}
      {sheet === 'picture' && (
        <Sheet title="Choose a picture" tall onClose={() => setSheet(null)}>
          <PicturePicker value={pictureFor({ ...draft, id: own })} onPick={(picture) => { update({ picture }, 'picture'); setSheet(null); }} />
        </Sheet>
      )}
      {sheet === 'try' && <TryIt content={content()} onClose={() => setSheet(null)} />}
      {asking && <Questions {...asking} name={name} onClose={() => setAsking(null)} onDone={(d) => { setAsking(null); setGone(null); setProblems([]); setDraft(d); }} />}
    </Screen>
  );
}
