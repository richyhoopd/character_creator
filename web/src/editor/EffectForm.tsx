import { Plus } from 'lucide-react';
import { use, useMemo, useState } from 'react';
import { LIST_OR_SWITCH_KEYS, type Effect } from '../../../shared/content';
import { slug } from '../../../shared/engine/build';
import { checkFormula } from '../../../shared/engine/formula';
import { inUse, useLibrary } from '../library/store';
import { abilityOptions, describeEffect, EFFECTS, plain, readKey, writeKey, type EffectType, type NameOf, type Reading } from '../library/words';
import { Button } from '../ui/Button';
import { Notice } from '../ui/feedback';
import { Choice, SearchField, Select, Stepper, Switch, TextField, type Option } from '../ui/fields';
import { Row } from '../ui/Row';
import { Sheet } from '../ui/Sheet';
import { Advanced, DICE, EditList, EntryField, FORMULA_HINT, Plainly, type Change } from './parts';
import type { FieldProblem } from './problems';
import { withStored } from './values';

/** What the changes are on, when that is an item: a bonus can then count for that item alone. */
export type OnItem = 'weapon' | 'item';

const GROUPS = [...new Set(EFFECTS.map((t) => t.group))];
const START: Record<EffectType['value'], Pick<Effect, 'op' | 'value'>> = {
  amount: { op: 'add', value: 1 }, advantage: { op: 'add', value: 1 }, dice: { op: 'add', value: '1d6' }, steps: { op: 'add', value: 1 },
  roll: { op: 'override', value: 19 }, yes: { op: 'add', value: true }, language: { op: 'add', value: '' }, list: { op: 'add', value: '' }, ability: { op: 'add', value: 'int' },
};

function start(type: EffectType, onItem?: OnItem): Effect {
  const reach = type.alwaysPicked ? 'choice' : 'all';
  const first = type.base.endsWith('critical-failure') ? 2 : type.base.endsWith('critical-multiplier') ? 3 : START[type.value].value;
  return { ...START[type.value], value: first, key: writeKey({ type, reach }), ...(reach === 'choice' && { chooseFor: type.narrows }), ...(onItem === 'weapon' && type.narrows === 'weapon' && { scope: 'this' as const }) };
}

function TypeList({ onItem, onPick, onClose }: { onItem?: OnItem; onPick: (effect: Effect) => void; onClose: () => void }) {
  const plainly = use(Plainly);
  const [typed, setTyped] = useState('');
  const text = typed.trim().toLowerCase();
  const found = EFFECTS.filter((t) => `${t.label} ${t.note ?? ''}`.toLowerCase().includes(text));
  return (
    <Sheet title="What does it change?" onClose={onClose} tall fixed={<SearchField value={typed} onChange={setTyped} />}>
      {GROUPS.filter((g) => found.some((t) => t.group === g)).map((group) => (
        <section key={group} className="group">
          <h3>{group}</h3>
          <ul className="rows">
            {found.filter((t) => t.group === group).map((t) => <li key={t.base}><Row title={t.label} note={t.note} end={<Plus size={20} aria-hidden />} onClick={() => onPick(start(t, onItem))} /></li>)}
          </ul>
        </section>
      ))}
      {(!plainly || !found.length) && <section className="group">
        {!found.length && <p className="quiet">Nothing in the list is called “{typed}”.</p>}
        {!plainly && <ul className="rows"><li><Row title="Something else" note="For those who know the keys of the rules engine" end={<Plus size={20} aria-hidden />} onClick={() => onPick({ key: '', op: 'add', value: 1 })} /></li></ul>}
      </section>}
    </Sheet>
  );
}

const ALL = { weapon: 'Every weapon', spell: 'Every spell', ability: 'Every ability', armor: 'Every armor' };
const ASK = { weapon: 'Which weapons', spell: 'Which spells', ability: 'Which ability', armor: 'Which armor' };

function useTargets(narrows: EffectType['narrows']): Option[] {
  const library = useLibrary();
  return useMemo(() => {
    if (!narrows) return [];
    if (narrows === 'ability') return abilityOptions;
    const contents = library.entries.map((e) => e.content);
    const slugs = inUse(contents, (c) =>
      (narrows === 'spell' ? (c.spell ? [slug(c.name)] : [])
        : narrows === 'weapon' ? (c.item?.weapon ? [c.item.weapon.base ?? slug(c.name)] : c.kind === 'property' ? [slug(c.name)] : [])
          : c.item?.armor && !c.item.armor.shield ? [c.item.armor.baseArmor ?? slug(c.name)] : []));
    return slugs.sort().map((s) => ({ value: s, label: plain(s) }));
  }, [library, narrows]);
}

function Target({ reading, onChange }: { reading: Reading; onChange: (next: Reading) => void }) {
  const { type, reach, target } = reading;
  const narrows = type.narrows!;
  const one = useTargets(narrows);
  const value = reach === 'one' ? `one:${target}` : reach;
  const options: Option[] = [
    ...(type.alwaysPicked ? [] : [{ value: 'all', label: ALL[narrows] }]),
    ...(reach === 'this' ? [{ value: 'this', label: 'Only the item this is on' }] : []),
    { value: 'choice', label: 'One that the player picks' },
    ...one.map((o) => ({ value: `one:${o.value}`, label: o.label, group: narrows === 'weapon' ? 'One kind, or one property' : 'One in particular' })),
  ];
  if (!options.some((o) => o.value === value)) options.push({ value, label: plain(target ?? '') });
  return (
    <Select label={ASK[narrows]} value={value} options={options}
      onChange={(v) => onChange(v.startsWith('one:') ? { type, reach: 'one', target: v.slice(4) } : { type, reach: v as Reading['reach'] })} />
  );
}

const isFormula = (value: Effect['value']) => typeof value === 'string' && !/^-?\d+$/.test(value);

function Value({ type, effect, set, error }: { type: EffectType; effect: Effect; set: (change: Partial<Effect>) => void; error?: string }) {
  const library = useLibrary();
  const lists = useMemo(() => inUse(library.entries.map((e) => e.content), (c) => c.spell?.lists ?? []), [library]);
  const { value, op } = effect;
  const told = <Notice>The amount is worked out with a formula. Change it under Advanced.</Notice>;
  switch (type.value) {
    case 'yes': return null;
    case 'language': return <EntryField label="Language" kinds={['language']} value={String(value) || undefined} onChange={(id) => set({ value: id ?? '' })} error={error} />;
    case 'list': return <Select label="Spell list" value={String(value)} placeholder="Pick a list" onChange={(v) => set({ value: v })} error={error} options={withStored(lists, String(value) || undefined).map((l) => ({ value: l, label: plain(l) }))} />;
    case 'ability': return <Select label="Ability" value={String(value)} onChange={(v) => set({ value: v })} options={abilityOptions} />;
    case 'advantage': return isFormula(value) ? told : (
      <Choice label="What happens" value={Number(value) < 0 ? '-1' : '1'} onChange={(v) => set({ value: Number(v), op: 'add' })}
        options={[{ value: '1', label: 'Advantage' }, { value: '-1', label: 'Disadvantage' }]} />
    );
    case 'steps': return isFormula(value) ? told : <Stepper label="Steps" min={1} max={5} value={Number(value)} onChange={(n) => set({ value: n })} />;
    case 'roll': {
      if (isFormula(value)) return told;
      const label = type.base.endsWith('success') ? 'From this roll up' : type.base.endsWith('failure') ? 'From this roll down' : 'Times the dice';
      return <Stepper label={label} min={type.base.endsWith('multiplier') ? 2 : 1} max={20} value={Number(value)} onChange={(n) => set({ value: n, op: 'override' })} />;
    }
    case 'dice': {
      const [, count = '1', die] = /^(\d*)(d\d+)?$/.exec(String(value)) ?? [];
      if (isFormula(value) && !die) return told;
      const write = (n: number, d: string) => set({ value: d ? `${n}${d}` : n, op: 'add' });
      return (
        <>
          <Stepper label="How many dice" min={1} max={20} value={Number(count || 1)} onChange={(n) => write(n, die ?? '')} />
          <Select label="Die" value={die ?? ''} placeholder="The weapon’s own die" clearable options={withStored(DICE, die).map((d) => ({ value: d, label: d }))} onChange={(d) => write(Number(count || 1), d)} />
        </>
      );
    }
    case 'amount': return (
      <>
        <Select label="What happens" value={op} onChange={(v) => set({ op: v as Effect['op'] })} options={[
          { value: 'add', label: 'Add or take away' }, { value: 'override', label: 'Set to' },
          { value: 'multiply', label: 'Multiply by' }, { value: 'downgrade', label: 'No more than' },
        ]} />
        {isFormula(value) ? told : <Stepper label="Amount" min={-99} max={99} value={Number(value)} onChange={(n) => set({ value: n })} />}
      </>
    );
  }
}

function problemOf(e: Effect): { where: 'key' | 'value' | 'when'; message: string } | undefined {
  if (!e.key.trim() || e.key.endsWith('.')) return { where: 'key', message: 'Write a key' };
  if (e.value === '') return { where: 'value', message: 'Pick one' };
  if (e.when !== undefined && !e.when.trim()) return { where: 'when', message: 'Say when it counts, or switch this off' };
  if (typeof e.value === 'string' && !LIST_OR_SWITCH_KEYS.has(e.key)) {
    const bad = checkFormula(e.value, { dice: true });
    if (bad) return { where: 'value', message: bad };
  }
  return undefined;
}

export function EffectSheet({ value, name, onItem, onDone, onClose }: { value?: Effect; name: NameOf; onItem?: OnItem; onDone: (effect: Effect) => void; onClose: () => void }) {
  const [effect, setEffect] = useState<Effect | null>(value ?? null);
  const [tried, setTried] = useState(false);
  const [byHand] = useState(() => !!value && !readKey(value.key));
  if (!effect) return <TypeList onItem={onItem} onPick={setEffect} onClose={onClose} />;

  const set = (change: Partial<Effect>) => setEffect({ ...effect, ...change });
  const reading = readKey(effect.key);
  const problem = tried ? problemOf(effect) : undefined;
  // Only rolls made with the item can be told apart from the others.
  const canNarrow = effect.scope === 'this' || (!!onItem && /^roll\./.test(effect.key) && (reading?.type.narrows === 'weapon' || reading?.type.narrows === 'spell') && reading.reach !== 'this');
  const error = (where: string) => (problem?.where === where ? problem.message : undefined);
  const aim = (next: Reading) => {
    const { chooseFor: _, ...rest } = effect;
    setEffect({ ...rest, key: writeKey(next), ...(next.reach === 'choice' && { chooseFor: next.type.narrows }) });
  };
  const done = () => { if (problemOf(effect)) setTried(true); else onDone({ ...effect, key: effect.key.trim(), ...(effect.when && { when: effect.when.trim() }) }); };
  return (
    <Sheet title={reading?.type.label ?? 'A change by hand'} onClose={onClose}
      foot={(
        <div className="actions">
          {!value && <Button look="quiet" onClick={() => setEffect(null)}>Back</Button>}
          <Button look="main" grow onClick={done}>Done</Button>
        </div>
      )}>
      {reading && <p className="said" aria-live="polite">{describeEffect(effect, name)}</p>}
      {reading && <Value type={reading.type} effect={effect} set={set} error={error('value')} />}
      {reading?.type.narrows && <Target reading={reading} onChange={aim} />}
      {canNarrow && <Switch label="Only with this item" hint="Off, it also helps when they use something else" checked={effect.scope === 'this'}
        onChange={(on) => { const { scope: _, ...rest } = effect; setEffect(on ? { ...rest, scope: 'this' } : rest); }} />}
      <Switch label="Only sometimes" hint="The player turns it on when it applies" checked={effect.when !== undefined}
        onChange={(on) => { const { when: _, ...rest } = effect; setEffect(on ? { ...rest, when: '' } : rest); }} />
      {effect.when !== undefined && <TextField label="When" value={effect.when} maxLength={200} onChange={(when) => set({ when })} placeholder="against giants" error={error('when')} />}
      <Advanced start={byHand || !reading}>
        <TextField label="Key" value={effect.key} maxLength={200} autoCapitalize="none" spellCheck={false} error={error('key')}
          onChange={(key) => { const { chooseFor: _, ...rest } = effect; const r = readKey(key); setEffect({ ...rest, key, ...(key.includes('{choice}') && { chooseFor: r?.type.narrows ?? effect.chooseFor ?? 'weapon' }) }); }} />
        <TextField label="Value or formula" value={String(effect.value)} maxLength={500} autoCapitalize="none" spellCheck={false} hint={FORMULA_HINT} error={error('value')}
          onChange={(v) => set({ value: v === 'true' ? true : v === 'false' ? false : /^-?\d{1,6}$/.test(v) ? Number(v) : v })} />
        {(!reading || reading.type.value !== 'amount') && (
          <Select label="How it applies" value={effect.op} onChange={(v) => set({ op: v as Effect['op'] })} options={[
            { value: 'add', label: 'Adds' }, { value: 'multiply', label: 'Multiplies' }, { value: 'override', label: 'Replaces' }, { value: 'downgrade', label: 'Is the most it can be' },
          ]} />
        )}
      </Advanced>
    </Sheet>
  );
}

export function EffectList({ value, onChange, name, add, empty = 'Nothing yet. Add a bonus, an advantage or a penalty.', problems, path, onItem }: {
  value: Effect[]; onChange: Change<Effect[]>; name: NameOf; onItem?: OnItem; add?: string; empty?: string; problems?: FieldProblem[]; path: string;
}) {
  return (
    <EditList items={value} onChange={onChange} add={add} empty={empty} problems={problems} path={path}
      say={(e) => ({ text: describeEffect(e, name) })} sheet={(a) => <EffectSheet {...a} name={name} onItem={onItem} />} />
  );
}
