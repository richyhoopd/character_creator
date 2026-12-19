import map from './map.json';
import { kindPicture, pictureFor, pictureUrl } from './pictures';

const [mappedId, mappedPicture] = Object.entries(map as Record<string, string>)[0] ?? ['none', 'none'];

describe('pictureFor', () => {
  it('takes the picture the entry names itself first', () => {
    expect(pictureFor({ id: mappedId, kind: 'spell', picture: 'art/mine' })).toBe('art/mine');
  });

  it('then the picture mapped to its id', () => {
    expect(pictureFor({ id: mappedId, kind: 'weapon' })).toBe(mappedPicture);
  });

  it('then the picture for its kind, so a homebrew entry always has one', () => {
    expect(pictureFor({ id: 'homebrew:unknown', kind: 'weapon' })).toBe(kindPicture('weapon'));
    expect(kindPicture('weapon')).not.toBe(kindPicture('spell'));
  });

  it('does not take an id or a kind for something every object has', () => {
    expect(pictureFor({ id: 'constructor', kind: 'weapon' })).toBe(kindPicture('weapon'));
    expect(kindPicture('constructor')).toBe(kindPicture('a kind nobody knows'));
  });

  it('gives an unknown kind a picture too', () => {
    expect(kindPicture('a kind nobody knows')).toMatch(/^icons\/[a-z0-9-]+$/);
  });
});

describe('pictureUrl', () => {
  it('serves icons as svg and illustrations as webp, from this app', () => {
    expect(pictureUrl('icons/crossed-swords')).toBe('/pictures/icons/crossed-swords.svg');
    expect(pictureUrl('art/wizard')).toBe('/pictures/art/wizard.webp');
  });
});
