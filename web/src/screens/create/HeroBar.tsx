import { ABILITIES } from '../../../../shared/engine/build';
import type { Ability } from '../../../../shared/content';
import type { CharacterView } from '../../../../shared/protocol';
import { ABILITY } from '../../library/words';
import { useLibrary } from '../../library/store';
import { signed } from '../../ui/NumberWithParts';
import { Picture } from '../../ui/Picture';
import { originOf } from './draft';

export type BarPart = 'name' | 'hp' | 'ac' | Ability;

/** With `hp`, the points they have now, it is a hero in a game: to read, so the name does not open.
 * Who the hero is and the numbers everyone asks for. Each one opens what it is made of. It stays in sight while the page scrolls. */
export function HeroBar({ hero: { character: c, sheet, pending }, hp, onPart }: { hero: CharacterView; hp?: number; onPart: (part: BarPart) => void }) {
  const { lookup } = useLibrary();
  const ancestry = originOf(c, 'ancestry', lookup);
  const charClass = originOf(c, 'class', lookup);
  const rolled = !!charClass && !pending.some((p) => p.kind === 'hp');
  // Before the first level the class only says "level 0", and the level is said anyway.
  const who = [ancestry?.name, c.level > 0 && charClass?.name].filter(Boolean).join(' ');
  return (
    <section className="hero-bar" aria-label={c.name}>
      <div className="hero-who">
        <Picture of={ancestry ?? { id: '', kind: 'ancestry' }} size={96} />
        <div className="hero-words">
          {hp === undefined
            ? <button type="button" className="hero-name" aria-label={`Name ${c.name}`} onClick={() => onPart('name')}><span>{c.name}</span></button>
            : <h2 className="hero-name hero-name-read"><span>{c.name}</span></h2>}
          <p className="quiet hero-kin">{who ? `${who}, level\u00a0${c.level}` : `Level ${c.level}`}</p>
        </div>
        {charClass && c.level > 0 && <Picture of={charClass} size={48} />}
      </div>
      <div className="hero-numbers">
        <button type="button" className="number" aria-label={hp !== undefined ? `Hit points ${hp} of ${sheet.hpMax.value}` : rolled ? `Hit points ${sheet.hpMax.value}` : 'Hit points, not rolled yet'} onClick={() => onPart('hp')}>
          <span className="number-value">{hp !== undefined ? <>{hp}<small>/{sheet.hpMax.value}</small></> : rolled ? sheet.hpMax.value : '–'}</span><span className="number-label">Hit points</span>
        </button>
        <button type="button" className="number" aria-label={`Armor class ${sheet.ac.value}`} onClick={() => onPart('ac')}>
          <span className="number-value">{sheet.ac.value}</span><span className="number-label">Armor</span>
        </button>
      </div>
      <div className="hero-abilities">
        {ABILITIES.map((a) => (
          <button key={a} type="button" className="number" aria-label={`${ABILITY[a]} ${sheet.abilities[a].value}, ${signed(sheet.abilities[a].mod)}`} onClick={() => onPart(a)}>
            <span className="number-value">{signed(sheet.abilities[a].mod)}</span>
            <span className="number-label">{a.toUpperCase()} {sheet.abilities[a].value}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
