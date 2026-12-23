import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { SearchInput } from './SearchInput';

function Harness() {
  const [value, setValue] = useState('');
  return <SearchInput label="Search spools" value={value} onValueChange={setValue} />;
}

describe('SearchInput', () => {
  it('reports what is typed', () => {
    render(<Harness />);
    const input = screen.getByRole('searchbox', { name: 'Search spools' });
    fireEvent.change(input, { target: { value: 'petg' } });
    expect(input).toHaveValue('petg');
  });

  it('clears from its button and returns to the input', () => {
    render(<Harness />);
    const input = screen.getByRole('searchbox');
    expect(screen.queryByRole('button', { name: 'Clear search' })).not.toBeInTheDocument();

    fireEvent.change(input, { target: { value: 'petg' } });
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));

    expect(input).toHaveValue('');
    expect(input).toHaveFocus();
  });
});
