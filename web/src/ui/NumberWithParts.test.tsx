import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { NumberWithParts } from './NumberWithParts';

it('explains a number in plain words', () => {
  render(<NumberWithParts label="Armor Class" num={{ value: 15, parts: [
    { label: 'Leather armor', op: 'add', value: 11 }, { label: 'Dexterity', op: 'add', value: 2 }, { label: 'Ring', op: 'override', value: 15 },
  ] }} />);
  fireEvent.click(screen.getByRole('button', { name: /Armor Class 15/ }));
  const parts = within(screen.getByRole('dialog', { name: 'Armor Class' }));
  expect(parts.getByText('Dexterity').closest('li')).toHaveTextContent('+2');
  expect(parts.getByText('Ring').closest('li')).toHaveTextContent('becomes 15');
});
