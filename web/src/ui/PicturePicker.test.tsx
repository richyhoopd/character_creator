import { fireEvent, render, screen, within } from '@testing-library/react';
import { LibraryProvider, useLibraryState } from '../library/store';
import { entry, fakeServer } from '../test/server';
import { PicturePicker } from './PicturePicker';

const Loaded = (props: { value: string; onPick: (id: string) => void }) => (useLibraryState().library ? <PicturePicker {...props} /> : null);
const show = async (onPick = vi.fn(), value = 'icons/backpack') => {
  fakeServer({ content: [entry('x:1', 'Moonblade', { kind: 'weapon', picture: 'icons/crossed-swords' })] });
  render(<LibraryProvider><Loaded value={value} onPick={onPick} /></LibraryProvider>);
  await screen.findByRole('heading', { name: 'Weapons' });
  return onPick;
};

describe('PicturePicker', () => {
  it('shows the whole set once, in groups, with the one in use marked', async () => {
    await show();
    const all = screen.getAllByRole('button', { pressed: false });
    expect(all.length).toBeGreaterThan(500);
    expect(new Set(all.map((b) => b.querySelector('img')!.getAttribute('src'))).size).toBe(all.length);
    expect(screen.getByRole('button', { pressed: true })).toHaveAccessibleName('Backpack');
    expect(within(screen.getByRole('region', { name: 'Weapons' })).getByRole('button', { name: 'Crossed swords' })).toBeInTheDocument();
  });

  it('finds by the words of the picture, by what uses it and by type', async () => {
    await show();
    const box = screen.getByRole('searchbox');
    fireEvent.change(box, { target: { value: 'swords cros' } });
    expect(await screen.findByRole('button', { name: 'Crossed swords' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Backpack' })).toBeNull();
    fireEvent.change(box, { target: { value: 'moonblade' } });
    expect(await screen.findByRole('button', { name: 'Crossed swords' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Backpack' })).toBeNull();
    fireEvent.change(box, { target: { value: 'zzzz' } });
    expect(await screen.findByText(/No picture/)).toBeInTheDocument();
  });

  it('gives the id of the one tapped', async () => {
    const onPick = await show();
    fireEvent.click(screen.getByRole('button', { name: 'Crossed swords' }));
    expect(onPick).toHaveBeenCalledWith('icons/crossed-swords');
  });
});
