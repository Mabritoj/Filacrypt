import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { BrandMark } from './BrandMark';

describe('BrandMark', () => {
  it('renders a decorative mark', () => {
    const { container } = render(<BrandMark />);
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });

  it('merges a className', () => {
    const { container } = render(<BrandMark size="sm" className="extra" />);
    expect(container.firstElementChild).toHaveClass('extra');
  });

  it('is the same drawing as the icon of the browser tab', () => {
    const icon = readFileSync(resolve('public/favicon.svg'), 'utf8');
    const { container } = render(<BrandMark size="sm" />);
    const paths = [...container.querySelectorAll('path')].map((path) => path.getAttribute('d'));
    expect(paths).toHaveLength(2);
    for (const path of paths) expect(icon).toContain(`d="${path}"`);
  });
});
