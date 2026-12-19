import { KINDS, kindName } from '../../library/words';
import { kindPicture } from '../../pictures/pictures';
import { Picture } from '../../ui/Picture';
import { Screen } from '../../ui/Screen';

/** The most wanted first; every other kind follows. */
const FIRST = ['weapon', 'armor', 'gear', 'spell', 'talent', 'ancestry', 'class', 'background'];
const kinds = [...FIRST, ...KINDS.filter((k) => !FIRST.includes(k))];

export function KindStep({ onPick, back, onBack }: { onPick: (kind: string) => void; back?: string; onBack?: () => void }) {
  return (
    <Screen title="What do you want to make?" back={back} onBack={onBack} top={!!onBack}>
      <ul className="cards">
        {kinds.map((kind) => (
          <li key={kind}>
            <button type="button" className="card" onClick={() => onPick(kind)}>
              <Picture of={{ id: '', kind, picture: kindPicture(kind) }} size="card" />
              <b>{kindName(kind)}</b>
            </button>
          </li>
        ))}
      </ul>
    </Screen>
  );
}
