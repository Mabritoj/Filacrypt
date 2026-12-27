import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '../../test/helpers';
import { SpoolCard } from './SpoolCard';
import { mockSpools } from '../../api/mock/spools';

const spool = mockSpools[0];

const UNITS = { weightUnit: 'g', temperatureUnit: 'C' } as const;

describe('SpoolCard', () => {
  it('renders the spool name, brand, and what is left', () => {
    renderWithProviders(<SpoolCard spool={spool} {...UNITS} lowStockThresholdG={100} />);

    expect(screen.getByText(spool.materialName)).toBeInTheDocument();
    expect(screen.getByText(spool.brand)).toBeInTheDocument();
    expect(screen.getByText('720 g')).toBeInTheDocument();
    expect(screen.getByText('72%')).toBeInTheDocument();
    expect(screen.queryByText(spool.materialType)).not.toBeInTheDocument();
  });

  it('is a link to the spool, named by what it opens', () => {
    renderWithProviders(<SpoolCard spool={spool} {...UNITS} lowStockThresholdG={100} />);

    const link = screen.getByRole('link', {
      name: `${spool.materialName}, ${spool.brand}, Glitter, 720 g left`,
    });
    expect(link).toHaveAttribute('href', `/inventory/${spool.id}`);
  });

  it('shows the finish and nozzle temperature', () => {
    renderWithProviders(<SpoolCard spool={spool} {...UNITS} lowStockThresholdG={100} />);

    expect(screen.getByText('Glitter')).toBeInTheDocument();
    expect(screen.getByText('205–225 °C')).toBeInTheDocument();
  });

  it("uses the reader's temperature unit", () => {
    renderWithProviders(
      <SpoolCard spool={spool} {...UNITS} lowStockThresholdG={100} temperatureUnit="F" />,
    );

    expect(screen.getByText('401–437 °F')).toBeInTheDocument();
  });

  it('mentions the diameter only when it is unusual', () => {
    const { rerender } = renderWithProviders(
      <SpoolCard spool={spool} {...UNITS} lowStockThresholdG={100} />,
    );
    expect(screen.queryByText(/ mm$/)).not.toBeInTheDocument();

    rerender(
      <SpoolCard
        spool={{ ...spool, filamentDiameterMm: 2.85 }}
        {...UNITS}
        lowStockThresholdG={100}
      />,
    );
    expect(screen.getByText('2.85 mm')).toBeInTheDocument();
  });

  it('names the material in a section that mixes several', () => {
    renderWithProviders(
      <SpoolCard spool={spool} {...UNITS} lowStockThresholdG={100} showMaterial />,
    );

    expect(screen.getByText(spool.materialType)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: new RegExp(spool.materialType) })).toBeInTheDocument();
  });

  it('flags low stock with a badge and in the link name', () => {
    renderWithProviders(
      <SpoolCard spool={{ ...spool, remainingWeightG: 50 }} {...UNITS} lowStockThresholdG={100} />,
    );

    expect(screen.getByText('Low')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /low stock/ })).toBeInTheDocument();
  });

  it('does not flag spools above the threshold', () => {
    renderWithProviders(
      <SpoolCard spool={{ ...spool, remainingWeightG: 500 }} {...UNITS} lowStockThresholdG={100} />,
    );

    expect(screen.queryByText('Low')).not.toBeInTheDocument();
  });

  it('manages with only the facts every spool has', () => {
    const { id, brand, materialType, materialName, workspaceId, addedBy } = spool;
    const bare = {
      ...{ id, brand, materialType, materialName, workspaceId, addedBy, tags: [] },
      ...{ netWeightG: 0, remainingWeightG: 0, filamentDiameterMm: 1.75, status: 'empty' as const },
      ...{ createdAt: spool.createdAt, updatedAt: spool.updatedAt },
    };
    renderWithProviders(<SpoolCard spool={bare} {...UNITS} lowStockThresholdG={100} />);

    expect(screen.getByText('0%')).toBeInTheDocument();
    expect(screen.queryByText(/°C|undefined|NaN/)).not.toBeInTheDocument();
  });
});
