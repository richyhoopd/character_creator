import type { Content } from '../../../shared/content';
import { SEE_BOOK } from '../../../shared/content';
import { importedEntries } from '../../../scripts/pictures/check';
import { entry } from '../test/server';
import { describe as say, explain, gist } from './describe';
import { lookupOver } from './lookup';
import { isGear } from './words';

const blank = (importedEntries() as Content[]).map((c) => ({ ...c, text: '' }));
const lookup = lookupOver(blank);
/** Things a player must never read: brackets, formulas, keys, ids, code. */
const RAW = /[@{}[\]_<>*]|undefined|null|NaN|object|[A-Za-z0-9-]+:[A-Za-z0-9]{6,}|[a-z]\.[a-z]|\bfloor\b|\bmax\(|[a-z][A-Z]|\(\)|\s[,.]|\.\.|\s{2}|,,/;

describe('describe', () => {
  it('says something plain about every imported entry without its text', () => {
    const bad = blank.map((c) => [c.name, say(c, lookup)] as const)
      .filter(([name, text]) => !/^[A-Z0-9+“−].*[.!?”]$/.test(text) || text.length < 20 || RAW.test(text.replaceAll(name, 'Name')));
    expect(blank.length).toBeGreaterThan(1000);
    expect(bad).toEqual([]);
  });

  it('has one line for every spell, also when its text stays in the book', () => {
    const spells = blank.filter((c) => c.spell);
    const bad = spells.map((c) => gist({ ...c, text: SEE_BOOK }, lookup)).filter((line) => line.length < 10 || line.includes(SEE_BOOK));
    expect(spells.length).toBeGreaterThan(50);
    expect(bad).toEqual([]);
  });

  it('never reads the text', () => {
    const noisy = lookupOver(blank.map((c) => ({ ...c, text: 'SECRET' })));
    expect(blank.filter((c) => say({ ...c, text: 'SECRET' }, noisy) !== say(c, lookup))).toEqual([]);
  });

  const weapon = (over: object) => entry('x:1', 'Blade', { kind: 'weapon', item: { costCp: 1000, slots: { used: 2, perSlot: 1, freeCarry: 0 }, properties: [], weapon: { melee: true, ranged: false, range: 'close', ...over } } as Content['item'] });
  const none = lookupOver([]);

  it('takes a weapon without a price for a claw, unless it is magic or a player made it', () => {
    const claw = weapon({});
    claw.item = { ...claw.item!, costCp: 0, slots: { used: 0, perSlot: 1, freeCarry: 0 } };
    expect(isGear(claw)).toBe(false);
    expect(isGear({ ...claw, item: { ...claw.item, slots: { used: 1, perSlot: 1, freeCarry: 0 } } })).toBe(false);
    expect(isGear({ ...claw, source: 'custom' })).toBe(true);
    expect(isGear({ ...claw, item: { ...claw.item, magic: true } })).toBe(true);
    expect(isGear(weapon({}))).toBe(true);
  });

  it('tells how hard a weapon hits', () => {
    expect(say(weapon({ oneHanded: 'd8', twoHanded: 'd10' }), none)).toMatch(/^Hits for d8 in one hand or d10 in two\./);
    expect(say(weapon({ twoHanded: 'd12' }), none)).toMatch(/^Hits for d12, in two hands\./);
  });

  it('keeps the numbers, the notice and the words of a player together', () => {
    const blade = weapon({ oneHanded: 'd8' });
    const numbers = say(blade, none);
    expect(explain(blade, none)).toBe(numbers);
    expect(explain({ ...blade, text: 'Mine.' }, none)).toBe('Mine.');
    expect(explain({ ...blade, text: `${SEE_BOOK}\n\nMine.` }, none)).toBe(`${numbers} ${SEE_BOOK}\n\nMine.`);
  });

  it('tells what a spell does, to whom and for how long', () => {
    const spell = entry('x:2', 'Spark', { kind: 'spell', spell: { tier: 2, lists: ['wizard'], range: 'far', duration: { type: 'focus' }, target: 'one', formula: '1d6', outcome: 'damage' } as Content['spell'] });
    expect(say(spell, none)).toBe('Deals 1d6 damage to one target far away. It lasts as long as the caster keeps focus. A tier 2 wizard spell.');
  });

  // Imported entries by name and kind: only names, numbers, dice and effect data are quoted here.
  it.each([
    ['weapon', 'Stave', 'Hits for d6, in two hands. A melee weapon for someone up close. Can be destroyed to ignore the damage of one melee hit. Costs 2 gp and takes 1 gear slot.'],
    ['weapon', 'Wand of Blind/Deafen', 'A magic wand that holds the spell Blind/Deafen. Works on one target nearby. It has no listed price and takes 1 gear slot.'],
    ['gear', 'Potion of Healing', 'A magic potion. Drinking it uses it up. It has no listed price and takes 1 gear slot.'],
    ['talent', 'D12 Weapon Damage Die', 'The damage die becomes d12, the largest, with one weapon the player picks. Rolled as a talent by the Ranger.'],
    ['talent', 'Destined', 'A bonus to ability checks, attack rolls, spellcasting checks, damage and spell damage, but only at certain times. Comes with the Seer class.'],
    ['talent', 'Upgrade Destined Die', 'A bigger destined die. Rolled as a talent by the Seer.'],
    ['talent', 'Backstab', 'Extra damage dice that grow with level, but only at certain times. Comes with the Thief class.'],
    ['talent', 'Thievery', 'Advantage on ability checks, but only at certain times. Comes with the Thief class.'],
    ['talent', 'Necrotic Reap', 'A special ability. The app changes no numbers for it, so agree with the game master on how it works. Comes with the Grave Warden class.'],
    ['talent', 'Extra Die on Elixir Use', 'It does what its name says. The app does not count it, so remember it when you play. Rolled as a talent by the Plague Doctor.'],
    ['talent', 'Petrifying Gaze', 'It has a limited number of uses before a rest. Comes with the Basilisk Warrior class.'],
    ['class-ability', 'Petrifying Gaze', 'A special ability. It has a limited number of uses before a rest. Comes with the Basilisk Warrior class.'],
    ['class-ability', 'Ignore All Damage', 'A special ability. It has a limited number of uses before a rest.'],
    ['class-ability', 'Relentless', 'A special ability. It calls for a roll of 1d20 plus the Constitution bonus; 18 or more works. It has a limited number of uses before a rest. Comes with the Pit Fighter class.'],
    ['spell', 'Cure Wounds', 'Heals one target up close, more as the caster grows. A tier 1 priest spell.'],
    ['language', 'Burrower', 'One of the common languages. A character who knows it understands others who use it.'],
  ])('says only what the data settles: %s %s', (kind, name, said) => {
    const found = blank.filter((c) => c.kind === kind && c.name === name);
    expect(found).toHaveLength(1);
    expect(say(found[0]!, lookup)).toBe(said);
  });

  it('never shows the label an effect carries in the data, nor claims what the data does not hold', () => {
    const labels = [...new Set(blank.flatMap((c) => (c.effects ?? []).flatMap((e) => (e.when ? [`“${e.when}”`] : []))))];
    expect(labels.length).toBeGreaterThan(5);
    const UNSETTLED = /on their turn|no numbers to add|happens at once|right beside you|there is no limit|until a casting fails|Costs nothing|no shop price|(?:once|\d+ times) before a rest|One more use of|It changes no numbers by itself|only (?:when|with) “/;
    const bad = blank.map((c) => [c.name, say(c, lookup)] as const).filter(([, text]) => UNSETTLED.test(text) || labels.some((l) => text.includes(l)));
    expect(bad).toEqual([]);
  });

  it('has words for an entry of a kind nobody knows, with nothing in it, and for links that are gone', () => {
    expect(say(entry('x:3', 'Odd', { kind: 'vehicle-part' }), none)).toMatch(/vehicle part/i);
    expect(say(entry('x:4', 'Lost', { kind: 'class', grants: [{ ref: 'shadowdark:gone123' }] }), none)).not.toMatch(RAW);
  });
});
