import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { AccountContext } from '../account';
import { App } from '../App';
import { LibraryProvider, useLibraryState } from '../library/store';
import { KINDS } from '../library/words';
import { entry, fakeServer, ME } from '../test/server';
import { Invent } from './Invent';

const tap = async (name: string | RegExp) => fireEvent.click(await screen.findByRole('button', { name }));
const type = async (label: string, value: string) => fireEvent.change(await screen.findByLabelText(label), { target: { value } });
const block = (name: string) => within(screen.getByRole('region', { name }));
const pick = async (name: RegExp) => fireEvent.click(await within(await screen.findByRole('dialog')).findByRole('button', { name }));
/** The whole entry, with its raw parts, is behind one closed section. */
const advanced = async () => { if (screen.queryByRole('button', { name: 'Advanced', expanded: true }) === null) await tap('Advanced'); };
const addBlock = async (name: RegExp) => { await tap('Add a block'); await pick(name); };

const tough = entry('s:tough', 'Toughness');
const wizard = entry('s:wizard', 'Wizard', { kind: 'class', hitDie: 'd4', grants: [{ ref: 's:tough' }], languages: { fixed: [], common: 2, rare: 2 } });
const fighter = entry('s:fighter', 'Fighter', { kind: 'class', hitDie: 'd8', grants: [{ ref: 's:grit' }] });
const grit = entry('s:grit', 'Grit');
const elf = entry('s:elf', 'Elf', { kind: 'ancestry', grants: [{ ref: 's:tough' }, { ref: 's:grit' }] });
const content = [tough, grit, wizard, fighter, elf];

it('creates a class with a hit die and something it gives, and lists it', async () => {
  const server = fakeServer({ content });
  location.hash = '#/library';
  render(<App />);
  fireEvent.click(await screen.findByRole('link', { name: 'Create' }));
  await tap('Class');
  await tap(/^Start empty/);
  await type('Name', 'Warden');
  await advanced();
  await addBlock(/^Hit die/);
  fireEvent.click(block('Hit die').getByRole('radio', { name: 'd8' }));
  await addBlock(/^What it gives/);
  fireEvent.click(block('What it gives').getByRole('button', { name: 'Add' }));
  await pick(/^One thing/);
  await pick(/Toughness/);
  await tap('Save');

  expect(await screen.findByRole('heading', { name: 'Warden' })).toBeInTheDocument();
  expect(screen.getByText('Gives Toughness')).toBeInTheDocument();
  expect([...server.entries.values()].at(-1)!.content).toMatchObject({ kind: 'class', name: 'Warden', hitDie: 'd8', grants: [{ ref: 's:tough' }] });
  fireEvent.click(screen.getByRole('link', { name: 'Back' }));
  expect(await screen.findByRole('link', { name: /Warden/ })).toBeInTheDocument();
});

it('adds spellcasting to an ancestry', async () => {
  const server = fakeServer({ content: [...content, entry('s:fire', 'Fireball', { kind: 'spell', spell: { tier: 1, lists: ['wizard'], range: 'far', duration: { type: 'instant' }, target: 'one', outcome: 'damage' } })] });
  location.hash = '#/library/s%3Aelf';
  render(<App />);
  fireEvent.click(await screen.findByRole('link', { name: 'Make a copy' }));
  await advanced();
  await addBlock(/^Spellcasting/);
  const spells = block('Spellcasting');
  fireEvent.change(spells.getByLabelText('Casts with'), { target: { value: 'cha' } });
  fireEvent.change(spells.getByLabelText('Learns from'), { target: { value: 'wizard' } });
  await tap('Save');
  await screen.findByRole('heading', { name: 'Elf copy' });
  expect([...server.entries.values()].at(-1)!.content).toMatchObject({
    kind: 'ancestry', grants: elf.grants, spellcasting: { ability: 'cha', list: 'wizard' },
  });
});

it('starts from a Wizard and a Fighter and asks which hit die to keep', async () => {
  const server = fakeServer({ content });
  location.hash = '#/new?kind=talent&empty=1';
  render(<App />);
  await advanced();
  await tap('Combine with something that exists');
  await pick(/^Wizard/);
  await pick(/^Fighter/);
  await pick(/^Use 2/);
  const question = within(await screen.findByRole('radiogroup', { name: /Which hit die/ }));
  expect(question.getByRole('radio', { name: /d4.*Wizard/ })).not.toBeChecked();
  fireEvent.click(question.getByRole('radio', { name: /d8.*Fighter/ }));
  await pick(/^Combine/);
  await tap('Save');
  await screen.findByRole('heading', { name: 'Wizard + Fighter' });
  expect([...server.entries.values()].at(-1)!.content).toMatchObject({
    kind: 'class', hitDie: 'd8', grants: [{ ref: 's:tough' }, { ref: 's:grit' }], languages: wizard.languages,
  });
});

it('shows the server\'s message beside the block and keeps the form when a grant loops', async () => {
  fakeServer({ content, mine: [entry('custom:oath', 'Blood oath', { text: 'Sworn at night' }), entry('custom:vow', 'Old vow', { grants: [{ ref: 'custom:oath' }] })] });
  location.hash = '#/edit/custom%3Aoath';
  render(<App />);
  await type('Name', 'Blood oath, renewed');
  await advanced();
  await addBlock(/^What it gives/);
  fireEvent.click(block('What it gives').getByRole('button', { name: 'Add' }));
  await pick(/^One thing/);
  await pick(/Old vow/);
  await tap('Save');
  await waitFor(() => expect(block('What it gives').getByRole('alert')).toHaveTextContent('“Blood oath, renewed” gives itself through “Old vow”'));
  expect(screen.getByLabelText('Name')).toHaveValue('Blood oath, renewed');
  expect(screen.getByLabelText('What it says')).toHaveValue('Sworn at night');
  expect(block('What it gives').getByText('Gives Old vow')).toBeInTheDocument();
});

it('brings back what was typed after leaving without saving', async () => {
  fakeServer({ content });
  location.hash = '#/new?kind=talent&empty=1';
  const first = render(<App />);
  await type('Name', 'Half an idea');
  first.unmount();
  render(<App />);
  expect(await screen.findByLabelText('Name')).toHaveValue('Half an idea');
  await tap('Start over');
  expect(screen.getByLabelText('Name')).toHaveValue('');
});

it('keeps every unsaved thing apart, and lists them all to go on with', async () => {
  fakeServer({ content: [...content, sword] });
  // Kept by an earlier version, when there was one place for each thing to start from.
  localStorage.setItem('table-companion:draft:me:copy:s:sword', JSON.stringify({ name: 'Old blade', kind: 'weapon', text: '', tags: [] }));
  const begin = async (from: RegExp, name: string) => {
    location.hash = '#/new?kind=weapon';
    const app = render(<App />);
    await tap(from);
    expect(await screen.findByLabelText('Name')).not.toHaveValue('Old blade');
    expect(screen.queryByRole('button', { name: 'Start over' })).toBeNull();
    await type('Name', name);
    app.unmount();
  };
  await begin(/^Longsword/, 'Dawn');
  await begin(/^Longsword/, 'Dusk');
  await begin(/^Start empty/, 'Noon');
  await begin(/^Start empty/, 'Night');
  location.hash = '#/new?kind=weapon';
  render(<App />);
  const rows = await screen.findAllByRole('button', { name: /^Go on with/ });
  expect(rows.map((r) => r.textContent!.match(/with (.*?)Not/)![1]).sort()).toEqual(['Dawn', 'Dusk', 'Night', 'Noon', 'Old blade']);
  await tap(/^Go on with Dawn/);
  expect(await screen.findByLabelText('Name')).toHaveValue('Dawn');
});

/** As hero creation opens it, with "Make your own". */
function Over() {
  const { library } = useLibraryState();
  return library && <Invent kind="weapon" onDone={() => {}} onClose={() => {}} />;
}

it('finds unsaved work again from a screen that waits for it', async () => {
  fakeServer({ content: [...content, sword] });
  const over = () => render(<AccountContext value={{ account: ME, signOut: async () => {} }}><LibraryProvider><Over /></LibraryProvider></AccountContext>);
  const first = over();
  await tap(/^Longsword/);
  await type('Name', 'Dawn');
  first.unmount();
  over();
  await tap(/^Go on with Dawn/);
  expect(await screen.findByLabelText('Name')).toHaveValue('Dawn');
});

it('keeps a part that is not finished, drops one left as it was and takes one away', async () => {
  const server = fakeServer({ content });
  location.hash = '#/new?kind=class&empty=1';
  render(<App />);
  await type('Name', 'Warden');
  await tap(/^Spellcasting/);
  await pick(/^Done$/);
  await tap(/^Languages/);
  fireEvent.click(within(await screen.findByRole('group', { name: 'Common languages to pick' })).getByRole('button', { name: 'More' }));
  await pick(/^Done$/);
  await tap(/^Languages/);
  await pick(/^Remove$/);
  expect(screen.getByText(/^Removed: Languages/)).toBeInTheDocument();
  await tap(/^Spellcasting/);
  fireEvent.change(within(screen.getByRole('dialog')).getByLabelText('Casts with'), { target: { value: 'cha' } });
  await pick(/^Done$/);
  await tap('Finish later');
  await waitFor(() => expect(last(server)).toMatchObject({ draft: true, content: { name: 'Warden', spellcasting: { ability: 'cha', list: '' } } }));
  expect(last(server).content).not.toHaveProperty('languages');
  expect(await screen.findByRole('link', { name: /Warden/ })).toBeInTheDocument();
});

it('warns that characters lose choices when something saved is removed, and can undo it', async () => {
  fakeServer({ content, mine: [entry('custom:oath', 'Blood oath', { grants: [{ ref: 's:tough' }, { ref: 's:grit' }] })] });
  location.hash = '#/edit/custom%3Aoath';
  render(<App />);
  await advanced();
  await tap('Remove: Gives Toughness');
  expect(block('What it gives').getByText(/may have to choose again/)).toBeInTheDocument();
  await tap('Undo');
  const rows = block('What it gives').getAllByRole('listitem');
  expect(rows[0]).toHaveTextContent('Gives Toughness');
  expect(block('What it gives').queryByText(/may have to choose again/)).toBeNull();
});

it('names effects in plain words, with raw keys only under Advanced', async () => {
  const server = fakeServer({ content });
  location.hash = '#/new?kind=talent&empty=1';
  render(<App />);
  await type('Name', 'Shield of dawn');
  await advanced();
  await addBlock(/^Bonuses and changes/);
  fireEvent.click(block('Bonuses and changes').getByRole('button', { name: 'Add' }));
  expect(screen.queryByLabelText('Key')).toBeNull();
  await pick(/^Armor Class/);
  await tap('More');
  await pick(/^Done/);
  expect(block('Bonuses and changes').getByText('+2 to Armor Class')).toBeInTheDocument();
  await tap('Save');
  await screen.findByRole('heading', { name: 'Shield of dawn' });
  expect([...server.entries.values()].at(-1)!.content.effects).toEqual([{ key: 'attributes.ac.value', op: 'add', value: 2 }]);
});

it('says that a tag of its own makes a language', async () => {
  fakeServer({ content });
  location.hash = '#/new?kind=talent&empty=1';
  render(<App />);
  await type('Name', 'Old Giant');
  await advanced();
  await tap('Add a tag');
  await pick(/^common/);
  expect(await screen.findByText(/offered as a common language/)).toBeInTheDocument();
});

// ---- Nothing that is stored gets lost ----

const missile = entry('s:missile', 'Missile', { kind: 'spell', spell: { tier: 1, lists: ['wizard'], range: 'far', duration: { type: 'instant' }, target: 'one', outcome: 'damage' } });
const odds = entry('s:odds', 'Odds', { kind: 'table', table: { formula: '1d4', rows: [] } });
const finesse = entry('s:finesse', 'Finesse', { kind: 'property' });
const common = entry('s:common', 'Common', { kind: 'language' });
const world = [...content, missile, odds, finesse, common];

/** Every block, with the values that are the least usual. */
const full = entry('custom:full', 'Everything', {
  kind: 'class', text: 'Old words', tags: ['odd'],
  effects: [
    { key: 'roll.melee.bonus.this', op: 'add', value: 1, when: 'at night' },
    { key: 'roll.melee.bonus.longsword', op: 'add', value: 1, scope: 'this' },
    { key: 'attributes.ac.value', op: 'downgrade', value: 12, scope: 'self' },
    { key: 'roll.melee.bonus.{choice}', op: 'add', value: 2, chooseFor: 'weapon' },
    { key: 'homemade.key', op: 'multiply', value: '1 + @level.value' },
  ],
  grants: [
    { ref: 's:tough', atLevel: 14 },
    { choose: 2, from: ['s:tough', 's:grit'], atLevel: 0 },
    { choose: 1, from: { kind: 'spell', tier: 7, list: 'wizard', tags: ['odd'] }, atLevel: 1 },
    { rollOn: 's:odds' }, { rollOn: 'class-talents', atLevel: 3 },
    { distribute: 30, max: 25 },
    { oneOf: [{ ref: 's:tough' }, { distribute: 2, max: 1 }] },
  ],
  proficiency: { armor: ['chainmail'], weapons: ['melee', 'longsword'], shields: true },
  hitDie: '2d6',
  spellcasting: { ability: 'cha', list: 'witch', known: { 1: { 0: 2, 1: 1 }, 3: { 1: 2, 7: 1 }, 12: { 2: 4 } } },
  languages: { fixed: ['s:common'], common: 1, rare: 2, choose: { count: 1, from: ['s:common'] } },
  titles: [{ from: 1, to: 2, lawful: 'Squire', neutral: 'Guard', chaotic: 'Thug' }],
  item: {
    costCp: 1234, slots: { used: 0, perSlot: 20, freeCarry: 5 }, properties: ['s:finesse'], magic: true,
    weapon: { melee: true, ranged: false, range: 'near', oneHanded: '2d6', twoHanded: '3d4', base: 'greatblade', ammo: 'stones' },
    armor: { base: null, ability: 'dex', modifier: 3, shield: false, baseArmor: 'robes' },
    ammoClass: 'darts', light: { minutes: 45, near: 3 }, charges: 4, casts: 's:missile', useKind: 'wand',
  },
  spell: {
    tier: 8, lists: ['witch'], range: 'a mile', duration: { type: 'rounds', value: '2d4' }, target: 'self', formula: '1d100', outcome: 'none',
    applies: [{ key: 'attributes.ac.value', op: 'add', value: 2 }], criticalApplies: [{ key: 'attributes.ac.value', op: 'add', value: 4 }], alignment: 'chaotic',
  },
  action: { dc: 15, uses: 3, loseOnFailure: true, formula: '1d6 + @level.value' },
  table: { formula: '3d6', rows: [{ from: 3, to: 10, text: 'Dust' }, { from: 11, to: 18, text: 'Gold', grants: [{ ref: 's:tough', atLevel: 12 }] }] },
});
const { source: _source, ...fullBlocks } = full;

const edit = async () => {
  const server = fakeServer({ content: world, mine: [full] });
  location.hash = '#/edit/custom%3Afull';
  render(<App />);
  await screen.findByLabelText('What it says');
  await advanced();
  return {
    saved: async () => {
      await tap('Save');
      await screen.findByRole('heading', { name: 'Everything' });
      return server.entries.get('custom:full')!.content;
    },
  };
};
const change = (where: ReturnType<typeof within>, label: string | RegExp, value: string) => fireEvent.change(where.getByLabelText(label, { selector: 'input, select, textarea' }), { target: { value } });
const dialog = () => within(screen.getAllByRole('dialog').at(-1)!);
const done = () => fireEvent.click(dialog().getByRole('button', { name: 'Done' }));

it('keeps every field of a full entry when only its text changes', async () => {
  const { saved } = await edit();
  await type('What it says', 'New words');
  expect(await saved()).toEqual({ ...fullBlocks, source: 'custom', text: 'New words' });
});

it('keeps everything when each line is opened and closed with Done', async () => {
  const { saved } = await edit();
  let opened = 0;
  for (const name of ['Bonuses and changes', 'What it gives', 'Spellcasting', 'Titles', 'Spell', 'Table to roll on']) {
    const lines = () => [...screen.getByRole('region', { name }).querySelectorAll<HTMLElement>('.edit-row > :first-child')];
    for (let i = 0; i < lines().length; i++) {
      fireEvent.click(lines()[i]!);
      done();
      expect(screen.queryByRole('dialog')).toBeNull();
      opened++;
    }
  }
  expect(opened).toBe(5 + 7 + 3 + 1 + 2 + 2);
  await type('What it says', 'New words');
  expect(await saved()).toEqual({ ...fullBlocks, source: 'custom', text: 'New words' });
});

it('keeps the rest of a block when one of its fields changes', async () => {
  const { saved } = await edit();
  change(block('Item'), 'Minutes', '50');
  fireEvent.click(within(block('Item').getByRole('radiogroup', { name: 'Reaches' })).getByRole('radio', { name: 'Close' }));
  change(block('Item'), 'Extra bonus', '4');
  change(block('Spell'), 'Tier', '9');
  change(block('Something to do'), 'Uses before a rest', '5');
  change(block('Spellcasting'), 'Casts with', 'wis');
  fireEvent.click(block('Table to roll on').getByRole('button', { name: /^Dust/ }));
  change(dialog(), 'What happens', 'Ash');
  done();
  fireEvent.click(block('Spellcasting').getByRole('button', { name: /Level 3$/ }));
  change(dialog(), 'Tier 1 spells', '5');
  done();
  const { item, spell, action, spellcasting, table } = fullBlocks;
  expect(await saved()).toEqual({
    ...fullBlocks, source: 'custom',
    item: { ...item, light: { minutes: 50, near: 3 }, weapon: { ...item!.weapon, range: 'close' }, armor: { ...item!.armor, modifier: 4 } },
    spell: { ...spell, tier: 9 }, action: { ...action, uses: 5 },
    spellcasting: { ...spellcasting, ability: 'wis', known: { ...spellcasting!.known, 3: { 1: 5, 7: 1 } } },
    table: { ...table, rows: [{ from: 3, to: 10, text: 'Ash' }, table!.rows[1]] },
  });
});

it('shows every stored value that is out of the ordinary', async () => {
  await edit();
  const shown = (name: string, label: string | RegExp) => block(name).getByLabelText(label, { selector: 'input, select' });
  expect(shown('Hit die', 'Other dice')).toHaveValue('2d6');
  expect(shown('Item', 'Damage, one hand')).toHaveDisplayValue('2d6');
  expect(shown('Item', 'Damage, two hands')).toHaveDisplayValue('3d4');
  expect(within(block('Item').getByRole('radiogroup', { name: 'It is' })).getByRole('radio', { name: /Adds to/ })).toBeChecked();
  expect(shown('Item', 'Uses up')).toHaveDisplayValue('Stones');
  expect(shown('Item', 'Ammunition for')).toHaveDisplayValue('Darts');
  expect(shown('Item', /Reach/)).toHaveValue('3');
  expect(shown('Item', 'How many fit in them')).toHaveValue('20');
  expect(shown('Spell', 'How many')).toHaveValue('2d4');
  expect(shown('Spell', 'Range')).toHaveDisplayValue('A mile');
  expect(shown('Spell', 'Amount')).toHaveValue('1d100');
  expect(shown('Something to do', 'Roll this or higher')).toHaveValue('15');
  expect(shown('Table to roll on', 'Roll')).toHaveDisplayValue('3d6');
  fireEvent.click(block('What it gives').getByRole('button', { name: /^At level 14: gives Toughness/ }));
  expect(dialog().getByLabelText('When they get it')).toHaveDisplayValue('At level 14');
  done();
  fireEvent.click(block('What it gives').getAllByRole('button', { name: /tier 7/ })[0]!);
  expect(dialog().getByLabelText('Tier')).toHaveDisplayValue('Tier 7');
  done();
  fireEvent.click(block('Spellcasting').getByRole('button', { name: /Level 12$/ }));
  expect(dialog().getByLabelText('From level')).toHaveDisplayValue('Level 12');
});

// ---- Values that could not be entered ----

const newEntry = async (kind: string, name: string) => {
  const server = fakeServer({ content: world });
  location.hash = `#/new?kind=${kind}&empty=1`;
  render(<App />);
  await type('Name', name);
  await advanced();
  return async () => { await tap('Save'); await screen.findByRole('heading', { name }); return [...server.entries.values()].at(-1)!.content; };
};

it('lets a spell last a number or dice, whatever is written there', async () => {
  const saved = await newEntry('spell', 'Haze');
  const spell = block('Spell');
  change(spell, 'Lasts', 'rounds');
  change(spell, 'How many', '3');
  const kind = within(spell.getByRole('radiogroup', { name: /number or dice/i }));
  fireEvent.click(kind.getByRole('radio', { name: 'Dice' }));
  for (const text of ['', '1', '1d', '1d4']) {
    change(spell, 'How many', text);
    expect(spell.getByLabelText('How many')).toHaveValue(text);
    expect(kind.getByRole('radio', { name: 'Dice' })).toBeChecked();
  }
  change(spell, 'Lasts', 'turns');
  change(spell, 'Range', 'other…');
  change(spell, /in your words/i, 'Line of sight');
  expect((await saved()).spell).toMatchObject({ duration: { type: 'turns', value: '1d4' }, range: 'Line of sight' });
});

it('says so when the dice of a duration are missing, and does not send them', async () => {
  await newEntry('spell', 'Haze');
  const spell = block('Spell');
  change(spell, 'Lasts', 'rounds');
  fireEvent.click(spell.getByRole('radio', { name: 'Dice' }));
  change(spell, 'How many', '');
  await tap('Save');
  expect(await screen.findByText(/one thing needs/)).toBeInTheDocument();
  expect(block('Spell').getAllByText(/Write dice such as/).length).toBeGreaterThan(0);
});

it('never writes over the spells known at another level', async () => {
  const saved = await newEntry('class', 'Hexer');
  await addBlock(/^Hit die/);
  fireEvent.click(block('Hit die').getByRole('radio', { name: 'd8' }));
  await addBlock(/^Spellcasting/);
  const spells = block('Spellcasting');
  change(spells, 'Learns from', 'wizard');
  fireEvent.click(spells.getByRole('button', { name: 'Add a level' }));
  const level = dialog().getByLabelText('From level');
  expect(within(level).queryByRole('option', { name: 'Level 1' })).toBeNull();
  expect(level).toHaveDisplayValue('Level 2');
  change(dialog(), 'Tier 1 spells', '4');
  done();
  for (let n = 3; n <= 10; n++) { fireEvent.click(spells.getByRole('button', { name: 'Add a level' })); done(); }
  fireEvent.click(spells.getByRole('button', { name: 'Add a level' }));
  expect(dialog().getByLabelText('From level')).toHaveDisplayValue('Level 0');
  done();
  const add = spells.getByRole('button', { name: 'Add a level' });
  expect(add).toBeDisabled();
  expect(spells.getByText(/Every level/)).toBeInTheDocument();
  const { known } = (await saved()).spellcasting!;
  expect(Object.keys(known)).toHaveLength(11);
  expect(known).toMatchObject({ 1: { 1: 1 }, 2: { 1: 4 } });
});

it('takes dice and words that are not in the lists for a weapon', async () => {
  const saved = await newEntry('weapon', 'Boulder');
  const item = block('Item');
  change(item, 'Damage, one hand', 'other…');
  change(item, 'Dice in one hand', '2d');
  expect(item.getByText(/Write dice such as/)).toBeInTheDocument();
  change(item, 'Dice in one hand', '2d6');
  expect(item.queryByText(/Write dice such as/)).toBeNull();
  fireEvent.click(within(item.getByRole('radiogroup', { name: 'Used' })).getByRole('radio', { name: 'Ranged' }));
  change(item, 'Uses up', 'other…');
  change(item, 'Name of the ammunition', 'Sling stones');
  change(item, 'Counts as', 'other…');
  change(item, 'Name of the weapon', 'Great sling');
  expect((await saved()).item!.weapon).toEqual({ melee: false, ranged: true, range: 'close', oneHanded: '2d6', ammo: 'sling-stones', base: 'great-sling' });
});

it('makes ammunition of a new kind, a light with more reach and armor that only adds', async () => {
  const saved = await newEntry('gear', 'Lantern shot');
  const item = block('Item');
  change(item, 'Ammunition for', 'other…');
  change(item, 'Name of the ammunition', 'Shot');
  fireEvent.click(item.getByRole('switch', { name: /gives light/ }));
  change(item, /Reach/, '2');
  fireEvent.click(item.getByRole('switch', { name: /armor or a shield/ }));
  fireEvent.click(item.getByRole('radio', { name: /Adds to/ }));
  change(item, 'Extra bonus', '1');
  expect((await saved()).item).toMatchObject({ ammoClass: 'shot', light: { minutes: 60, near: 2 }, armor: { base: null, modifier: 1, shield: false } });
});

it('rolls a table and a hit die on dice of any kind', async () => {
  const saved = await newEntry('table', 'Fates');
  change(block('Table to roll on'), 'Roll', 'other…');
  change(block('Table to roll on'), 'Dice to roll', '2d10');
  await addBlock(/^Hit die/);
  fireEvent.click(block('Hit die').getByText('Advanced'));
  await waitFor(() => change(block('Hit die'), 'Other dice', '2d4'));
  expect(await saved()).toMatchObject({ table: { formula: '2d10' }, hitDie: '2d4' });
});

it('offers a bonus on a weapon for that weapon only, and can open it to the others', async () => {
  const saved = await newEntry('weapon', 'Keen blade');
  await addBlock(/^Bonuses and changes/);
  const add = async () => { fireEvent.click(block('Bonuses and changes').getByRole('button', { name: 'Add' })); await pick(/^Melee attack bonus/); };
  await add();
  const only = () => dialog().getByRole('switch', { name: /Only with this item/ });
  expect(only()).toBeChecked();
  done();
  expect(block('Bonuses and changes').getByRole('button', { name: /^\+1 to .*only with this item/ })).toBeInTheDocument();
  await add();
  fireEvent.click(only());
  done();
  const { effects } = await saved();
  expect(effects![0]).toMatchObject({ scope: 'this' });
  expect(effects![1]).not.toHaveProperty('scope');
});

it('says that it is saved and offers to try it, once', async () => {
  await (await newEntry('gear', 'Rope of zz'))();
  expect(screen.getByText('Saved. Everyone can find it in the library.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Try it on a hero' })).toHaveClass('btn-main');
  fireEvent.click(screen.getByRole('link', { name: 'Back' }));
  fireEvent.click(await screen.findByRole('link', { name: /Rope of zz/ }));
  expect(await screen.findByRole('heading', { name: 'Rope of zz' })).toBeInTheDocument();
  expect(screen.queryByText(/^Saved\./)).toBeNull();
});

it('shows pictures when picking something to give', async () => {
  fakeServer({ content });
  location.hash = '#/new?kind=talent&empty=1';
  render(<App />);
  await advanced();
  await tap('Combine with something that exists');
  const img = (await within(await screen.findByRole('dialog')).findByRole('button', { name: /Wizard/ })).querySelector('img');
  expect(img).toHaveAttribute('alt', '');
  expect(img).toHaveAttribute('width', '48');
});

it('saves the picture picked for a homemade entry and shows it', async () => {
  const server = fakeServer({ content });
  location.hash = '#/new?kind=talent&empty=1';
  render(<App />);
  await type('Name', 'Moonblade');
  await type('What it says', 'It hums.');
  await tap(/picture/i);
  await pick(/^Crossed swords$/);
  expect(screen.queryByRole('dialog')).toBeNull();
  await tap('Save');
  const heading = await screen.findByRole('heading', { name: 'Moonblade' });
  expect([...server.entries.values()].at(-1)!.content).toMatchObject({ name: 'Moonblade', picture: 'icons/crossed-swords' });
  expect(heading.closest('body')!.querySelector('.picture-hero')).toHaveAttribute('src', '/pictures/icons/crossed-swords.svg');
});

it('starts a copy with the picture of the original', async () => {
  const mapped = { ...wizard, picture: 'icons/crossed-swords' };
  const server = fakeServer({ content: [tough, mapped] });
  location.hash = '#/library/s%3Awizard';
  render(<App />);
  fireEvent.click(await screen.findByRole('link', { name: 'Make a copy' }));
  expect((await screen.findByRole('button', { name: /picture/i })).querySelector('img')).toHaveAttribute('src', '/pictures/icons/crossed-swords.svg');
  await tap('Save');
  await screen.findByRole('heading', { name: 'Wizard copy' });
  expect([...server.entries.values()].at(-1)!.content).toMatchObject({ picture: 'icons/crossed-swords' });
});

// ---- The card ----

const sword = entry('s:sword', 'Longsword', { kind: 'weapon', item: { costCp: 900, slots: { used: 1, perSlot: 1, freeCarry: 0 }, properties: [], weapon: { melee: true, ranged: false, range: 'close', oneHanded: 'd8', base: 'longsword' } } });
const last = (server: ReturnType<typeof fakeServer>) => [...server.entries.values()].at(-1)!;

it('makes a weapon from a similar one, with a bonus for this item only', async () => {
  const server = fakeServer({ content: [...content, sword] });
  location.hash = '#/new';
  render(<App />);
  await tap('Weapon');
  await tap(/^Longsword/);
  await type('Name', 'Moonblade');
  await tap('Pick a power');
  await tap(/^Make a new power/);
  await pick(/^Done|^Add/);
  await tap('Save');
  await screen.findByRole('heading', { name: 'Moonblade' });
  const { content: made, draft } = last(server);
  expect(draft).toBe(false);
  expect(made).toMatchObject({ kind: 'weapon', item: sword.item, effects: [{ op: 'add', value: 1, scope: 'this' }] });
});

it('a copy of an item leaves the words of the original behind, and can take them back', async () => {
  const server = fakeServer({ content: [...content, { ...sword, text: 'An old blade.' }] });
  location.hash = '#/new';
  render(<App />);
  await tap('Weapon');
  await tap(/^Longsword/);
  expect(await screen.findByLabelText('What it says')).toHaveValue('');
  await tap('Use the words of Longsword');
  expect(screen.getByLabelText('What it says')).toHaveValue('An old blade.');
  await type('What it says', '');
  await tap('Empty the name');
  expect(screen.getByLabelText('Name')).toHaveValue('');
  await type('Name', 'Moonblade');
  await tap('Save');
  await screen.findByRole('heading', { name: 'Moonblade' });
  expect(last(server).content.text).toBe('');
});

it('uses none of the words of the system on any card', async () => {
  for (const kind of KINDS) {
    fakeServer({ content: world, mine: [{ ...full, id: `custom:${kind}`, kind, name: 'Thing', text: 'Old words' }] });
    for (const hash of [`#/new?kind=${kind}&empty=1`, `#/edit/custom%3A${kind}`]) {
      location.hash = hash;
      const { unmount } = render(<App />);
      await screen.findByLabelText('Name');
      expect(document.body.textContent, hash).not.toMatch(/\b(block|grant|effect|scope|tag|modifier)(s|ed)?\b/i);
      unmount();
    }
  }
});

it('refuses a class without a hit die, and finishes it in one tap', async () => {
  const server = fakeServer({ content });
  location.hash = '#/new?kind=class&empty=1';
  render(<App />);
  await type('Name', 'Warden');
  await type('What it says', 'Keeps watch.');
  await tap('Save');
  expect(await screen.findByText('A class needs a hit die.')).toBeInTheDocument();
  expect(server.entries.size).toBe(content.length);
  await tap('Use d6');
  await tap('Save');
  await screen.findByRole('heading', { name: 'Warden' });
  expect(last(server).content.hitDie).toBe('d6');
});

it('refuses something that does nothing, and gives it something in one tap', async () => {
  const server = fakeServer({ content });
  location.hash = '#/new?kind=talent&empty=1';
  render(<App />);
  await type('Name', 'Idle');
  await tap('Save');
  expect(await screen.findByText(/It does nothing yet/)).toBeInTheDocument();
  expect(server.entries.size).toBe(content.length);
  await tap('Give +1 to attack rolls');
  await tap('Save');
  await screen.findByRole('heading', { name: 'Idle' });
});

it('keeps something unfinished through a reload, out of the list, and finishes it later', async () => {
  const server = fakeServer({ content });
  location.hash = '#/new?kind=class&empty=1';
  const first = render(<App />);
  await type('Name', 'Half a class');
  await tap('Finish later');
  await waitFor(() => expect(last(server)).toMatchObject({ draft: true, content: { name: 'Half a class' } }));
  first.unmount();
  location.hash = '#/library';
  render(<App />);
  const unfinished = within(await screen.findByRole('region', { name: 'Not finished yet' }));
  expect(screen.getAllByRole('link', { name: /Half a class/ })).toHaveLength(1);
  fireEvent.click(unfinished.getByRole('link', { name: /Half a class/ }));
  expect(await screen.findByLabelText('Name')).toHaveValue('Half a class');
  await type('What it says', 'Done now.');
  await tap('Save');
  await tap('Use d6');
  await tap('Save');
  await screen.findByRole('heading', { name: 'Half a class' });
  expect(last(server).draft).toBe(false);
});

// Two shapes that were saved before anything was asked for.
it.each([
  entry('custom:odd-class', 'Odd class', { kind: 'class', text: 'asdasdas', tags: ['ancestry'] }),
  entry('custom:odd-weapon', 'Odd weapon', { kind: 'weapon', text: 'Old', tags: ['ranged', 'rare'], languages: { fixed: [], common: 0, rare: 0, choose: { count: 1, from: ['s:common'] } }, spellcasting: { ability: 'int', list: 'wizard', known: { 1: { 1: 2 } } } }),
])('opens and saves $name with nothing lost, though it lacks what is asked today', async (old) => {
  const server = fakeServer({ content: world, mine: [old] });
  location.hash = `#/edit/${encodeURIComponent(old.id)}`;
  render(<App />);
  await type('Name', 'Renamed');
  await tap('Save');
  await screen.findByRole('heading', { name: 'Renamed' });
  expect(server.entries.get(old.id)!.content).toEqual({ ...old, source: 'custom', name: 'Renamed' });
});
