import { capital } from '../../library/words';
import { SCREEN_PICTURES } from '../../pictures/pictures';

/** The three sides a hero can take, with a picture each. */
export const ALIGNMENTS = (['lawful', 'neutral', 'chaotic'] as const)
  .map((value) => ({ value, label: capital(value), picture: { id: '', kind: 'alignment', picture: SCREEN_PICTURES[value] } }));
