// What a change does to the people at the table, and who hears about it. Works on a `Table` in memory: nothing here
// touches the database, so a refusal halfway leaves no trace.
import { randomUUID } from 'node:crypto';
import type { Duration } from '../../shared/content';
import { announce } from '../../shared/engine/announce';
import { NotUsable, type ActionRequest, type Mutation, type SessionState, type TargetRef } from '../../shared/engine/actions/types';
import type { CharacterData } from '../../shared/engine/build';
import type { Notice } from '../../shared/protocol';
import { ApiError } from '../errors';
import { isPlayer, sheetOf, type Person, type Player, type Running, type Table } from './store';

/** A notice and the participant it is for. */
export type Delivery = Notice & { to: string };

const plain = (name: string) => name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
/** Names are told apart the way people hear them, so "Ana" and "ana " are one name. */
export const sameName = (a: string, b: string) => plain(a) === plain(b);

/** The spell of '<spellId>' or '<itemId>:<spellId>'. */
export const spellIn = (ref: string) => ref.replace(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}:/i, '');

// A turn of exploration is 10 minutes: vendor/foundryvtt-shadowdark/system/src/config.mjs, `turns: 600`.
const SECONDS: Partial<Record<Duration['type'], number>> = { turns: 600, minutes: 60, hours: 3600, days: 86_400 };

/** Rounds are counted at the caster's turns and time by the clock. Anything else stays until somebody ends it. */
function lasting({ type, value }: Duration, now: number): Pick<Running, 'roundsLeft' | 'expiresAt' | 'focus'> {
  const amount = Number(value);
  const seconds = SECONDS[type];
  return {
    roundsLeft: type === 'rounds' && amount >= 0 ? Math.max(1, Math.round(amount)) : null,
    expiresAt: seconds && amount >= 0 ? new Date(now + amount * seconds * 1000) : null,
    focus: type === 'focus',
  };
}

export class Changes {
  readonly notices: Delivery[] = [];
  /** The same things, for the log. */
  readonly lines: string[] = [];

  /** `actorId`: who set this off. Nobody when it was the clock. */
  constructor(
    readonly table: Table, private readonly now: number, private readonly isConnected: (participantId: string) => boolean,
    private readonly actorId?: string,
  ) {}

  person(id: string | null): Person | undefined {
    return this.table.people.find((p) => p.id === id);
  }
  /** Read it again after every change: it is the person as they are now. */
  player(id: string): Player {
    const person = this.person(id);
    if (!isPlayer(person)) throw new ApiError(403, 'FORBIDDEN', 'That is not a player of this session');
    return person;
  }
  private set(id: string, change: { state?: Partial<SessionState>; character?: Partial<CharacterData> }) {
    this.table.people = this.table.people.map((p) => (p.id !== id || !isPlayer(p) ? p : {
      ...p,
      ...(change.state && { state: { ...p.state, ...change.state } }),
      ...(change.character && { character: { ...p.character, ...change.character } }),
    }));
  }
  setState = (id: string, state: Partial<SessionState>) => this.set(id, { state });
  setCharacter = (id: string, character: Partial<CharacterData>) => this.set(id, { character });

  // ---- Telling ----

  private notify(to: string | undefined, kind: Notice['kind'], text: string) {
    if (to) this.notices.push({ to, kind, text });
  }

  /** The caster reads things aloud. If their phone is away, whoever did this does, or else anybody who is there. */
  private teller(casterId: string): string {
    if (this.isConnected(casterId)) return casterId;
    return this.actorId ?? this.table.people.find((p) => this.isConnected(p.id))?.id ?? casterId;
  }

  private tell(m: Mutation, source: string, target: { id: string | null; name: string }, casterId: string) {
    const caster = this.person(casterId)!;
    const sentence = announce(m, { caster: caster.name, target: target.name, source });
    if (target.id === casterId) {
      this.lines.push(sentence);
      return this.notify(casterId, 'applied', sentence);
    }
    const what = sentence.slice(`Tell ${target.name}: `.length);
    this.lines.push(`${target.name}: ${what}`);
    const teller = this.teller(casterId);
    const person = this.person(target.id);
    if (!person?.accountId) return this.notify(teller, 'say', sentence);
    this.notify(person.id, 'received', m.type === 'end-effect' ? what : `${caster.name} used ${source} on you: ${what}`);
    if (teller === person.id) return undefined;
    this.notify(teller, 'applied', `Applied to ${person.name}: ${what}`);
    if (!this.isConnected(person.id)) this.notify(teller, 'say', sentence);
  }

  private nameOf = (contentId: string) => this.table.lookup.get(contentId)?.name ?? contentId;

  /** What the player used, in words. */
  private sourceOf({ type, subject }: ActionRequest, by: Player): string {
    if (type === 'spell' || type === 'focus') return this.nameOf(spellIn(subject));
    if (type === 'ability') return this.nameOf(subject);
    const item = by.character.inventory.find((i) => i.id === subject.split(':')[0]);
    return item ? this.nameOf(item.contentId) : 'this';
  }

  // ---- Hit points ----

  /** Between 0 and the maximum. 0 is down, and more than 0 is up again. Somebody who died stays so. */
  setHp(id: string, hp: number) {
    const { state } = this.player(id);
    if (state.status === 'died') return;
    const next = Math.max(0, Math.min(hp, sheetOf(this.table, this.player(id)).hpMax.value));
    if (next === 0) return this.fall(id, 'down');
    if (next !== state.hp || state.status !== 'up') this.setState(id, { hp: next, status: 'up' });
  }

  /** Nobody down or dead keeps focus or finishes what they were doing. */
  fall(id: string, status: 'down' | 'died') {
    const { state } = this.player(id);
    if (state.hp === 0 && state.status === status) return;
    this.setState(id, { hp: 0, status });
    this.lines.push(`${this.player(id).name} ${status === 'down' ? 'is down' : 'has died'}.`);
    this.table.pending = this.table.pending.filter((p) => p.participantId !== id);
    this.end((row) => row.casterId === id && row.focus);
  }

  // ---- Effects ----

  /** Ends the running effects that `which` picks, and tells everybody who had one. */
  end(which: (row: Running) => boolean) {
    const ended = this.table.effects.filter(which);
    if (!ended.length) return;
    this.table.effects = this.table.effects.filter((row) => !ended.includes(row));
    for (const { sourceContentId: sourceId, targetId, targetName, casterId } of ended) {
      this.tell({ type: 'end-effect', sourceId }, this.nameOf(sourceId), { id: targetId, name: targetName }, casterId);
    }
    this.settle(ended);
  }

  /** After effects came or went: a lower maximum lowers HP, and a focus check goes when its spell does. */
  private settle(rows: Running[]) {
    this.table.pending = this.table.pending.filter(({ participantId, state: { action: { request } } }) =>
      request.type !== 'focus' || this.hasFocus(participantId, spellIn(request.subject)));
    for (const id of new Set(rows.map((row) => row.targetId))) {
      const person = this.person(id);
      if (isPlayer(person) && person.state.status === 'up') this.setHp(person.id, person.state.hp);
    }
  }

  hasFocus = (casterId: string, spellId: string) =>
    this.table.effects.some((row) => row.focus && row.casterId === casterId && row.sourceContentId === spellId);

  private start({ target, sourceId, effects, duration }: Extract<Mutation, { type: 'apply-effect' }>, casterId: string) {
    const { id: targetId, name: targetName } = this.targeted(target);
    // The same spell on the same target starts again. It never adds up.
    const old = this.table.effects.find((row) => row.sourceContentId === sourceId
      && (targetId ? row.targetId === targetId : row.targetId === null && sameName(row.targetName, targetName)));
    const row: Running = {
      id: old?.id ?? randomUUID(), sessionId: this.table.session.id, targetId, targetName, casterId, sourceContentId: sourceId, effects,
      ...lasting(duration, this.now),
    };
    this.table.effects = [...this.table.effects.filter((r) => r !== old), row];
    this.settle([row]);
  }

  /** The caster's turn is over: one round less on everything they have running. */
  countRound(casterId: string) {
    this.table.effects = this.table.effects.map((row) =>
      (row.casterId === casterId && row.roundsLeft !== null ? { ...row, roundsLeft: row.roundsLeft - 1 } : row));
    this.end((row) => row.roundsLeft !== null && row.roundsLeft <= 0);
  }

  /** Ends what the clock has ended: effects, and lights that have burned up. */
  expire() {
    this.end((row) => row.expiresAt !== null && row.expiresAt.getTime() <= this.now);
    for (const { id, name, state } of this.table.people.filter(isPlayer)) {
      const out = state.lights.filter((light) => Date.parse(light.endsAt) <= this.now);
      if (!out.length) continue;
      this.setState(id, { lights: state.lights.filter((light) => !out.includes(light)) });
      for (const { label } of out) {
        this.lines.push(`${name}'s ${label} has gone out.`);
        this.notify(id, 'applied', `Your ${label} has gone out.`);
      }
    }
  }

  // ---- What an action decided ----

  private targeted(target: TargetRef): { id: string | null; name: string } {
    if ('other' in target) return { id: null, name: target.other };
    const person = this.person(target.participantId);
    if (!person) throw new ApiError(403, 'FORBIDDEN', 'That is not somebody in this session');
    return person;
  }

  /** `request` is what the player did, for changes that do not say where they come from. */
  apply(mutations: Mutation[], casterId: string, request: ActionRequest | undefined) {
    // Looked up first: the item can be used up by one of the changes.
    const source = request ? this.sourceOf(request, this.player(casterId)) : 'this';
    for (const m of mutations) this.applyOne(m, casterId, source);
  }

  private applyOne(m: Mutation, casterId: string, source: string) {
    const me = this.player(casterId);
    const { state, character } = me;
    const mine = (text: string) => { this.lines.push(text); this.notify(casterId, 'applied', text); };
    const say = (name: string) => mine(announce(m, { caster: me.name, target: me.name, source: name }));
    switch (m.type) {
      case 'damage': case 'heal': case 'apply-effect': {
        const target = this.targeted(m.target);
        const person = this.person(target.id);
        if (isPlayer(person) && person.state.status === 'died') return mine(`${person.name} has died: nothing happens to them.`);
        this.tell(m, m.type === 'apply-effect' ? this.nameOf(m.sourceId) : source, target, casterId);
        if (m.type === 'apply-effect') return this.start(m, casterId);
        // Nobody keeps count of the HP of people without a phone here.
        if (isPlayer(person)) this.setHp(person.id, person.state.hp + (m.type === 'heal' ? m.amount : -m.amount));
        return;
      }
      case 'end-effect':
        return this.end((row) => row.casterId === casterId && row.sourceContentId === m.sourceId);
      case 'lose-spell':
        this.setState(casterId, { lostSpells: [...new Set([...state.lostSpells, m.ref])] });
        return say(this.nameOf(spellIn(m.ref)));
      case 'restore-spell':
        this.setState(casterId, { lostSpells: state.lostSpells.filter((ref) => ref !== m.ref) });
        return say(this.nameOf(spellIn(m.ref)));
      case 'spend-use':
        return this.setState(casterId, { uses: { ...state.uses, [m.ref]: (state.uses[m.ref] ?? 0) + 1 } });
      case 'spend-luck':
        if (state.luck < 1) throw new NotUsable('You have no luck tokens left.');
        return this.setState(casterId, { luck: state.luck - 1 });
      case 'consume-item':
        return this.useUp(casterId, m.itemId, m.quantity ?? 1);
      case 'break-item': {
        const item = character.inventory.find((i) => i.id === m.itemId);
        if (!item) return;
        this.setCharacter(casterId, { inventory: character.inventory.map((i) => (i === item ? { ...i, broken: true } : i)) });
        return say(this.nameOf(item.contentId));
      }
      case 'learn-spell':
        return this.setCharacter(casterId, { extraSpells: [...new Set([...character.extraSpells, m.spellId])] });
    }
  }

  useUp(id: string, itemId: string, quantity: number) {
    const { inventory } = this.player(id).character;
    const item = inventory.find((i) => i.id === itemId);
    if (!item || item.quantity < quantity) throw new NotUsable('You have none left.');
    this.setCharacter(id, {
      inventory: item.quantity === quantity ? inventory.filter((i) => i !== item)
        : inventory.map((i) => (i === item ? { ...i, quantity: i.quantity - quantity } : i)),
    });
  }
}
