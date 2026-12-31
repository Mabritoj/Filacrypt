import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { chooseFiles } from '../test/helpers';
import { FileButton } from './FileButton';

it('opens the picker and hands over what was chosen', () => {
  const onFiles = vi.fn();
  const opened = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
  render(
    <FileButton accept=".3mf" multiple onFiles={onFiles}>
      Add files
    </FileButton>,
  );

  const button = screen.getByRole('button', { name: 'Add files' });
  fireEvent.click(button);
  expect(opened).toHaveBeenCalledOnce();

  const files = [new File(['a'], 'a.3mf'), new File(['b'], 'b.3mf')];
  chooseFiles(button, ...files);
  expect(onFiles).toHaveBeenCalledWith(files);
});

it('does nothing when the picker is closed without choosing', () => {
  const onFiles = vi.fn();
  render(<FileButton onFiles={onFiles}>Add files</FileButton>);
  chooseFiles(screen.getByRole('button'));
  expect(onFiles).not.toHaveBeenCalled();
});
