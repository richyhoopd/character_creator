import { useEffect, useState } from 'react';
import { Picture } from '../ui/Picture';
import { Button } from '../ui/Button';
import { Empty, Loading } from '../ui/feedback';
import { Screen } from '../ui/Screen';
import { to } from '../route';

type Credit = { title: string; author: string; year?: string; source: string; licence: string };

const LICENCES: Record<string, string> = {
  'CC BY 3.0': 'https://creativecommons.org/licenses/by/3.0/',
  'CC0 1.0': 'https://creativecommons.org/publicdomain/zero/1.0/',
};

/** Who made the pictures. Open to everyone, so it needs no account and no library. */
export function Credits() {
  const [credits, setCredits] = useState<[string, Credit][] | null>(null);
  const [failed, setFailed] = useState(false);
  const load = () => {
    setFailed(false);
    import('../pictures/credits.json').then((found) => setCredits(Object.entries(found.default)), () => setFailed(true));
  };
  useEffect(load, []);
  return (
    <Screen title="Picture credits" narrow back={to([])}>
      {failed ? <Empty title="The credits did not load" action={<Button look="main" onClick={load}>Try again</Button>} />
        : !credits ? <Loading what="the credits" /> : (
          <>
            <p>Thank you to everyone who shares their pictures. We recoloured the icons and removed their background. The illustrations are old public domain prints, toned to match.</p>
            <ul className="rows">
              {credits.map(([id, c]) => (
                <li key={id} className="credit">
                  <Picture of={{ id: '', kind: '', picture: id }} size={48} />
                  <span className="row-main">
                    <a className="credit-link" href={c.source} target="_blank" rel="noreferrer">{c.title}</a>
                    <span className="row-note">by {c.author}{c.year ? `, ${c.year}` : ''}</span>
                    {LICENCES[c.licence]
                      ? <a className="credit-link credit-licence" href={LICENCES[c.licence]} target="_blank" rel="noreferrer">{c.licence}</a>
                      : <span className="row-note">{c.licence}</span>}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
    </Screen>
  );
}
