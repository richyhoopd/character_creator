import { fireEvent, render } from '@testing-library/react';
import { kindPicture, pictureUrl } from '../pictures/pictures';
import { Picture } from './Picture';

const img = (box: HTMLElement) => box.querySelector('img');
const SPELL = pictureUrl(kindPicture('spell'));

describe('Picture', () => {
  it('reserves its space, says nothing, and waits to load', () => {
    const { container } = render(<Picture of={{ id: 'x', kind: 'spell', picture: 'icons/dagger' }} size={48} />);
    expect(img(container)).toHaveAttribute('alt', '');
    expect(img(container)).toHaveAttribute('loading', 'lazy');
    expect(img(container)).toHaveAttribute('width', '48');
    expect(img(container)).toHaveAttribute('height', '48');
    expect(img(container)).toHaveAttribute('src', '/pictures/icons/dagger.svg');
  });

  it('shows the picture of the kind for an id it does not know', () => {
    const { container } = render(<Picture of={{ id: 'custom:nope', kind: 'spell' }} size={64} />);
    expect(img(container)).toHaveAttribute('src', SPELL);
  });

  it('goes to the picture of the kind when a file is missing, and stops there when that is missing too', () => {
    const { container } = render(<Picture of={{ id: 'x', kind: 'spell', picture: 'icons/nope' }} size={96} />);
    fireEvent.error(img(container)!);
    expect(img(container)).toHaveAttribute('src', SPELL);
    fireEvent.error(img(container)!);
    expect(img(container)).toBeNull();
    expect(container.querySelector('.picture-96')).toBeInTheDocument();
  });

  it('tries again when it gets another picture', () => {
    const { container, rerender } = render(<Picture of={{ id: 'x', kind: 'spell', picture: 'icons/nope' }} size={48} />);
    fireEvent.error(img(container)!);
    rerender(<Picture of={{ id: 'x', kind: 'spell', picture: 'icons/dagger' }} size={48} />);
    expect(img(container)).toHaveAttribute('src', '/pictures/icons/dagger.svg');
  });

  it('lets an illustration fill its square, and gives an icon a ground', () => {
    const { container, rerender } = render(<Picture of={{ id: 'x', kind: 'class', picture: 'art/t4-test' }} size="hero" />);
    expect(img(container)).toHaveAttribute('src', '/pictures/art/t4-test.webp');
    expect(img(container)).not.toHaveClass('picture-icon');
    expect(img(container)).toHaveAttribute('width');
    expect(img(container)).toHaveAttribute('height');
    expect(img(container)).not.toHaveClass('picture-icon');
    rerender(<Picture of={{ id: 'x', kind: 'class', picture: 'icons/dagger' }} size="card" />);
    expect(img(container)).toHaveClass('picture-icon', 'picture-card');
  });
});
