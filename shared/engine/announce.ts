// What the player reads aloud, or sees, for each change. Short plain sentences.
import type { Ability, Duration, Effect } from '../content';
import { ABILITY_NAMES } from './actions/check';
import type { Mutation } from './actions/types';

type Names = { caster: string; target: string; source: string };

const signed = (v: number | string) => (String(v).startsWith('-') ? String(v) : `+${v}`);

function change(noun: string, { op, value }: Effect): string | undefined {
  if (typeof value === 'boolean') return undefined;
  if (op === 'add') return `${signed(value)} ${noun}`;
  if (op === 'multiply') return `${noun} ×${value}`;
  return op === 'override' ? `${noun} becomes ${value}` : `${noun} is at most ${value}`;
}

const TO_HIT: Record<string, string> = { attack: 'to hit', melee: 'to hit in melee', ranged: 'to hit at range', spell: 'to cast spells', ability: 'on class abilities' };
const DAMAGE: Record<string, string> = { attack: 'damage', melee: 'melee damage', ranged: 'ranged damage', spell: 'spell damage' };
const ROLLS: Record<string, string> = { attack: 'attacks', melee: 'melee attacks', ranged: 'ranged attacks', spell: 'spellcasting', ability: 'class abilities' };

function rollWords(kind: string, what: string, which: string | undefined, e: Effect): string | undefined {
  const { op, value } = e;
  const checks = `${ABILITY_NAMES[which as Ability] ?? 'ability'} checks`;
  const number = typeof value === 'number' ? value : Number(value);
  // Only one weapon, kind of weapon or spell.
  const only = kind === 'stat' || !which || which === 'all' || which === 'this' ? '' : ` with ${which.replaceAll('-', ' ')}`;
  const words = (): string | undefined => {
    switch (what) {
      case 'bonus': return change(kind === 'stat' ? `on ${checks}` : TO_HIT[kind]!, e);
      case 'advantage': return op === 'add' && number ? `${number > 0 ? 'advantage' : 'disadvantage'} on ${kind === 'stat' ? checks : ROLLS[kind]}` : undefined;
      case 'damage': return DAMAGE[kind] && change(DAMAGE[kind], e);
      case 'extra-damage-die': return op !== 'add' ? undefined : number ? `${signed(number)} damage ${number === 1 ? 'die' : 'dice'}` : `${signed(String(value))} damage`;
      case 'upgrade-damage-die': return op === 'add' && number > 0 ? `a bigger damage die (${number} ${number === 1 ? 'step' : 'steps'})` : undefined;
      case 'critical-success': return op === 'override' ? `critical hits on ${value} or higher` : undefined;
      case 'critical-failure': return op === 'override' ? `critical failures on ${value} or lower` : undefined;
      case 'critical-multiplier': return op === 'override' ? `critical hits roll ${value} times the dice` : undefined;
      default: return undefined;
    }
  };
  const said = words();
  return said && said + only;
}

function words(e: Effect): string | undefined {
  const ability = /^abilities\.(\w+)\.value$/.exec(e.key)?.[1];
  const roll = /^roll\.(attack|melee|ranged|spell|stat|ability)\.([\w-]+)(?:\.([\w-]+))?$/.exec(e.key);
  const said = ability ? change(ABILITY_NAMES[ability as Ability] ?? ability, e)
    : roll ? rollWords(roll[1]!, roll[2]!, roll[3], e)
    : e.key.startsWith('attributes.ac') ? change('AC', e)
    : e.key.startsWith('attributes.hp.max') ? change('maximum HP', e)
    : e.key.startsWith('slots') ? change('gear slots', e)
    : undefined;
  return said && e.when ? `${said} (${e.when})` : said;
}

function howLong({ type, value }: Duration, caster: string): string {
  switch (type) {
    case 'instant': return '';
    case 'focus': return caster === 'you' ? ' while you keep focus' : ` while ${caster} keeps focus`;
    case 'permanent': return ' for good';
    case 'unlimited': return ' with no time limit';
    case 'unstated': return ' until somebody ends it';
    default: return value === undefined ? ` for some ${type}` : ` for ${value} ${Number(value) === 1 ? type.slice(0, -1) : type}`;
  }
}

/** One sentence for a change. `names.source` is the spell, ability or item it comes from. */
export function announce(m: Mutation, names: Names): string {
  const { caster, target, source } = names;
  const self = caster === target;
  const tell = (text: string) => (self ? text[0]!.toUpperCase() + text.slice(1) : `Tell ${target}: ${text}`);
  switch (m.type) {
    case 'damage': return tell(`you take ${m.amount} damage.`);
    case 'heal': return tell(`you heal ${m.amount} HP.`);
    case 'end-effect': return tell(`${source} has ended.`);
    case 'apply-effect': {
      const list = [...new Set(m.effects.map((e) => words(e) ?? source))];
      const what = (list.length ? list : [source]).join(', ');
      const long = howLong(m.duration, self ? 'you' : caster);
      // Only a name is not a sentence yet.
      if (what === source) return tell(`${source} ${long ? `lasts${long}` : 'works'}.`);
      const text = `${what}${long}.`;
      if (!self) return tell(text);
      return /^([+-]|(dis)?advantage)/.test(what) ? `You get ${text}` : `For you: ${text}`;
    }
    case 'lose-spell': return `You lose ${source} for now.`;
    case 'restore-spell': return `You get ${source} back.`;
    case 'spend-use': return `You spend one use of ${source}.`;
    case 'consume-item': return `You use up ${m.quantity ?? 1} ${source}.`;
    case 'break-item': return `${source} breaks.`;
    case 'spend-luck': return 'You spend a luck token.';
    case 'learn-spell': return `You learn ${source}.`;
  }
}
