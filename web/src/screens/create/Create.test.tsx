import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import { App } from '../../App';
import { CREATION } from '../../test/heroes';
import { fakeServer, person } from '../../test/server';
import type { CharacterData } from '../../../../shared/engine/build';

const user = {
  click: async (e: HTMLElement) => { fireEvent.click(e); },
  type: async (e: HTMLElement, value: string) => { fireEvent.change(e, { target: { value } }); },
};
const button = (name: string | RegExp) => screen.findByRole('button', { name });
const tap = async (name: string | RegExp) => user.click(await button(name));
const heading = (name: string | RegExp) => screen.findByRole('heading', { level: 1, name });
const sheet = () => within(screen.getByRole('dialog'));
const at = (step: string) => waitFor(() => expect(location.hash).toBe(`#/characters/new/${step}`));

const blank = (over: Partial<CharacterData> = {}) => person('New hero', { alignment: '', hpGains: [], ...over });
const begin = (step: string, over: Partial<CharacterData> = {}, query = '') => {
  const server = fakeServer({ content: CREATION, characters: { new: blank(over) } });
  location.hash = `#/characters/new/${step}${query}`;
  render(<App />);
  return { server, now: () => server.characters.new! };
};
const sent = (server: ReturnType<typeof fakeServer>, method: string) => server.requests.filter((r) => r.startsWith(method));

beforeEach(() => { document.title = ''; });

it('asks one question per screen, in order, up to a finished hero', async () => {
  const { now } = begin('abilities');
  await heading('Abilities');
  await tap('Next');
  await heading('Ancestry');
  expect(screen.queryByRole('button', { name: /^Gate guard/ })).toBeNull();
  await tap(/^Reed elf/);
  await tap('Be a Reed elf');
  await tap(/^Keen eye/);
  await heading('Class');
  await tap(/^Pact keeper/);
  await tap('Be a Pact keeper');
  await tap(/^The Moth/);
  await tap('Roll for me');
  await heading('Background');
  await tap(/^Bell ringer/);
  await tap('Be a Bell ringer');
  await heading('Gear');
  await tap('Take this gear');
  await heading('Name');
  expect(await screen.findByLabelText('Name')).toHaveValue('Wisp');
  await tap(/^Lawful/);
  await tap('Finish');
  await waitFor(() => expect(location.hash).toBe('#/characters/new'));
  expect(now()).toMatchObject({ name: 'Wisp', alignment: 'lawful', sources: ['c:reed', 'c:pact', 'c:past'] });
  expect(now().hpGains).toHaveLength(1);
  expect(now().inventory.length).toBeGreaterThan(0);
});

it('names the steps, and only a finished one can be tapped', async () => {
  begin('class', { sources: ['c:plain'] });
  const steps = within(await screen.findByRole('navigation', { name: 'Steps' }));
  for (const name of ['Abilities', 'Ancestry', 'Class', 'Background', 'Gear', 'Name']) expect(steps.getByText(name)).toBeVisible();
  expect(steps.getByRole('link', { name: 'Class' })).toHaveAttribute('aria-current', 'step');
  expect(steps.queryByRole('link', { name: 'Background' })).toBeNull();
  await user.click(steps.getByRole('link', { name: 'Ancestry' }));
  await heading('Ancestry');
  expect(await screen.findByRole('heading', { name: 'Fen human' })).toBeVisible();
});

it('opens a card in place and saves only with its button', async () => {
  const { now } = begin('ancestry');
  await tap(/^Reed elf/);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByText(/Keen eye/)).toBeVisible();
  expect(now().sources).toEqual([]);
  // Another one can be read without closing this one first.
  await tap(/^Fen human/);
  expect(screen.queryByRole('button', { name: 'Be a Reed elf' })).toBeNull();
  await tap('Be a Fen human');
  await at('class');
  expect(now().sources).toEqual(['c:plain']);
});

it('asks for three spells and a language, and moves on after the last answer', async () => {
  const { now } = begin('class', { sources: ['c:reed'], choices: { 'c:reed/0': ['c:keen'] } });
  await tap(/^Wick mage/);
  await tap('Be a Wick mage');
  for (const spell of ['Ember', 'Frost']) await tap(new RegExp(`^${spell}`));
  expect(await button('Use 2 of 3')).toBeDisabled();
  await tap(/^Hush/);
  await tap('Use 3 of 3');
  await tap(/^Low speech/);
  await tap('Roll for me');
  await at('background');
  expect(Object.values(now().choices)).toContainEqual(['c:spell1', 'c:spell2', 'c:spell4']);
  expect(Object.values(now().choices)).toContainEqual(['c:low']);
});

it('keeps what is picked while another spell is read', async () => {
  begin('class', { sources: ['c:reed'], choices: { 'c:reed/0': ['c:keen'] } });
  await tap(/^Wick mage/);
  await tap('Be a Wick mage');
  await tap(/^Ember/);
  await tap('Read Frost');
  expect(sheet().getByText('Frost happens.')).toBeVisible();
  await tap('Pick it');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(await button('Use 2 of 3')).toBeDisabled();
  expect(await button(/^Ember/)).toHaveAttribute('aria-pressed', 'true');
});

it('asks for the ancestry’s class talent once the class is known', async () => {
  const { now } = begin('class', { sources: ['c:plain'] });
  await tap(/^Gate guard/);
  await tap('Be a Gate guard');
  // One roll from the class, one from the ancestry, then the hit points.
  for (let n = 0; n < 12 && location.hash.endsWith('/class'); n++) await tap('Surprise me');
  await at('background');
  expect(Object.keys(now().choices).filter((p) => p.startsWith('c:plain/')).length).toBeGreaterThan(0);
  expect(now().hpGains).toHaveLength(1);
});

for (const [how, taps] of [['two on one ability', ['Strength', 'Strength']], ['one on each of two', ['Strength', 'Wisdom']]] as const) {
  it(`shares out two points: ${how}`, async () => {
    const { now } = begin('class', { sources: ['c:guard'] });
    for (const die of ['First d6', 'Second d6']) await user.type(await screen.findByLabelText(die), '5');
    await tap('Use it');
    const group = within(await screen.findByRole('group', { name: 'Raise abilities' }));
    for (const ability of taps) await user.click(group.getByRole('button', { name: new RegExp(`^${ability}`) }));
    await waitFor(() => expect(Object.values(now().choices)).toContainEqual(taps.map((a) => a.slice(0, 3).toLowerCase())));
    // What was rolled is told by what it gives.
    expect(screen.queryByText('Choose 1')).toBeNull();
  });
}

it('changing the class keeps what still applies', async () => {
  const { now } = begin('class', { sources: ['c:reed', 'c:pact', 'c:past'], choices: { 'c:reed/0': ['c:keen'], 'c:pact/0': ['c:moth'] }, hpGains: [4], alignment: 'lawful', name: 'Ash' });
  await tap('Change');
  await tap(/^Wick mage/);
  await tap('Be a Wick mage');
  await screen.findByRole('heading', { name: /spells/i });
  expect(now()).toMatchObject({ name: 'Ash', alignment: 'lawful', sources: ['c:reed', 'c:wick', 'c:past'] });
  expect(now().choices['c:reed/0']).toEqual(['c:keen']);
  expect(now().hpGains).toEqual([]);
  expect(screen.queryByText('The Moth')).toBeNull();
});

it('a reload goes on with the question that was open', async () => {
  const server = fakeServer({ content: CREATION, characters: { new: blank() } });
  location.hash = '#/characters/new/ancestry';
  const first = render(<App />);
  await tap(/^Reed elf/);
  await tap('Be a Reed elf');
  await button(/^Keen eye/);
  first.unmount();
  render(<App />);
  await tap(/^Swift foot/);
  await at('class');
  expect(server.characters.new!.choices).toEqual({ 'c:reed/0': ['c:swift'] });
});

it('a retry sends the same thing and applies nothing twice', async () => {
  const { server, now } = begin('ancestry');
  await tap(/^Reed elf/);
  server.unheard = '/api/characters/new';
  await tap('Be a Reed elf');
  await tap('Try again');
  await button(/^Keen eye/);
  expect(now().sources).toEqual(['c:reed']);
  await at('ancestry');
});

it('a tougher hero gets hit points from the same dice', async () => {
  const { now } = begin('class', { sources: ['c:guard'], choices: {} });
  for (const die of ['First d6', 'Second d6']) await user.type(await screen.findByLabelText(die), '5');
  await tap('Use it');
  const group = within(await screen.findByRole('group', { name: 'Raise abilities' }));
  await user.click(group.getByRole('button', { name: /^Strength/ }));
  await user.click(group.getByRole('button', { name: /^Strength/ }));
  await tap('5');
  await waitFor(() => expect(now().hpGains).toEqual([5]));
  await at('background');
  location.hash = '#/characters/new/class';
  await tap(/^Raise abilities/);
  // The same points on CON, from the answer given before.
  await user.click(sheet().getByRole('button', { name: /^Start again/ }));
  await user.click(sheet().getByRole('button', { name: /^Constitution/ }));
  await user.click(sheet().getByRole('button', { name: /^Constitution/ }));
  await waitFor(() => expect(now().hpGains).toEqual([6]));
});

it('asks for one more die when the new choice needs it', async () => {
  const { now } = begin('class', { sources: ['c:reed', 'c:pact'], choices: { 'c:reed/0': ['c:keen'], 'c:pact/0': ['c:moth'] } });
  await tap('2');
  await at('background');
  location.hash = '#/characters/new/ancestry';
  await tap('Change');
  await tap(/^Cellar dwarf/);
  await tap('Be a Cellar dwarf');
  await screen.findByRole('heading', { name: 'Roll one more die' });
  expect(now().hpGains).toEqual([2]);
  await tap('6');
  await waitFor(() => expect(now().hpGains).toEqual([6]));
  await at('background');
});

const GUARD = { sources: ['c:plain', 'c:guard', 'c:past'], hpGains: [6] };

it('starts with a kit, chosen and paid for', async () => {
  const { server, now } = begin('gear', GUARD);
  await tap('Take this gear');
  await at('name');
  const spent = now().inventory.reduce((sum, i) => sum + CREATION.find((c) => c.id === i.contentId)!.item!.costCp * i.quantity, 0);
  const left = now().gp * 100 + now().sp * 10 + now().cp;
  expect((spent + left) % 500).toBe(0);
  expect(spent + left).toBeGreaterThanOrEqual(1000);
  expect(sent(server, 'PATCH')).toHaveLength(1);
});

it('takes the player’s own gold roll', async () => {
  begin('gear', GUARD);
  await tap('Enter my own gold');
  for (const die of ['First d6', 'Second d6']) await user.type(await screen.findByLabelText(die), '6');
  await tap('Use it');
  await screen.findByText(/60 gp/);
});

it('asks what to put away when a shield meets a two-handed weapon', async () => {
  const { now } = begin('gear', GUARD);
  await tap('Enter my own gold');
  for (const die of ['First d6', 'Second d6']) await user.type(await screen.findByLabelText(die), '6');
  await tap('Use it');
  await tap('Change gear');
  expect(screen.getByRole('status', { name: 'Coins and slots' })).toBeVisible();
  for (const remove of screen.queryAllByRole('button', { name: /^Remove / })) await user.click(remove);
  await tap(/^Short blade/);
  await user.click(screen.getByRole('button', { name: 'Armor' }));
  await tap(/^Board shield/);
  await user.click(screen.getByRole('button', { name: 'Weapons' }));
  await tap(/^Great maul/);
  expect(sheet().getByText(/needs both hands/)).toBeVisible();
  await user.click(sheet().getByRole('button', { name: /^Put away/ }));
  await tap('Take this gear');
  await at('name');
  const grips = Object.fromEntries(now().inventory.map((i) => [i.contentId, i.grip]));
  expect(grips).toEqual({ 'c:blade': null, 'c:board': null, 'c:maul': 'two' });
});

it('puts a second shield in the pack when the other hand is full, and asks nothing', async () => {
  const { now } = begin('gear', GUARD);
  await tap('Enter my own gold');
  for (const die of ['First d6', 'Second d6']) await user.type(await screen.findByLabelText(die), '6');
  await tap('Use it');
  await tap('Change gear');
  for (const remove of screen.queryAllByRole('button', { name: /^Remove / })) await user.click(remove);
  await tap(/^Short blade/);
  await user.click(screen.getByRole('button', { name: 'Armor' }));
  // An owned thing is not a button itself: only its Remove is.
  await tap(/^Board shield/);
  await tap(/^Board shield/);
  expect(screen.queryByRole('dialog')).toBeNull();
  await tap('Take this gear');
  await at('name');
  expect(now().inventory.map((i) => i.grip)).toEqual(['one', 'worn', null]);
});

it('keeps changed gear through a reload', async () => {
  fakeServer({ content: CREATION, characters: { new: blank(GUARD) } });
  location.hash = '#/characters/new/gear';
  const first = render(<App />);
  await tap('Change gear');
  await user.click(screen.getByRole('button', { name: 'Gear' }));
  await tap(/^Long rope/);
  const before = screen.getByRole('status', { name: 'Coins and slots' }).textContent;
  first.unmount();
  render(<App />);
  expect((await screen.findByRole('status', { name: 'Coins and slots' })).textContent).toBe(before);
  expect(screen.getByText(/Long rope/)).toBeVisible();
});

it('never takes back what the hero gained after the gear was looked at', async () => {
  const own = (id: string, contentId: string) => ({ id, contentId, quantity: 1, mods: [], grip: null, broken: false, stashed: false });
  const server = fakeServer({ content: CREATION, characters: { new: blank({ ...GUARD, gp: 9, inventory: [own('i1', 'c:blade')] }) } });
  location.hash = '#/characters/new/gear?only=1';
  const first = render(<App />);
  await tap('Armor');
  await tap(/^Board shield/);
  first.unmount();
  const gained = { gp: 109, inventory: [own('i1', 'c:blade'), own('i2', 'c:maul')] };
  Object.assign(server.characters.new!, gained);
  render(<App />);
  await tap('Take this gear');
  await waitFor(() => expect(location.hash).toBe('#/characters/new'));
  expect(server.characters.new).toMatchObject(gained);
});

it('says which gear a new class cannot use, leads back to it, and lets the player keep it', async () => {
  const maul = { id: 'i1', contentId: 'c:maul', quantity: 1, mods: [], grip: 'two' as const, broken: false, stashed: false };
  const { now } = begin('class', { ...GUARD, gp: 9, inventory: [maul] });
  await tap('Change');
  await tap(/^Pact keeper/);
  await tap('Be a Pact keeper');
  await tap(/^The Moth/);
  await tap('Roll for me');
  await at('gear');
  expect(await screen.findByText(/your class cannot use it/)).toBeVisible();
  await tap('Take this gear');
  await at('name');
  expect(now().inventory).toMatchObject([{ contentId: 'c:maul', grip: 'two' }]);
});

it('makes a new entry over the step and selects it', async () => {
  const { now } = begin('background', { sources: ['c:plain', 'c:guard'] });
  await tap(/^Make your own/);
  await tap(/^Start empty/);
  await user.type(await screen.findByLabelText('Name'), 'Eel fisher');
  await user.type(screen.getByLabelText('What it says'), 'You know the river.');
  await tap('Save');
  await at('gear');
  expect(now().sources).toHaveLength(3);
  expect(now().sources[2]).toMatch(/^custom:/);
});

for (const step of ['abilities', 'ancestry', 'class', 'background', 'gear', 'name']) {
  it(`Surprise me works on ${step}`, async () => {
    const { server } = begin(step, step === 'gear' || step === 'name' ? GUARD : {});
    await tap('Surprise me');
    if (step === 'gear') await tap('Take this gear');
    if (step === 'name') await tap('Finish');
    await waitFor(() => expect(sent(server, 'PATCH').length).toBeGreaterThan(0));
  });
}

it('opens only one part from the hero, and comes back to it', async () => {
  const { now } = begin('abilities', { ...GUARD, name: 'Ash', alignment: 'lawful', gp: 5 }, '?only=1');
  await heading('Abilities');
  expect(screen.queryByRole('navigation', { name: 'Steps' })).toBeNull();
  await tap('Enter my own');
  for (let n = 0; n < 2; n++) await user.click(within(screen.getByRole('group', { name: 'Strength' })).getByRole('button', { name: /More/ }));
  await tap('Use these');
  await waitFor(() => expect(location.hash).toBe('#/characters/new'));
  expect(now().abilities.str).toBe(12);
});
