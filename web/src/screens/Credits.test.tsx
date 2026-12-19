import { fireEvent, render, screen, within } from '@testing-library/react';
import { App } from '../App';
import credits from '../pictures/credits.json';
import { entry, fakeServer } from '../test/server';

beforeEach(() => { location.hash = '#/credits'; });

describe('Credits', () => {
  it('names every picture in use, who made it, where it is from and its licence', async () => {
    fakeServer();
    render(<App />);
    const rows = await screen.findAllByRole('listitem');
    const all = Object.entries(credits);
    expect(rows).toHaveLength(all.length);
    const text = new Map(rows.map((r) => [r.querySelector('img')!.getAttribute('src')!, r]));
    for (const [id, c] of all) {
      const row = text.get(`/pictures/${id}.${id.startsWith('art/') ? 'webp' : 'svg'}`)!;
      expect(row).toHaveTextContent(c.title);
      expect(row).toHaveTextContent(c.author);
      const links = [...row.querySelectorAll('a')].map((a) => a.getAttribute('href'));
      expect(links[0]).toBe(c.source);
      expect(row).toHaveTextContent(c.licence);
      if (id.startsWith('art/')) {
        expect(row).toHaveTextContent(String((c as { year?: string }).year));
        expect(links).toHaveLength(1);
      } else expect(links[1]).toMatch(/^https:\/\/creativecommons\.org\//);
    }
    expect(screen.getByText(/recoloured/)).toHaveTextContent(/background/);
  });

  it('opens without signing in, from the sign-in screen', async () => {
    location.hash = '';
    fakeServer({ signedIn: false });
    render(<App />);
    fireEvent.click(await screen.findByRole('link', { name: 'Picture credits' }));
    expect(await screen.findByRole('heading', { name: 'Picture credits' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: 'Back' }));
    expect(await screen.findByLabelText('Your name')).toBeInTheDocument();
  });

  it('opens from the library', async () => {
    location.hash = '';
    fakeServer({ content: [entry('x:1', 'Spark', { kind: 'spell' })] });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Account' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('link', { name: 'Picture credits' }));
    expect(await screen.findByRole('heading', { name: 'Picture credits' })).toBeInTheDocument();
  });
});
