// One small form for each block that holds a single value.
import { useMemo, useState } from 'react';
import type {
  Ability, ActionBlock, ArmorBlock, Duration, ItemBlock, Languages, Proficiency, SpellBlock, Spellcasting, TableBlock, Title, WeaponBlock,
} from '../../../shared/content';
import { slug } from '../../../shared/engine/build';
import { inUse, useLibrary } from '../library/store';
import { abilityOptions, describeGrant, many, plain, RANGES, type NameOf } from '../library/words';
import { Button } from '../ui/Button';
import { Choice, FieldError, Select, Stepper, Switch, TextArea, TextField } from '../ui/fields';
import { Sheet } from '../ui/Sheet';
import { startArmor, startWeapon } from './draft';
import { EffectList } from './EffectForm';
import { GrantList } from './GrantForm';
import { Advanced, DICE, dieOptions, EditList, EntriesField, EntryField, FORMULA_HINT, SelectOrWrite, WordsField, type Change } from './parts';
import type { FieldProblem } from './problems';
import {
  ALL_TIERS, armorAs, armorKind, diceProblem, freeLevels, isCounted, kindOf, levelsOf, removeLevel, setLevel, tiersOf, withCount, withKind, withStored, withType, type Level,
} from './values';

export type BlockProps<T> = { value: T; onChange: Change<T>; name: NameOf; problems: FieldProblem[] };

const useContents = () => { const { entries } = useLibrary(); return useMemo(() => entries.map((e) => e.content), [entries]); };
const named = (slugs: string[]) => slugs.map((s) => ({ value: s, label: plain(s) }));
const words = (slugs: string[]) => slugs.map((s) => ({ value: s, label: plain(s).toLowerCase() }));
/** An optional field set to nothing is left out, not stored empty. */
const put = <T extends object>(value: T, change: Partial<T>): T =>
  Object.fromEntries(Object.entries({ ...value, ...change }).filter(([, v]) => v !== undefined)) as T;
const anyDice = { other: 'Other dice…', example: '2d6', bad: diceProblem };
const ownWord = { other: 'Another one…', say: plain, clean: slug };
const alignments = [{ value: 'lawful', label: 'Lawful' }, { value: 'neutral', label: 'Neutral' }, { value: 'chaotic', label: 'Chaotic' }];

export function HitDieForm({ value, onChange }: BlockProps<string>) {
  return (
    <>
      <Choice label="Hit die" hideLabel value={value || undefined} onChange={onChange} options={DICE.map((d) => ({ value: d, label: d }))} />
      <Advanced start={!!value && !DICE.includes(value)}>
        <TextField label="Other dice" hint="For hit points that roll something else, such as 2d4" value={value} maxLength={100} autoCapitalize="none" spellCheck={false} error={value ? diceProblem(value) : undefined} onChange={onChange} />
      </Advanced>
    </>
  );
}

export function ProficiencyForm({ value, onChange }: BlockProps<Proficiency>) {
  const contents = useContents();
  const weapons = useMemo(() => ['melee', 'ranged', ...inUse(contents, (c) => (c.item?.weapon ? [c.item.weapon.base ?? slug(c.name)] : [])).sort()], [contents]);
  const armor = useMemo(() => inUse(contents, (c) => (c.item?.armor && !c.item.armor.shield ? [c.item.armor.baseArmor ?? slug(c.name)] : [])).sort(), [contents]);
  return (
    <>
      <Switch label="Every weapon" checked={value.weapons === 'all'} onChange={(on) => onChange({ ...value, weapons: on ? 'all' : [] })} />
      {value.weapons !== 'all' && <WordsField label="Trained with" value={value.weapons} words={weapons.map((w) => ({ value: w, label: w === 'melee' || w === 'ranged' ? `every ${w} weapon` : plain(w).toLowerCase() }))} add="Add weapons" empty="No weapons." onChange={(w) => onChange({ ...value, weapons: w })} />}
      <Switch label="Every armor" checked={value.armor === 'all'} onChange={(on) => onChange({ ...value, armor: on ? 'all' : [] })} />
      {value.armor !== 'all' && <WordsField label="Can wear" value={value.armor} words={words(armor)} add="Add armor" empty="No armor." onChange={(a) => onChange({ ...value, armor: a })} />}
      <Switch label="Shields" checked={value.shields} onChange={(shields) => onChange({ ...value, shields })} />
    </>
  );
}

const SPEAKS = ['language'];
export function LanguagesForm({ value, onChange }: BlockProps<Languages>) {
  return (
    <>
      <EntriesField label="Always speaks" kinds={SPEAKS} value={value.fixed} onChange={(fixed) => onChange({ ...value, fixed })} add="Add languages" />
      <Stepper label="Common languages to pick" max={20} value={value.common} onChange={(common) => onChange({ ...value, common })} />
      <Stepper label="Rare languages to pick" max={20} value={value.rare} onChange={(rare) => onChange({ ...value, rare })} />
      <Switch label="Also picks from a short list" checked={!!value.choose} onChange={(on) => onChange(put(value, { choose: on ? { count: 1, from: [] } : undefined }))} />
      {value.choose && <>
        <Stepper label="How many from the list" min={1} max={20} value={value.choose.count} onChange={(count) => onChange({ ...value, choose: { ...value.choose!, count } })} />
        <EntriesField label="The list" kinds={SPEAKS} value={value.choose.from} onChange={(from) => onChange({ ...value, choose: { ...value.choose!, from } })} add="Add languages to the list" />
      </>}
    </>
  );
}

function LevelSheet({ value, next, known, onDone, onClose }: { value?: Level; next: Level; known: Spellcasting['known']; onDone: (l: Level) => void; onClose: () => void }) {
  const [it, setIt] = useState(value ?? next);
  const [tiers] = useState(() => tiersOf(it.spells));
  const count = (t: number) => <Stepper key={t} label={`Tier ${t} spells`} max={30} value={it.spells[t] ?? 0} onChange={(n) => setIt({ ...it, spells: { ...it.spells, [t]: n } })} />;
  return (
    <Sheet title="Spells known" onClose={onClose} foot={<div className="actions"><Button look="main" grow onClick={() => onDone(it)}>Done</Button></div>}>
      <Select label="From level" value={String(it.level)} options={freeLevels(known, value?.level).map((n) => ({ value: String(n), label: `Level ${n}` }))} onChange={(level) => setIt({ ...it, level: Number(level) })} />
      {tiers.map(count)}
      <p className="field-hint">Count every spell known by then, not only the new ones.</p>
      <Advanced>{ALL_TIERS.filter((t) => !tiers.includes(t)).map(count)}</Advanced>
    </Sheet>
  );
}

export function SpellcastingForm({ value, onChange }: BlockProps<Spellcasting>) {
  const contents = useContents();
  const lists = useMemo(() => inUse(contents, (c) => c.spell?.lists ?? []), [contents]);
  const casters = contents.filter((c) => c.spellcasting);
  const levels = levelsOf(value.known);
  const last = levels.at(-1);
  const free = freeLevels(value.known);
  const change = (next: Level[], removed?: string) => {
    const gone = levels.find((l) => !next.includes(l));
    const fresh = next.find((l) => !levels.includes(l));
    const known = fresh ? setLevel(value.known, gone?.level, fresh) : gone ? removeLevel(value.known, gone.level) : value.known;
    onChange({ ...value, known }, removed);
  };
  return (
    <>
      <Select label="Casts with" value={value.ability} onChange={(a) => onChange({ ...value, ability: a as Ability })} options={abilityOptions} />
      <Select label="Learns from" value={value.list} placeholder="Pick a spell list" onChange={(list) => onChange({ ...value, list })} options={named(value.list && !lists.includes(value.list) ? [...lists, value.list] : lists)} />
      <div className="field">
        <h3>Spells known</h3>
        {casters.length > 0 && <Select label="Same as another class" value="" placeholder="Copy from…" onChange={(id) => { const from = casters.find((c) => c.id === id); if (from) onChange({ ...value, known: from.spellcasting!.known }); }} options={casters.map((c) => ({ value: c.id, label: c.name }))} />}
        <EditList<Level> items={levels} add="Add a level" empty="It knows no spells yet." full={free.length ? undefined : 'Every level is in the list. Tap one to change it.'}
          say={({ level, spells }) => ({ text: Object.entries(spells).filter(([, n]) => n).map(([t, n]) => `${n} of tier ${t}`).join(', ') || 'None', note: `Level ${level}` })}
          onChange={change}
          sheet={(a) => <LevelSheet {...a} known={value.known} next={{ level: free.find((n) => n > (last?.level ?? 0)) ?? free[0] ?? 0, spells: last?.spells ?? { 1: 1 } }} />} />
      </div>
    </>
  );
}

function TitleSheet({ value, next, onDone, onClose }: { value?: Title; next: number; onDone: (t: Title) => void; onClose: () => void }) {
  const [it, setIt] = useState<Title>(value ?? { from: next, to: next + 1, lawful: '', neutral: '', chaotic: '' });
  const [tried, setTried] = useState(false);
  const sides = ['lawful', 'neutral', 'chaotic'] as const;
  const done = () => { if (sides.some((s) => !it[s].trim())) setTried(true); else onDone(it); };
  return (
    <Sheet title="Title" onClose={onClose} foot={<div className="actions"><Button look="main" grow onClick={done}>Done</Button></div>}>
      <Stepper label="From level" max={it.to} value={it.from} onChange={(from) => setIt({ ...it, from })} />
      <Stepper label="To level" min={it.from} max={100} value={it.to} onChange={(to) => setIt({ ...it, to })} />
      {sides.map((s) => <TextField key={s} label={plain(s)} maxLength={200} value={it[s]} onChange={(v) => setIt({ ...it, [s]: v })} error={tried && !it[s].trim() ? 'Write a title' : undefined} />)}
    </Sheet>
  );
}

export function TitlesForm({ value, onChange, problems }: BlockProps<Title[]>) {
  return (
    <EditList items={value} onChange={onChange} add="Add a title" empty="No titles yet." problems={problems} path="titles"
      say={(t) => ({ text: `${t.lawful}, ${t.neutral} or ${t.chaotic}`, note: t.from === t.to ? `Level ${t.from}` : `Levels ${t.from} to ${t.to}` })}
      sheet={(a) => <TitleSheet {...a} next={(value.at(-1)?.to ?? 0) + 1} />} />
  );
}

function WeaponFields({ value, onChange }: { value: WeaponBlock; onChange: (w: WeaponBlock) => void }) {
  const [uses] = useState(!!value.ammo);
  const contents = useContents();
  const bases = useMemo(() => inUse(contents, (c) => (c.item?.weapon ? [c.item.weapon.base ?? slug(c.name)] : [])).sort(), [contents]);
  const ammo = useMemo(() => inUse(contents, (c) => (c.item?.ammoClass ? [c.item.ammoClass] : [])).sort(), [contents]);
  return (
    <>
      <Choice label="Used" value={value.melee && value.ranged ? 'both' : value.ranged ? 'ranged' : 'melee'} onChange={(v) => onChange({ ...value, melee: v !== 'ranged', ranged: v !== 'melee' })}
        options={[{ value: 'melee', label: 'Melee' }, { value: 'ranged', label: 'Ranged' }, { value: 'both', label: 'Both' }]} />
      <Choice label="Reaches" value={value.range} onChange={(range) => onChange({ ...value, range })} options={[{ value: 'close', label: 'Close' }, { value: 'near', label: 'Near' }, { value: 'far', label: 'Far' }]} />
      <div className="pair">
        <div className="stack"><SelectOrWrite {...anyDice} label="Damage, one hand" write="Dice in one hand" value={value.oneHanded} placeholder="Cannot" clearable options={dieOptions} onChange={(oneHanded) => onChange(put(value, { oneHanded }))} /></div>
        <div className="stack"><SelectOrWrite {...anyDice} label="Damage, two hands" write="Dice in two hands" value={value.twoHanded} placeholder="Cannot" clearable options={dieOptions} onChange={(twoHanded) => onChange(put(value, { twoHanded }))} /></div>
      </div>
      <SelectOrWrite {...ownWord} label="Counts as" write="Name of the weapon" hint="Whoever is trained with that weapon is trained with this one" value={value.base} placeholder="A weapon of its own" clearable options={named(bases)} onChange={(base) => onChange(put(value, { base }))} />
      {(value.ranged || uses) && <SelectOrWrite {...ownWord} label="Uses up" write="Name of the ammunition" example="Sling stones" value={value.ammo} placeholder="No ammunition" clearable options={named(ammo)} onChange={(a) => onChange(put(value, { ammo: a }))} />}
    </>
  );
}

function ArmorFields({ value, onChange }: { value: ArmorBlock; onChange: (a: ArmorBlock) => void }) {
  const worn = !value.shield;
  const contents = useContents();
  const bases = useMemo(() => inUse(contents, (c) => (c.item?.armor && !c.item.armor.shield ? [c.item.armor.baseArmor ?? slug(c.name)] : [])).sort(), [contents]);
  return (
    <>
      <Choice label="It is" value={armorKind(value)} onChange={(kind) => onChange(armorAs(value, kind))}
        options={[{ value: 'worn', label: 'Worn armor' }, { value: 'shield', label: 'A shield' }, { value: 'bonus', label: 'Adds to other armor' }]} />
      {value.base !== null && <Stepper label="Armor Class" max={100} value={value.base} onChange={(base) => onChange({ ...value, base })} />}
      {(worn || value.ability) && <Select label="Plus the modifier of" value={value.ability ?? ''} placeholder="Nothing" clearable options={abilityOptions} onChange={(a) => onChange(put(value, { ability: (a || undefined) as Ability | undefined }))} />}
      <Stepper label={value.shield ? 'Adds to Armor Class' : 'Extra bonus'} min={-100} max={100} value={value.modifier} onChange={(modifier) => onChange({ ...value, modifier })} />
      {(worn || value.baseArmor) && <SelectOrWrite {...ownWord} label="Counts as" write="Name of the armor" hint="Whoever can wear that armor can wear this one" value={value.baseArmor} placeholder="An armor of its own" clearable options={named(bases)} onChange={(baseArmor) => onChange(put(value, { baseArmor }))} />}
    </>
  );
}

const PROPERTIES = ['property'];
const isSpell = (e: { content: { spell?: unknown } }) => !!e.content.spell;
export function ItemForm({ value, onChange }: BlockProps<ItemBlock>) {
  const contents = useContents();
  const ammo = useMemo(() => inUse(contents, (c) => (c.item?.ammoClass ? [c.item.ammoClass] : [])).sort(), [contents]);
  const set = (change: Partial<ItemBlock>) => onChange(put(value, change));
  const { costCp, slots } = value;
  const bundled = slots.used > 0 || slots.perSlot !== 1 || slots.freeCarry > 0;
  const [isAmmo] = useState(!!value.ammoClass);
  const coins = { gp: Math.floor(costCp / 100), sp: Math.floor((costCp % 100) / 10), cp: costCp % 10 };
  const pay = (change: Partial<typeof coins>) => { const c = { ...coins, ...change }; set({ costCp: c.gp * 100 + c.sp * 10 + c.cp }); };
  return (
    <>
      <Stepper label="Gold pieces" max={9999} value={coins.gp} onChange={(gp) => pay({ gp })} />
      <Stepper label="Silver pieces" max={9} value={coins.sp} onChange={(sp) => pay({ sp })} />
      <Stepper label="Copper pieces" max={9} value={coins.cp} onChange={(cp) => pay({ cp })} />
      <Stepper label="Gear slots" max={20} value={slots.used} onChange={(used) => set({ slots: { ...slots, used } })} />
      {bundled && <Stepper label="How many fit in them" min={1} max={1000} value={slots.perSlot} onChange={(perSlot) => set({ slots: { ...slots, perSlot } })} />}
      {bundled && <Stepper label="Carried for free" hint="The first ones take no slot" max={1000} value={slots.freeCarry} onChange={(freeCarry) => set({ slots: { ...slots, freeCarry } })} />}
      <EntriesField label="Properties" hint="Finesse, Thrown, Two-Handed and the rest" kinds={PROPERTIES} value={value.properties} onChange={(properties) => set({ properties })} add="Add properties" />
      <Switch label="It is a weapon" checked={!!value.weapon} onChange={(on) => set({ weapon: on ? startWeapon : undefined })} />
      {value.weapon && <div className="stack inset"><WeaponFields value={value.weapon} onChange={(weapon) => set({ weapon })} /></div>}
      <Switch label="It is armor or a shield" checked={!!value.armor} onChange={(on) => set({ armor: on ? startArmor : undefined })} />
      {value.armor && <div className="stack inset"><ArmorFields value={value.armor} onChange={(armor) => set({ armor })} /></div>}
      <Switch label="It gives light" checked={!!value.light} onChange={(on) => set({ light: on ? { minutes: 60, near: 1 } : undefined })} />
      {value.light && <div className="stack inset">
        <Stepper label="Minutes" max={10000} step={10} value={value.light.minutes} onChange={(minutes) => set({ light: { ...value.light!, minutes } })} />
        <Stepper label="Reach, in near distances" hint="1 for a torch, 2 for twice as far" max={100} value={value.light.near} onChange={(near) => set({ light: { ...value.light!, near } })} />
      </div>}
      <Switch label="It is magic" checked={!!value.magic} onChange={(on) => set({ magic: on || undefined })} />
      <Select label="It is used as" value={value.useKind ?? ''} placeholder="None of these" clearable onChange={(k) => set({ useKind: (k || undefined) as ItemBlock['useKind'] })}
        options={[{ value: 'scroll', label: 'A scroll' }, { value: 'wand', label: 'A wand' }, { value: 'potion', label: 'A potion' }]} />
      {(value.useKind === 'scroll' || value.useKind === 'wand' || value.casts) && <EntryField label="Spell in it" filter={isSpell} value={value.casts} onChange={(casts) => set({ casts })} clearable />}
      <Stepper label="Charges" hint="Leave 0 when it has none" max={1000} value={value.charges ?? 0} onChange={(n) => set({ charges: n || undefined })} />
      {((!value.weapon && !value.armor) || value.ammoClass || isAmmo) && <SelectOrWrite {...ownWord} label="Ammunition for" write="Name of the ammunition" example="Sling stones" hint="Weapons that use up the same ammunition can fire it" value={value.ammoClass} placeholder="Not ammunition" clearable options={named(ammo)} onChange={(ammoClass) => set({ ammoClass })} />}
    </>
  );
}

const LASTS: { value: Duration['type']; label: string }[] = [
  { value: 'instant', label: 'An instant' }, { value: 'focus', label: 'While they keep focus' }, { value: 'rounds', label: 'Rounds' }, { value: 'turns', label: 'Turns' },
  { value: 'minutes', label: 'Minutes' }, { value: 'hours', label: 'Hours' }, { value: 'days', label: 'Days' }, { value: 'permanent', label: 'Forever' },
  { value: 'unlimited', label: 'No limit' }, { value: 'unstated', label: 'As the text says' },
];

export function SpellForm({ value, onChange, name, problems }: BlockProps<SpellBlock>) {
  const contents = useContents();
  const lists = useMemo(() => inUse(contents, (c) => [...(c.spell?.lists ?? []), ...(c.spellcasting ? [c.spellcasting.list] : [])]), [contents]);
  const set = (change: Partial<SpellBlock>) => onChange(put(value, change));
  const { duration, formula } = value;
  const [, count = '1', die] = /^(\d*)(d\d+)$/.exec(formula ?? '') ?? [];
  const byHand = !!formula && !die;
  const counted = isCounted(duration.type) || duration.value !== undefined;
  const dice = kindOf(duration) === 'dice';
  return (
    <>
      <Stepper label="Tier" min={0} max={10} value={value.tier} onChange={(tier) => set({ tier })} />
      <WordsField label="On the spell lists of" value={value.lists} words={named(lists)} add="Add a spell list" own="Find or name a list" empty="Nobody can learn it yet." onChange={(l) => set({ lists: l })} />
      <SelectOrWrite label="Range" other="Something else…" write="Range, in your words" example="Line of sight" say={plain} value={value.range} onChange={(range) => set({ range: range ?? '' })}
        options={Object.entries(RANGES).map(([v, label]) => ({ value: v, label }))} />
      <Choice label="On" value={value.target} onChange={(target) => set({ target })} options={[{ value: 'self', label: 'The caster' }, { value: 'one', label: 'One target' }, { value: 'many', label: 'Several' }]} />
      <Select label="Lasts" value={duration.type} options={LASTS} onChange={(t) => set({ duration: withType(duration, t as Duration['type']) })} />
      {counted && <Choice label="Number or dice" value={kindOf(duration)} onChange={(kind) => set({ duration: withKind(duration, kind) })} options={[{ value: 'number', label: 'Number' }, { value: 'dice', label: 'Dice' }]} />}
      {counted && (dice
        ? <TextField label="How many" hint="Dice such as 1d4, rolled when it is cast" value={String(duration.value)} maxLength={100} autoCapitalize="none" spellCheck={false} error={diceProblem(String(duration.value))} onChange={(v) => set({ duration: withCount(duration, v) })} />
        : <Stepper label="How many" min={1} max={1000} value={Number(duration.value ?? 1)} onChange={(n) => set({ duration: { ...duration, value: n } })} />)}
      <Choice label="It does" value={value.outcome} onChange={(o) => set({ outcome: o, formula: o === 'none' ? undefined : formula ?? '1d6' })} options={[{ value: 'none', label: 'Something else' }, { value: 'damage', label: 'Damage' }, { value: 'healing', label: 'Healing' }]} />
      {value.outcome !== 'none' && !byHand && <div className="pair">
        <Stepper label="Dice" min={1} max={50} value={Number(count || 1)} onChange={(n) => set({ formula: `${n}${die ?? 'd6'}` })} />
        <Select label="Die" value={die ?? ''} placeholder="Pick a die" options={withStored([...DICE, 'd20'], die).map((d) => ({ value: d, label: d }))} onChange={(d) => set({ formula: `${count || 1}${d}` })} />
      </div>}
      <Select label="Who can cast it" value={value.alignment ?? ''} placeholder="Any alignment" clearable options={alignments.map((a) => ({ ...a, label: `Only ${a.label.toLowerCase()}` }))} onChange={(a) => set({ alignment: (a || undefined) as SpellBlock['alignment'] })} />
      <div className="field"><h3>While it lasts</h3>
        <EffectList value={value.applies ?? []} onChange={(a, removed) => onChange(put(value, { applies: a.length ? a : undefined }), removed)} name={name} add="Add a change while it lasts" empty="Nothing on the sheet of the target changes." problems={problems} path="spell.applies" /></div>
      <div className="field"><h3>On a critical</h3>
        <EffectList value={value.criticalApplies ?? []} onChange={(a, removed) => onChange(put(value, { criticalApplies: a.length ? a : undefined }), removed)} name={name} add="Add a change on a critical" empty="The same as always." problems={problems} path="spell.criticalApplies" /></div>
      {(value.outcome !== 'none' || formula) && <Advanced start={byHand || value.outcome === 'none'}><TextField label="Amount" hint={FORMULA_HINT} value={formula ?? ''} onChange={(f) => set({ formula: f || undefined })} autoCapitalize="none" spellCheck={false} /></Advanced>}
    </>
  );
}

export function ActionForm({ value, onChange }: BlockProps<ActionBlock>) {
  const set = (change: Partial<ActionBlock>) => onChange(put(value, change));
  return (
    <>
      <Select label="Check with" value={value.ability ?? ''} placeholder="No check" clearable options={abilityOptions}
        onChange={(a) => set(a ? { ability: a as Ability, dc: value.dc ?? 12 } : { ability: undefined, dc: undefined, loseOnFailure: false })} />
      {(value.ability || value.dc !== undefined) && <Stepper label="Roll this or higher" min={1} max={100} value={value.dc ?? 0} onChange={(dc) => set({ dc })} />}
      {(value.ability || value.loseOnFailure) && <Switch label="Lost on a failed check" hint="Until they rest" checked={value.loseOnFailure} onChange={(loseOnFailure) => set({ loseOnFailure })} />}
      <Stepper label="Uses before a rest" hint="Leave 0 for as often as they like" max={100} value={value.uses ?? 0} onChange={(n) => set({ uses: n || undefined })} />
      <Advanced start={!!value.formula}><TextField label="It rolls" hint={FORMULA_HINT} value={value.formula ?? ''} onChange={(f) => set({ formula: f || undefined })} autoCapitalize="none" spellCheck={false} /></Advanced>
    </>
  );
}

type Result = TableBlock['rows'][number];
const ROLLS = ['1d4', '1d6', '2d6', '1d8', '1d10', '1d12', '1d20', '1d100'];
const limits = (formula: string): [number, number] => { const [, n, s = '100'] = /^(\d*)d(\d+)$/.exec(formula) ?? []; const dice = Number(n || 1); return [dice, dice * Number(s)]; };

function ResultSheet({ value, next, name, onDone, onClose }: { value?: Result; next: number; name: NameOf; onDone: (r: Result) => void; onClose: () => void }) {
  const [it, setIt] = useState<Result>(value ?? { from: next, to: next, text: '' });
  const [tried, setTried] = useState(false);
  const blank = !it.text.trim() && !it.grants?.length;
  return (
    <Sheet title="Result" onClose={onClose} foot={<div className="actions"><Button look="main" grow onClick={() => { if (blank) setTried(true); else onDone(put(it, { grants: it.grants?.length ? it.grants : undefined })); }}>Done</Button></div>}>
      <Stepper label="From" max={1000} value={it.from} onChange={(from) => setIt({ ...it, from, to: Math.max(from, it.to) })} />
      <Stepper label="To" min={it.from} max={1000} value={it.to} onChange={(to) => setIt({ ...it, to })} />
      <TextArea label="What happens" value={it.text} onChange={(text) => setIt({ ...it, text })} />
      <div className="field"><h3>The character gets</h3>
        <GrantList value={it.grants ?? []} onChange={(grants) => setIt({ ...it, grants })} name={name} add="Add something it gives" empty="Nothing on the sheet." path="" /></div>
      {tried && blank && <FieldError>Write what happens, or add something it gives</FieldError>}
    </Sheet>
  );
}

export function TableForm({ value, onChange, name, problems }: BlockProps<TableBlock>) {
  const [low, high] = limits(value.formula);
  const next = Math.max(low - 1, ...value.rows.map((r) => r.to)) + 1;
  const left = Array.from({ length: Math.min(high, 100) - low + 1 }, (_, i) => low + i).filter((n) => !value.rows.some((r) => r.from <= n && n <= r.to));
  return (
    <>
      <SelectOrWrite {...anyDice} label="Roll" write="Dice to roll" value={value.formula} placeholder="Pick what to roll" onChange={(formula) => onChange({ ...value, formula: formula ?? '' })}
        options={ROLLS.map((f) => ({ value: f, label: f }))} />
      <EditList items={value.rows} add="Add a result" empty="No results yet." problems={problems} path="table.rows"
        say={(r) => ({ text: r.text || (r.grants ?? []).map((g) => describeGrant(g, name)).join('. ') || 'Nothing', note: r.from === r.to ? String(r.from) : `${r.from} to ${r.to}` })}
        onChange={(rows, removed) => onChange({ ...value, rows }, removed)} sheet={(a) => <ResultSheet {...a} next={next} name={name} />} />
      {value.formula && value.rows.length > 0 && left.length > 0 && <p className="quiet">{many(left.length, 'roll')} without a result: {left.slice(0, 8).join(', ')}{left.length > 8 ? '…' : ''}</p>}
    </>
  );
}
