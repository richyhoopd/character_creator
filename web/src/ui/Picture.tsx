import { useState } from 'react';
import { kindPicture, pictureFor, pictureUrl, type PictureOf } from '../pictures/pictures';

export type PictureSize = 48 | 64 | 96 | 'card' | 'hero';
/** The shape kept free before a file arrives. The css sets the size on screen. */
const PIXELS = { card: 256, hero: 512 };

/**
 * The picture of an entry. It says nothing to a screen reader: its name is always beside it.
 * An icon sits on a ground; an illustration fills its square.
 */
export function Picture({ of, size }: { of: PictureOf; size: PictureSize }) {
  const wanted = pictureFor(of);
  const spare = kindPicture(of.kind);
  // The files that did not load. A new picture gets its own try, and the spare is tried once.
  const [broken, setBroken] = useState<string[]>([]);
  const id = [wanted, spare].find((x) => !broken.includes(x));
  const look = `picture picture-${size}`;
  if (id === undefined) return <span className={look} aria-hidden />;
  const pixels = typeof size === 'number' ? size : PIXELS[size];
  return (
    <img className={id.startsWith('art/') ? look : `${look} picture-icon`} src={pictureUrl(id)} alt="" loading="lazy" decoding="async"
      width={pixels} height={pixels} onError={() => setBroken((old) => [...old, id])} />
  );
}
