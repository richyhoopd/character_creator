import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { App } from '../App';
import { entry, fakeServer } from '../test/server';

const tap = async (name: string | RegExp) => fireEvent.click(await screen.findByRole('button', { name }));
const type = async (label: string, value: string) => fireEvent.change(await screen.findByLabelText(label), { target: { value } });
const block = (name: string) => within(screen.getByRole('region', { name }));
const pick = async (name: RegExp) => fireEvent.click(await within(await screen.findByRole('dialog')).findByRole('button', { name }));
const addBlock = async (name: RegExp) => { await tap('Add a block'); await pick(name); };

const tough = entry('s:tough', 'Toughness');
const wizard = entry('s:wizard', 'Wizard', { kind: 'class', hitDie: 'd4', grants: [{ ref: 's:tough' }], languages: { fixed: [], common: 2, rare: 2 } });
const fighter = entry('s:fighter', 'Fighter', { kind: 'class', hitDie: 'd8', grants: [{ ref: 's:grit' }] });
const grit = entry('s:grit', 'Grit');
const elf = entry('s:elf', 'Elf', { kind: 'ancestry', grants: [{ ref: 's:tough' }, { ref: 's:grit' }] });
const content = [tough, grit, wizard, fighter, elf];

it('creates a class with a hit die and something it gives, and lists it', async () => {
  const server = fakeServer({ content });
  render(<App />);
  fireEvent.click(await screen.findByRole('link', { name: 'Create' }));
  await type('Name', 'Warden');
  await type('Type', 'class');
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
  location.hash = '#/new';
  render(<App />);
  await tap('Start from something that exists');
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
  await addBlock(/^What it gives/);
  fireEvent.click(block('What it gives').getByRole('button', { name: 'Add' }));
  await pick(/^One thing/);
  await pick(/Old vow/);
  await tap('Save');
  await waitFor(() => expect(block('What it gives').getByRole('alert')).toHaveTextContent('“Blood oath, renewed” grants itself through “Old vow”'));
  expect(screen.getByLabelText('Name')).toHaveValue('Blood oath, renewed');
  expect(screen.getByLabelText('What it says')).toHaveValue('Sworn at night');
  expect(block('What it gives').getByText('Gives Old vow')).toBeInTheDocument();
});

it('brings back what was typed after leaving without saving', async () => {
  fakeServer({ content });
  location.hash = '#/new';
  const first = render(<App />);
  await type('Name', 'Half an idea');
  first.unmount();
  render(<App />);
  expect(await screen.findByLabelText('Name')).toHaveValue('Half an idea');
  await tap('Start over');
  expect(screen.getByLabelText('Name')).toHaveValue('');
});

it('warns that characters lose choices when something saved is removed, and can undo it', async () => {
  fakeServer({ content, mine: [entry('custom:oath', 'Blood oath', { grants: [{ ref: 's:tough' }, { ref: 's:grit' }] })] });
  location.hash = '#/edit/custom%3Aoath';
  render(<App />);
  await tap('Remove: Gives Toughness');
  expect(block('What it gives').getByText(/may have to choose again/)).toBeInTheDocument();
  await tap('Undo');
  const rows = block('What it gives').getAllByRole('listitem');
  expect(rows[0]).toHaveTextContent('Gives Toughness');
  expect(block('What it gives').queryByText(/may have to choose again/)).toBeNull();
});

it('names effects in plain words, with raw keys only under Advanced', async () => {
  const server = fakeServer({ content });
  location.hash = '#/new';
  render(<App />);
  await type('Name', 'Shield of dawn');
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
  location.hash = '#/new';
  render(<App />);
  await type('Name', 'Old Giant');
  await tap('Add a tag');
  await pick(/^common/);
  expect(await screen.findByText(/offered as a common language/)).toBeInTheDocument();
});
