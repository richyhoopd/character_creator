import { SEE_BOOK, type Content, type Grant } from '../../../shared/content';
import type { FieldProblem } from './problems';
import type { Block, Draft } from '../library/merge';
import { diceProblem } from './values';

// ---- Kept on this device until it is saved ----

const slot = (account: string, of: string) => `table-companion:draft:${account}:${of}`;

export function readDraft(account: string, of: string): Draft | null {
  try {
    const stored = JSON.parse(localStorage.getItem(slot(account, of)) ?? 'null') as Draft | null;
    return stored && typeof stored.name === 'string' && Array.isArray(stored.tags) ? stored : null;
  } catch {
    return null;
  }
}

/** Storage may be full or switched off: the form still works, only without this safety net. */
/** What the entry was like when the unsaved changes were begun, to tell if it was saved elsewhere since. */
export const readBasis = (account: string, of: string): string | null => { try { return localStorage.getItem(`${slot(account, of)}|basis`); } catch { return null; } };
export function keepBasis(account: string, of: string, basis: string | null): void {
  try {
    if (basis) localStorage.setItem(`${slot(account, of)}|basis`, basis);
    else localStorage.removeItem(`${slot(account, of)}|basis`);
  } catch { /* Without storage there is nothing to compare. */ }
}

export function keepDraft(account: string, of: string, draft: Draft | null): void {
  try {
    if (draft) localStorage.setItem(slot(account, of), JSON.stringify(draft));
    else localStorage.removeItem(slot(account, of));
  } catch { /* nothing to do about it */ }
}

/** New things are kept as `copy:<what it was copied from>#<token>` or `new:<kind>#<token>`; the first ones had no token. */
const NEW = /^(copy|new):(.+?)(?:#([a-z0-9]+-[a-z0-9]+))?$/;
export type NewSlot = { from?: string; kind?: string; token: string };
export function slotParts(of: string): NewSlot | null {
  const [, how, what, token = ''] = of.match(NEW) ?? [];
  return how ? { [how === 'copy' ? 'from' : 'kind']: what, token } : null;
}

/** A place of its own for each new thing, so beginning one never opens or replaces another. */
export const newSlot = (start: { from: string } | { kind: string }): string =>
  `${'from' in start ? `copy:${start.from}` : `new:${start.kind}`}#${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10) || '0'}`;

/** Every new thing of this kind that was never saved, the latest first. */
export function unsaved(account: string, kind: string): { of: string; draft: Draft }[] {
  const start = slot(account, '');
  let keys: string[] = [];
  try { keys = Object.keys(localStorage).filter((k) => k.startsWith(start) && !k.endsWith('|basis')); } catch { /* Nothing is kept without storage. */ }
  return keys.map((k) => k.slice(start.length))
    .flatMap((of) => { const at = slotParts(of), draft = at && readDraft(account, of); return draft?.kind === kind ? [{ of, draft, token: at!.token }] : []; })
    .sort((a, b) => (a.token < b.token ? 1 : -1));
}

// ---- Starting values ----

/** What an entry of each type usually has, the most usual first. */
export const USUAL: Record<string, Block[]> = {
  class: ['hitDie', 'proficiency', 'grants', 'spellcasting', 'languages', 'titles'],
  ancestry: ['grants', 'languages', 'effects'],
  background: ['grants'], talent: ['effects', 'grants'], 'class-ability': ['action', 'effects', 'grants'],
  spell: ['spell'], weapon: ['item', 'effects'], armor: ['item', 'effects'], gear: ['item', 'effects'],
  patron: ['grants', 'table'], condition: ['effects'], 'spell-effect': ['effects'], effect: ['effects'], table: ['table'],
};
/** Without these the type makes no sense, so they are open from the start. */
export const ALWAYS: Record<string, Block> = { spell: 'spell', weapon: 'item', armor: 'item', gear: 'item', table: 'table' };

export function startBlock(block: Block, kind: string, spellList = ''): NonNullable<Content[Block]> {
  switch (block) {
    case 'grants': case 'effects': case 'titles': return [];
    case 'hitDie': return '';
    case 'proficiency': return { armor: [], weapons: [], shields: false };
    case 'languages': return { fixed: [], common: 0, rare: 0 };
    case 'spellcasting': return { ability: 'int', list: spellList, known: { 1: { 1: 1 } } };
    case 'item': return {
      costCp: 0, slots: { used: 1, perSlot: 1, freeCarry: 0 }, properties: [],
      ...(kind === 'weapon' && { weapon: startWeapon }), ...(kind === 'armor' && { armor: startArmor }),
    };
    case 'spell': return { tier: 1, lists: spellList ? [spellList] : [], range: 'near', duration: { type: 'instant' }, target: 'one', outcome: 'none' };
    case 'action': return { loseOnFailure: false };
    case 'table': return { formula: '', rows: [] };
  }
}
export const startWeapon = { melee: true, ranged: false, range: 'close' as const, oneHanded: 'd6' };
export const startArmor = { base: 11, ability: 'dex' as const, modifier: 0, shield: false };

export function startDraft(kind = 'talent'): Draft {
  const always = ALWAYS[kind];
  return { name: '', kind, text: '', tags: [], ...(always && { [always]: startBlock(always, kind) }) };
}

/** Our notice that the book knows more is not something the player wrote, so a copy starts without it. */
export const draftOf = ({ id: _, source: __, ...draft }: Content): Draft => ({ ...draft, text: draft.text === SEE_BOOK ? '' : draft.text });

// ---- Before it is sent ----

/** Empty lists say nothing: an entry without them is the same one, and can still be a language. */
export function tidy(draft: Draft): Draft {
  const out: Draft = { ...draft, name: draft.name.trim(), text: draft.text.trim() };
  for (const list of ['grants', 'effects', 'titles'] as const) if (!out[list]?.length) delete out[list];
  return out;
}

/** What can be seen to be missing without asking the server. */
export function missing(draft: Draft): FieldProblem[] {
  const out: FieldProblem[] = [];
  const need = (bad: boolean, path: string, message: string) => { if (bad) out.push({ path, message }); };
  need(!draft.name.trim(), 'name', 'Give it a name');
  const roll = (text: string | undefined, path: string) => { const bad = text ? diceProblem(text) : undefined; need(!!bad, path, bad ?? ''); };
  need(draft.hitDie === '', 'hitDie', 'Pick a die');
  roll(draft.hitDie, 'hitDie');
  roll(draft.table?.formula, 'table');
  roll(draft.item?.weapon?.oneHanded, 'item');
  roll(draft.item?.weapon?.twoHanded, 'item');
  const lasts = draft.spell?.duration.value;
  need(typeof lasts === 'string' && !!diceProblem(lasts), 'spell', 'Write dice such as 2d6 for how long it lasts, or use a number');
  need(draft.spell?.range === '', 'spell', 'Say how far it reaches');
  need(draft.spellcasting?.list === '', 'spellcasting', 'Pick the list it learns from');
  need(draft.table?.formula === '', 'table', 'Pick what to roll');
  need(draft.item?.weapon?.oneHanded === undefined && draft.item?.weapon?.twoHanded === undefined && !!draft.item?.weapon, 'item', 'Pick the damage in one hand, in two, or both');
  const pick = draft.languages?.choose;
  need(!!pick && pick.count > pick.from.length, 'languages', 'Add more languages to pick from, or let them pick fewer');
  return out;
}

/** Choices on characters are kept by the place of each thing in this list. Adding at the end leaves them alone. */
export const movesChoices = (saved: Grant[] | undefined, now: Grant[] | undefined): boolean =>
  (saved ?? []).some((g, i) => JSON.stringify(g) !== JSON.stringify(now?.[i]));
