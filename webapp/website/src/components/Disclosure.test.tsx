import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Disclosure } from './Disclosure';

function Example() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Disclosure title="Storage" summary="Dry box 2" open={open} onOpenChange={setOpen}>
        <input aria-label="Location" />
      </Disclosure>
      <p>{open ? 'Unfolded' : 'Folded'}</p>
    </>
  );
}

describe('Disclosure', () => {
  it('says what is inside while folded, and tells its parent when it unfolds', async () => {
    render(<Example />);
    expect(screen.getByText('Dry box 2')).toBeVisible();
    expect(screen.getByLabelText('Location')).not.toBeVisible();

    fireEvent.click(screen.getByText('Storage'));

    await waitFor(() => expect(screen.getByText('Unfolded')).toBeInTheDocument());
    expect(screen.getByLabelText('Location')).toBeVisible();
  });
});
