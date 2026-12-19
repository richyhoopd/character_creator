import { useEffect, useState } from 'react';
import type { Content } from '../../../../shared/content';
import type { CharacterData } from '../../../../shared/engine/build';
import { api, messageOf } from '../../api';
import { Button } from '../../ui/Button';
import { Loading, Notice } from '../../ui/feedback';
import { NumberWithParts } from '../../ui/NumberWithParts';
import { Row } from '../../ui/Row';
import { Sheet } from '../../ui/Sheet';
import { PLAIN, preview, type Preview } from '../../library/preview';
import { useLibrary } from '../../library/store';
import { kindName, many } from '../../library/words';

type Who = { id: string; name: string; note: string };
const NOBODY: Who = { id: '', name: 'A plain hero', note: 'Level 1, every ability at 10, nothing on' };

function Result({ result }: { result: Preview }) {
  const { changes, gains, losses, choices, problems } = result;
  const nothing = !changes.length && !gains.length && !losses.length && !choices;
  return (
    <>
      {problems.map((p) => <Notice key={p} kind="error">{p}</Notice>)}
      {nothing && !problems.length && <p>Nothing on the sheet changes. What it says still counts at the table.</p>}
      {changes.length > 0 && (
        <ul className="rows" aria-label="Numbers that change">
          {changes.map((c) => <li key={c.label}><NumberWithParts row label={c.label} num={c.after} before={c.before.value} bonus={c.bonus} /></li>)}
        </ul>
      )}
      {gains.length > 0 && <section className="group"><h3>Gains</h3><ul className="lines">{gains.map((g) => <li key={g}>{g}</li>)}</ul></section>}
      {losses.length > 0 && <section className="group"><h3>Loses</h3><ul className="lines">{losses.map((l) => <li key={l}>{l}</li>)}</ul></section>}
      {choices > 0 && <p>The player would have {many(choices, 'choice')} to make.</p>}
    </>
  );
}

/** What an entry changes on one of my characters. Nothing is saved. */
export function TryOnHero({ content, onGive, onClose }: {
  content: Content;
  /** Gives it for real, to this hero when one is open. */
  onGive?: (heroId?: string) => void;
  onClose: () => void;
}) {
  const library = useLibrary();
  const [people, setPeople] = useState<Who[] | null>(null);
  const [who, setWho] = useState<Who | null>(null);
  const [character, setCharacter] = useState<CharacterData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tries, setTries] = useState(0);

  useEffect(() => {
    let here = true;
    setError(null);
    api.characters.all().then((all) => {
      if (!here) return;
      const found = all.map((c) => ({
        id: c.id, name: c.name,
        note: [`Level ${c.level}`, ...c.sources.filter((s) => ['class', 'ancestry'].includes(s.kind)).map((s) => s.name)].join(', '),
      }));
      setPeople(found);
      if (found.length < 2) setWho((old) => old ?? found[0] ?? NOBODY);
    }, (e) => { if (here) setError(messageOf(e)); });
    return () => { here = false; };
  }, [tries]);

  useEffect(() => {
    if (!who) return;
    if (!who.id) { setCharacter(PLAIN); return; }
    let here = true;
    setCharacter(null);
    setError(null);
    api.characters.get(who.id).then((view) => { if (here) setCharacter(view.character); }, (e) => { if (here) setError(messageOf(e)); });
    return () => { here = false; };
  }, [who, tries]);

  let result: Preview | null = null;
  let broken = false;
  if (character) {
    try { result = preview(character, content, library.lookup); } catch { broken = true; }
  }

  return (
    <Sheet title={who ? `${content.name || `This ${kindName(content.kind).toLowerCase()}`} on ${who.id ? who.name : 'a plain hero'}` : 'Try it on a hero'} onClose={onClose}
      foot={who && people && people.length > 0 && (
        <div className="actions">
          <Button grow onClick={() => { setWho(null); setCharacter(null); }}>Try another hero</Button>
          {onGive && <Button look="main" grow onClick={() => onGive(who.id || undefined)}>{who.id ? `Give it to ${who.name}` : 'Give to a hero'}</Button>}
        </div>
      )}>
      {error ? <Notice kind="error" actions={<Button onClick={() => setTries(tries + 1)}>Try again</Button>}>{error}</Notice>
        : !people || (who && !character) ? <Loading what="your heroes" />
          : !who ? (
            <ul className="rows">
              {[...people, NOBODY].map((p) => <li key={p.id}><Row title={p.name} note={p.note} onClick={() => setWho(p)} /></li>)}
            </ul>
          ) : (
            <>
              {result?.how && <p>{result.how}.</p>}
              {broken ? <Notice kind="error">This cannot be worked out on {who.id ? who.name : 'a plain hero'}. Try another hero.</Notice> : <Result result={result!} />}
              <p className="quiet">{onGive ? 'Only a preview: the hero does not have it yet.' : 'Only a preview: nothing is saved on the hero.'}</p>
            </>
          )}
    </Sheet>
  );
}
