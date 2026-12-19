import { ChevronDown, ImagePlus, Plus, Sparkles, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { SEE_BOOK, validateContent, type Content, type Effect, type Grant, type ItemBlock } from '../../../../shared/content';
import { slug } from '../../../../shared/engine/build';
import type { ContentEntry } from '../../../../shared/protocol';
import { useAccount } from '../../account';
import { api, ApiError, messageOf } from '../../api';
import { ALWAYS, draftOf, keepBasis, keepDraft, missing as unfinished, movesChoices, readBasis, readDraft, startBlock, startDraft, tidy, USUAL } from '../../editor/draft';
import { EffectSheet } from '../../editor/EffectForm';
import { GrantSheet } from '../../editor/GrantForm';
import { dieOptions, Plainly } from '../../editor/parts';
import { inside, inWords, type FieldProblem } from '../../editor/problems';
import { missing, type Missing } from '../../editor/ready';
import { gist } from '../../library/describe';
import { BLOCKS, merge, type Block, type Draft, type Question } from '../../library/merge';
import { markSaved } from '../../library/saved';
import { inUse, useLibrary } from '../../library/store';
import { BLOCK, describeBlock, describeEffect, describeGrant, kindName, type NameOf } from '../../library/words';
import { ownPicture, pictureFor } from '../../pictures/pictures';
import { go, to } from '../../route';
import { Button, IconButton } from '../../ui/Button';
import { ContentPicker } from '../../ui/ContentPicker';
import { Notice } from '../../ui/feedback';
import { Choice, FieldError, NameField, TextArea } from '../../ui/fields';
import { Picture } from '../../ui/Picture';
import { PicturePicker } from '../../ui/PicturePicker';
import { Row } from '../../ui/Row';
import { Screen } from '../../ui/Screen';
import { Sheet } from '../../ui/Sheet';
import { AdvancedForm, BlockPicker, Questions } from './Advanced';
import { PartEditor } from './PartEditor';
import { PowerSentence, sayOf } from './PowerSentence';
import { TryOnHero } from './TryOnHero';
import { followers, HANDS, handsOf, itemOf, REACH, reachOf, saidAlready, withHands, withReach, type Hands, type Reach } from './weapon';

/** The engine knows these properties by name. */
const RULES = ['finesse', 'thrown', 'two-handed'];
/** A copy has another id, so it carries the picture with it. */
const withPicture = (draft: Draft, picture: string | undefined): Draft => (picture ? { ...draft, picture } : draft);
/** An item that changes is no longer what the words of the old one say. What the app knows of it is always told. */
const copyOf = (origin: Content): Draft => withPicture({
  ...draftOf(origin), name: `${origin.name} copy`, copyOf: origin.id, ...(origin.item && !origin.text.includes(SEE_BOOK) && { text: '' }),
}, ownPicture(origin));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const dice = (own: string | undefined) => (own && !dieOptions.some((o) => o.value === own) ? [...dieOptions, { value: own, label: own }] : dieOptions);
const without = <T,>(list: T[], i: number) => list.filter((_, at) => at !== i);

type Open = 'block' | 'start' | 'try' | 'picture' | 'damage' | 'hands' | 'reach' | 'power' | 'sentence' | 'other'
  | { block: Block; fresh?: unknown } | { effect: number } | { grant: number };

function Part({ label, lines, problems, onOpen }: { label: string; lines: string[]; problems: FieldProblem[]; onOpen: () => void }) {
  return (
    <li>
      <button type="button" className="part" onClick={onOpen}>
        <span className="part-label">{label}</span>
        {lines.length ? lines.map((l, i) => <span key={i} className="part-value">{l}</span>) : <span className="part-empty">Tap to choose</span>}
      </button>
      {problems.map((p) => <FieldError key={p.path + p.message}>{p.message}</FieldError>)}
    </li>
  );
}

export function Card({ id, entry, origin, kind, slot, onDone, back, onBack }: {
  id?: string; entry?: ContentEntry; origin?: Content; kind?: string; slot: string; onDone?: (content: Content) => void; back?: string; onBack?: () => void;
}) {
  const library = useLibrary();
  const { account } = useAccount();
  const saved = entry?.content;
  const published = saved && !entry?.draft ? saved : undefined;
  // What the card starts from. It stays while the screen is open, also if the library loads again behind it.
  const [base] = useState<Draft>(() => (saved ? draftOf(saved) : origin ? copyOf(origin) : startDraft(kind)));
  const [kept] = useState(() => readDraft(account.id, slot));
  const [basis] = useState(() => (kept && readBasis(account.id, slot)) || JSON.stringify(base));
  const [draft, setDraft] = useState<Draft>(kept ?? base);
  const [restored, setRestored] = useState(kept !== null && !same(kept, base));
  const [gone, setGone] = useState<{ block: Block; before: Draft[Block]; text: string } | null>(null);
  const [problems, setProblems] = useState<Missing[]>([]);
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState<'save' | 'keep' | null>(null);
  const [sheet, setSheet] = useState<Open | null>(null);
  const [advanced, setAdvanced] = useState(false);
  const [asking, setAsking] = useState<{ draft: Draft; questions: Question[] } | null>(null);
  const added = useRef<Block | null>(null);
  const finished = useRef(false);
  const close = () => setSheet(null);

  /** Saved again elsewhere, since what is on this device was written. */
  const overtaken = restored && !!saved && basis !== JSON.stringify(base);
  useEffect(() => {
    if (finished.current) return;
    const changed = !same(draft, base);
    keepDraft(account.id, slot, changed ? draft : null);
    keepBasis(account.id, slot, changed ? (restored ? basis : JSON.stringify(base)) : null);
  }, [account.id, slot, draft, base, basis, restored]);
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
    first.querySelector<HTMLElement>('h2, input, textarea')?.focus({ preventScroll: true });
  }, [problems.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const own = id ?? 'custom:draft';
  /** Where the words come from that a copy can take over. */
  const words = origin ?? (saved?.copyOf ? library.get(saved.copyOf)?.content : undefined);
  const name: NameOf = (ref) => (ref === own ? draft.name || 'This entry' : library.name(ref));
  const touch = (path: string) => setProblems((old) => old.filter((p) => !inside([p], path).length));
  const update = (next: Partial<Draft>, touched?: string) => {
    setDraft((old) => ({ ...old, ...next }));
    setFailure(null);
    if (touched) touch(touched);
  };
  const changeBlock = (block: Block) => (value: unknown, removed?: string) => {
    setGone(removed ? { block, before: draft[block], text: removed } : null);
    update({ [block]: value }, block);
  };
  const drop = (block: Block) => { setDraft(({ [block]: _, ...rest }) => rest as Draft); touch(block); };
  const removeBlock = (block: Block) => { setGone({ block, before: draft[block], text: BLOCK[block].title }); drop(block); };
  const undo = () => { if (gone) { update({ [gone.block]: gone.before }, gone.block); setGone(null); } };
  const fresh = (block: Block) => {
    const lists = inUse(library.entries.map((e) => e.content), (c) => c.spell?.lists ?? []);
    return startBlock(block, draft.kind, block === 'spellcasting' && lists.length === 1 ? lists[0] : '');
  };
  const addBlock = (block: Block) => {
    added.current = block;
    setGone(null);
    update({ [block]: fresh(block) });
    close();
  };
  const openPart = (block: Block) => {
    if (draft[block] !== undefined) return setSheet({ block });
    const start = fresh(block);
    update({ [block]: start });
    setSheet({ block, fresh: start });
  };

  const startFrom = (ids: string[]) => {
    const picked = ids.map((x) => library.get(x)?.content).filter((c): c is Content => !!c).map((c) => withPicture(draftOf(c), ownPicture(c)));
    close();
    if (!picked.length) return;
    const blank = !draft.text.trim() && !draft.tags.length && BLOCKS.every((b) => draft[b] === undefined || same(draft[b], startDraft(draft.kind)[b]));
    const merged = merge(blank ? picked : [{ ...draft, name: draft.name || 'What you have' }, ...picked]);
    const called = draft.name.trim() || (blank && picked.length === 1 ? `${picked[0]!.name} copy` : blank ? merged.draft.name : '');
    const next = { draft: withPicture({ ...merged.draft, name: called }, draft.picture ?? picked.find((c) => c.picture)?.picture), questions: merged.questions };
    if (next.questions.length) setAsking(next);
    else { setGone(null); setProblems([]); setDraft(next.draft); }
  };
  const startOver = () => { setDraft(base); setRestored(false); setGone(null); setProblems([]); setFailure(null); };

  const weaponly = draft.kind === 'weapon' || !!draft.item?.weapon;
  const parts = BLOCKS.filter((b) => b !== 'grants' && b !== 'effects' && (draft[b] !== undefined || USUAL[draft.kind]?.includes(b)) && !(b === 'item' && weaponly));
  const onCard = (path: string) => ['name', 'text', 'grants', 'effects', ...parts, ...(weaponly ? ['item.weapon', 'item.properties'] : [])].some((b) => inside([{ path, message: '' }], b).length);
  const refuse = (errors: Missing[]) => {
    const known = (x: string) => x === own || !!library.get(x);
    const said = errors.map((e) => ({ ...e, message: inWords(e.message, name, known) })).filter((e, i, all) => all.findIndex((x) => x.path === e.path && x.message === e.message) === i);
    setProblems(said);
    if (said.some((p) => !p.fix && !onCard(p.path))) setAdvanced(true);
  };
  const content = (): Content => ({ ...tidy(draft), id: own, source: 'custom' });
  const fix = (p: Missing) => {
    const { id: _, source: __, ...next } = p.fix!.apply({ ...draft, id: own, source: 'custom' });
    setDraft(next);
    setProblems((old) => old.filter((x) => x !== p));
    setGone(null);
  };
  const tryIt = () => {
    const lacking = unfinished(draft);
    const checked = lacking.length ? null : validateContent(content(), (x) => library.get(x)?.content);
    const errors = checked ? (checked.ok ? [] : checked.errors) : lacking;
    if (errors.length) refuse(errors);
    else { setProblems([]); setSheet('try'); }
  };
  const send = async (how: 'save' | 'keep') => {
    if (saving) return;
    let sent = content();
    if (how === 'save') {
      // What was already like this when it was saved before does not stop a small change now.
      const before = published ? missing(published, library.lookup) : [];
      const lacking = missing({ ...sent, ...(draft.hitDie !== undefined && { hitDie: draft.hitDie }) }, library.lookup).filter((p) => !before.some((b) => b.path === p.path && b.message === p.message));
      if (lacking.length) return refuse(lacking);
    } else {
      if (!sent.hitDie) { const { hitDie: _, ...rest } = sent; sent = rest; }
      if (!sent.name) sent = { ...sent, name: `Unnamed ${kindName(sent.kind).toLowerCase()}` };
    }
    setSaving(how);
    setFailure(null);
    setProblems([]);
    try {
      const done = id === undefined ? await api.content.create(sent, how === 'keep') : await api.content.update(id, sent, how === 'keep');
      finished.current = true;
      keepDraft(account.id, slot, null);
      keepBasis(account.id, slot, null);
      library.put(done);
      if (how === 'keep') return onBack && onDone ? onBack() : go(to(['library']), { replace: true });
      if (onDone) return onDone(done.content);
      markSaved(done.content.id);
      go(to(['library', done.content.id], { kind: done.content.kind }), { replace: true });
    } catch (e) {
      if (e instanceof ApiError && e.errors?.length) refuse(e.errors);
      else setFailure(messageOf(e));
      setSaving(null);
    }
  };

  const follow = useMemo(() => followers(library.entries.map((e) => e.content)), [library]);
  const moved = !!saved && movesChoices(saved.grants, draft.grants);
  const rule = (saved ?? origin)?.kind === 'property' ? RULES.find((r) => r === slug((saved ?? origin)!.name)) : undefined;
  const general = problems.filter((p) => p.path !== 'name' && !p.fix && !BLOCKS.some((b) => inside([p], b).length));
  const dirty = !same(draft, base);
  const fixable = problems.find((p) => p.fix);

  const noteOf = (block: Block): ReactNode => {
    const gave = gone?.block === block ? gone : null;
    const warn = block === 'grants' && moved;
    return (gave || warn) && (
      <Notice actions={gave && <Button onClick={undo}>Undo</Button>}>
        {gave && `Removed: ${gave.text}. `}{warn && 'Characters that already have this entry may have to choose again.'}
      </Notice>
    );
  };

  // ---- The weapon's own lines ----
  const weapon = draft.item?.weapon;
  const setItem = (item: ItemBlock) => { setGone(null); update({ item }, 'item'); };
  const setDie = (part: { oneHanded?: string; twoHanded?: string }) => { const item = itemOf(draft.item); setItem({ ...item, weapon: { ...item.weapon, ...part } }); };
  const hands = weapon && handsOf(weapon);
  const reach = weapon && reachOf(weapon);
  const weaponProblems = inside(problems, 'item.weapon').filter((p) => !(p as Missing).fix);

  // ---- Powers ----
  const properties = (draft.item?.properties ?? []).map((ref, i) => ({ ref, i })).filter(({ ref }) => !weapon || !saidAlready(ref, weapon, follow));
  const addPower = ([ref]: string[]) => {
    close();
    const c = ref && library.get(ref)?.content;
    if (!c) return;
    if (c.kind === 'property' && (draft.item || weaponly)) { const item = weaponly ? itemOf(draft.item) : draft.item!; setItem({ ...item, properties: [...new Set([...item.properties, c.id])] }); }
    else if (!draft.grants?.some((g) => same(g, { ref: c.id }))) changeBlock('grants')([...(draft.grants ?? []), { ref: c.id }]);
  };
  const setEffect = (at: number | undefined) => (e: Effect) => {
    const list = draft.effects ?? [];
    changeBlock('effects')(at === undefined ? [...list, e] : list.map((x, i) => (i === at ? e : x)));
    close();
  };
  const onItem = weaponly ? 'weapon' as const : draft.item && ('item' as const);
  const power = (key: string, title: string, of: Content | undefined, open: (() => void) | undefined, remove: () => void, errors: FieldProblem[]) => (
    <li key={key}>
      <div className="edit-row"><Row title={title} note={of && gist(of, library.lookup)} picture={of ?? { id: '', kind: 'talent' }} onClick={open} /><IconButton label={`Remove ${title}`} icon={<X size={20} aria-hidden />} onClick={remove} /></div>
      {errors.map((p) => <FieldError key={p.message}>{p.message}</FieldError>)}
    </li>
  );
  /** Some powers come twice under one name: on the thing itself, and for whoever uses it. */
  const powerNote = (c: Content) => [
    c.spell ? `Tier ${c.spell.tier} spell` : c.kind === 'property' ? 'On the item' : draft.item || weaponly ? 'For who uses it' : kindName(c.kind),
    gist(c, library.lookup),
  ].join(': ');
  const anyPower = properties.length + (draft.effects?.length ?? 0) + (draft.grants?.length ?? 0) > 0;

  const plainCard = (
    <>
      {(weaponly || parts.length > 0) && (
        <ul className="card-parts" aria-label="What it is">
          {weaponly && <>
            <Part label="Damage" lines={weapon ? [[weapon.oneHanded, weapon.twoHanded && (weapon.oneHanded ? `${weapon.twoHanded} in two hands` : weapon.twoHanded)].filter(Boolean).join(', ')].filter(Boolean) : []} problems={weaponProblems} onOpen={() => setSheet('damage')} />
            <Part label="Hands" lines={hands ? [HANDS[hands]] : []} problems={[]} onOpen={() => setSheet('hands')} />
            <Part label="Reach" lines={weapon ? [reach ? REACH[reach] : describeBlock('item', { ...draft.item!, properties: [] }, name).map((l) => l.text).find((t) => /range/.test(t)) ?? ''] : []} problems={[]} onOpen={() => setSheet('reach')} />
          </>}
          {parts.map((b) => (
            <Part key={b} label={BLOCK[b].title} problems={inside(problems, b).filter((p) => p !== fixable)} onOpen={() => openPart(b)}
              lines={draft[b] === undefined || draft[b] === '' ? [] : describeBlock(b, draft[b] as never, name).slice(0, 6).map((l) => (l.note ? `${l.note}: ${l.text}` : l.text))} />
          ))}
        </ul>
      )}
      {BLOCKS.filter((b) => parts.includes(b) || (gone?.block === b && !['item', 'grants', 'effects'].includes(b))).map((b) => <div key={b} className="slim">{noteOf(b)}</div>)}
      {draft.kind !== 'table' && draft.kind !== 'language' && (
        <section className="group" aria-labelledby="special">
          <h2 id="special">Anything special?</h2>
          {anyPower && (
            <ul className="rows">
              {properties.map(({ ref, i }) => power(`p${i}`, name(ref), library.get(ref)?.content, undefined,
                () => { setGone({ block: 'item', before: draft.item, text: name(ref) }); update({ item: { ...draft.item!, properties: without(draft.item!.properties, i) } }, 'item'); }, []))}
              {(draft.effects ?? []).map((e, i) => power(`e${i}`, describeEffect(e, name), undefined, () => setSheet({ effect: i }), () => changeBlock('effects')(without(draft.effects!, i), describeEffect(e, name)), inside(problems, `effects[${i}]`)))}
              {(draft.grants ?? []).map((g, i) => power(`g${i}`, describeGrant(g, name), 'ref' in g ? library.get(g.ref)?.content : undefined, () => setSheet({ grant: i }), () => changeBlock('grants')(without(draft.grants!, i), describeGrant(g, name)), inside(problems, `grants[${i}]`)))}
            </ul>
          )}
          {weaponly && noteOf('item')}{noteOf('effects')}{noteOf('grants')}
          <div className="actions actions-wrap">
            <Button icon={<Plus size={20} aria-hidden />} onClick={() => setSheet('power')}>Pick a power</Button>
            <Button icon={<Sparkles size={20} aria-hidden />} onClick={() => setSheet('sentence')}>Make a new power</Button>
          </div>
        </section>
      )}
    </>
  );

  const kindTitle = kindName(draft.kind).toLowerCase();
  const block = sheet && typeof sheet === 'object' && 'block' in sheet ? sheet : null;
  /** Opened to look and left as it was: it was never added. */
  const untouched = block && 'fresh' in block && same(draft[block.block], block.fresh);
  const closePart = () => { if (untouched) drop(block.block); close(); };
  const takePart = () => { if (untouched) drop(block.block); else if (block) removeBlock(block.block); close(); };
  const effectAt = sheet && typeof sheet === 'object' && 'effect' in sheet ? sheet.effect : undefined;
  const grantAt = sheet && typeof sheet === 'object' && 'grant' in sheet ? sheet.grant : undefined;
  const stored = effectAt === undefined ? undefined : draft.effects?.[effectAt];
  const inSentence = sheet === 'sentence' || (stored && sayOf(stored));

  return (
    <Screen title={saved ? `Change the ${kindTitle}` : `New ${kindTitle}`} onBack={onBack} top={!!onBack} back={back}
      foot={<>
        {(failure || problems.length > 0) && <div className="foot-note">{failure
          ? <Notice kind="error">Not saved. {failure}. What you wrote stays on this device.</Notice>
          : fixable ? <Notice kind="error" actions={<Button onClick={() => fix(fixable)}>{fixable.fix!.label}</Button>}>{fixable.message}</Notice>
            : <p role="status" className="foot-problem">Not saved yet: {problems.length === 1 ? 'one thing needs' : `${problems.length} things need`} another look.</p>}</div>}
        <div className="actions">
          {!published && <Button busy={saving === 'keep'} onClick={() => void send('keep')}>Finish later</Button>}
          <Button look="main" grow busy={saving === 'save'} onClick={() => void send('save')}>Save</Button>
        </div>
      </>}>
      {restored && dirty && (overtaken
        ? <Notice kind="error" actions={<Button onClick={startOver}>Use the newer one</Button>}>This is what you had not saved yet, but it was saved again somewhere else since. Saving now replaces that.</Notice>
        : <Notice actions={<Button onClick={startOver}>Start over</Button>}>This is what you had not saved yet.</Notice>)}
      <div className="invent">
        <div className="stack">
          <div className="invent-head">
            <button type="button" className="invent-picture" aria-label="Choose a picture" onClick={() => setSheet('picture')}>
              <Picture of={{ ...draft, id: own }} size="card" /><span className="invent-change"><ImagePlus size={20} aria-hidden /></span>
            </button>
            <div id="block-name"><NameField value={draft.name} suggested={origin && !saved ? base.name : undefined} maxLength={200} onChange={(v) => update({ name: v }, 'name')} error={problems.find((p) => p.path === 'name')?.message} /></div>
          </div>
          {rule && slug(draft.name) !== rule && <Notice>The {rule} rule only works on a property called exactly “{(saved ?? origin)!.name}”.</Notice>}
          <TextArea label="What it says" placeholder={origin?.text === SEE_BOOK ? 'Your book has the rest of the rule.' : undefined} value={draft.text} onChange={(v) => update({ text: v }, 'text')} />
          {words?.item && words.text && !base.text && !draft.text && <div><Button look="quiet" onClick={() => update({ text: words.text }, 'text')}>{`Use the words of ${words.name}`}</Button></div>}
        </div>
        <div className="stack">
          {!advanced && plainCard}
          {general.map((p) => <FieldError key={p.path + p.message}>{p.message}</FieldError>)}
          <div><Button icon={<Sparkles size={20} aria-hidden />} onClick={tryIt}>Try it on a hero</Button></div>
          <section className="stack advanced" data-open={advanced || undefined}>
            <button type="button" className="advanced-toggle" aria-expanded={advanced} onClick={() => setAdvanced(!advanced)}>Advanced<ChevronDown size={20} aria-hidden /></button>
            {advanced && <AdvancedForm draft={draft} gone={gone?.block} problems={problems} name={name} noteOf={noteOf} update={update} changeBlock={changeBlock} removeBlock={removeBlock} onAdd={() => setSheet('block')} onCombine={() => setSheet('start')} />}
          </section>
        </div>
      </div>

      {sheet === 'damage' && (
        <Sheet title="Damage" onClose={close} foot={hands === 'both' && <div className="actions"><Button look="main" grow onClick={close}>Done</Button></div>}>
          {hands !== 'two' && <Choice label={hands === 'both' ? 'In one hand' : 'Damage die'} value={weapon?.oneHanded ?? ''} options={dice(weapon?.oneHanded)} onChange={(d) => { setDie({ oneHanded: d }); if (hands !== 'both') close(); }} />}
          {(hands === 'two' || hands === 'both') && <Choice label={hands === 'both' ? 'In two hands' : 'Damage die'} value={weapon?.twoHanded ?? ''} options={dice(weapon?.twoHanded)} onChange={(d) => { setDie({ twoHanded: d }); if (hands !== 'both') close(); }} />}
        </Sheet>
      )}
      {sheet === 'hands' && (
        <Sheet title="Hands" onClose={close}>
          <Choice label="How is it held?" list value={hands} options={(Object.keys(HANDS) as Hands[]).map((h) => ({ value: h, label: HANDS[h] }))} onChange={(h) => { if (h !== hands) setItem(withHands(itemOf(draft.item), h, follow)); close(); }} />
        </Sheet>
      )}
      {sheet === 'reach' && (
        <Sheet title="Reach" onClose={close}>
          <Choice label="How far does it hit?" list value={reach} options={(Object.keys(REACH) as Reach[]).map((r) => ({ value: r, label: REACH[r] }))} onChange={(r) => { if (r !== reach) setItem(withReach(itemOf(draft.item), r, follow)); close(); }} />
        </Sheet>
      )}
      {block && draft[block.block] !== undefined && <PartEditor block={block.block} draft={draft} change={changeBlock(block.block)} name={name} problems={inside(problems, block.block)} note={noteOf(block.block)} onDone={closePart} onRemove={ALWAYS[draft.kind] === block.block ? undefined : takePart} onClose={closePart} />}
      {sheet === 'power' && <ContentPicker title="Pick a power" note={powerNote} kinds={draft.item || weaponly ? ['property', 'talent', 'class-ability', 'spell'] : ['talent', 'class-ability', 'spell']} filter={(e) => e.content.id !== own} onPick={addPower} onClose={close} />}
      <Plainly value={true}>
        {inSentence && <PowerSentence key={effectAt ?? 'new'} value={stored} onWeapon={weaponly} onDone={setEffect(effectAt)} onMore={() => setSheet('other')} onClose={close} />}
        {((stored && !inSentence) || sheet === 'other') && <EffectSheet value={stored} name={name} onItem={onItem} onDone={setEffect(effectAt)} onClose={close} />}
        {grantAt !== undefined && <GrantSheet value={draft.grants?.[grantAt]} name={name} onDone={(g: Grant) => { changeBlock('grants')(draft.grants!.map((x, i) => (i === grantAt ? g : x))); close(); }} onClose={close} />}
      </Plainly>

      {sheet === 'block' && <BlockPicker draft={draft} onPick={addBlock} onClose={close} />}
      {sheet === 'start' && <ContentPicker title="Combine with" multiple onPick={startFrom} onClose={close} />}
      {sheet === 'picture' && (
        <Sheet title="Choose a picture" tall onClose={close}>
          <PicturePicker value={pictureFor({ ...draft, id: own })} onPick={(picture) => { update({ picture }, 'picture'); close(); }} />
        </Sheet>
      )}
      {sheet === 'try' && <TryOnHero content={content()} onClose={close} />}
      {asking && <Questions {...asking} name={name} onClose={() => setAsking(null)} onDone={(d) => { setAsking(null); setGone(null); setProblems([]); setDraft(d); }} />}
    </Screen>
  );
}
