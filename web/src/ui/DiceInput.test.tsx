import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { DiceInput } from './DiceInput';

const key = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const twoD20 = [{ count: 2, sides: 20 }];

it('refuses 23 and 0 on a d20 and says why', () => {
  const onDone = vi.fn();
  render(<DiceInput dice={twoD20} onDone={onDone} />);
  key('2'); key('3');
  expect(screen.getByRole('alert')).toHaveTextContent('A d20 only goes up to 20');
  key('Next');
  expect(onDone).not.toHaveBeenCalled();
  key('Delete'); key('Delete');
  key('0');
  expect(screen.getByRole('alert')).toHaveTextContent('A d20 starts at 1');
  key('Next');
  expect(onDone).not.toHaveBeenCalled();
});

it('moves to the second die by itself and gives both values', () => {
  const onDone = vi.fn();
  render(<DiceInput dice={twoD20} onDone={onDone} />);
  key('1'); key('7'); key('8');
  key('Next');
  expect(onDone).toHaveBeenCalledWith([17, 8]);
});

it('rolls both dice with Roll for me', () => {
  const onDone = vi.fn();
  const rolls = [14, 3];
  render(<DiceInput dice={twoD20} onDone={onDone} rng={() => rolls.shift()!} />);
  key('Roll for me');
  expect(screen.getByLabelText('First d20')).toHaveValue('14');
  expect(screen.getByLabelText('Second d20')).toHaveValue('3');
  key('Next');
  expect(onDone).toHaveBeenCalledWith([14, 3]);
});

it('shows one face per tap for a single small die', () => {
  const onDone = vi.fn();
  render(<DiceInput dice={[{ count: 1, sides: 8 }]} onDone={onDone} />);
  expect(screen.queryByRole('button', { name: '9' })).toBeNull();
  key('7'); key('Next');
  expect(onDone).toHaveBeenCalledWith([7]);
});

it('says which die is missing', () => {
  render(<DiceInput dice={twoD20} onDone={() => {}} />);
  key('1'); key('7'); key('Next');
  expect(screen.getByRole('alert')).toHaveTextContent('Enter the second d20');
});
