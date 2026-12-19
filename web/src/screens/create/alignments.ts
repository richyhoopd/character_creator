import { capital } from '../../library/words';
import { SCREEN_PICTURES } from '../../pictures/pictures';

const MEANS = {
  lawful: 'Keeps order and helps others',
  neutral: 'Takes no side',
  chaotic: 'Puts their own wishes first',
};

/** The three sides a hero can take, with a picture each. */
export const ALIGNMENTS = (['lawful', 'neutral', 'chaotic'] as const)
  .map((value) => ({ value, label: capital(value), note: MEANS[value], picture: { id: '', kind: 'alignment', picture: SCREEN_PICTURES[value] } }));
