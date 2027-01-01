import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { Picture, PICTURE_NAMES } from './Picture';

describe('Picture', () => {
  it.each(PICTURE_NAMES)('shows %s as decoration, with its size known up front', (name) => {
    const { container } = render(<Picture name={name} />);
    const image = container.querySelector('img');
    expect(image).toHaveAttribute('alt', '');
    expect(image).toHaveAttribute('width');
    expect(image).toHaveAttribute('height');
  });

  it('can wait until it is about to be seen', () => {
    const { container } = render(<Picture name="stepTap" lazy />);
    expect(container.querySelector('img')).toHaveAttribute('loading', 'lazy');
  });
});
