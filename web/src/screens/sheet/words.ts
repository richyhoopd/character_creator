import type { Attack } from '../../../../shared/engine/derive';
import { formatDice, rangeName } from '../../library/words';
import { signed } from '../../ui/NumberWithParts';

/** What an attack adds and does, in one line. */
export const hitNote = (a: Attack) => [
  `${signed(a.bonus.value)}, ${formatDice(a.damage.dice, a.damage.bonus.value)} damage`,
  rangeName(a.range).toLowerCase(),
  a.hands === 2 && 'two hands',
].filter(Boolean).join(', ');
