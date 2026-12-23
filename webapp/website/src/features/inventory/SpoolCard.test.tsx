import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '../../test/helpers';
import { SpoolCard } from './SpoolCard';
import { mockSpools } from '../../api/mock/spools';

const spool = mockSpools[0];

describe('SpoolCard', () => {
  it('renders the spool name, brand, and what is left', () => {
    renderWithProviders(<SpoolCard spool={spool} lowStockThresholdG={100} />);

    expect(screen.getByText(spool.materialName)).toBeInTheDocument();
    expect(screen.getByText(spool.brand)).toBeInTheDocument();
    expect(screen.getByText('720 g')).toBeInTheDocument();
    expect(screen.getByText('72%')).toBeInTheDocument();
    expect(screen.queryByText(spool.materialType)).not.toBeInTheDocument();
  });

  it('is a link to the spool, named by what it opens', () => {
    renderWithProviders(<SpoolCard spool={spool} lowStockThresholdG={100} />);

    const link = screen.getByRole('link', {
      name: `${spool.materialName}, ${spool.brand}, 720 g left`,
    });
    expect(link).toHaveAttribute('href', `/inventory/${spool.id}`);
  });

  it('names the material in a section that mixes several', () => {
    renderWithProviders(<SpoolCard spool={spool} lowStockThresholdG={100} showMaterial />);

    expect(screen.getByText(spool.materialType)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: new RegExp(spool.materialType) })).toBeInTheDocument();
  });

  it('flags low stock with a badge and in the link name', () => {
    renderWithProviders(
      <SpoolCard spool={{ ...spool, remainingWeightG: 50 }} lowStockThresholdG={100} />,
    );

    expect(screen.getByText('Low')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /low stock/ })).toBeInTheDocument();
  });

  it('does not flag spools above the threshold', () => {
    renderWithProviders(
      <SpoolCard spool={{ ...spool, remainingWeightG: 500 }} lowStockThresholdG={100} />,
    );

    expect(screen.queryByText('Low')).not.toBeInTheDocument();
  });
});
