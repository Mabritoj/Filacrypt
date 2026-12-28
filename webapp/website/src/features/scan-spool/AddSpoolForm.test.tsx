import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { mockUser } from '../../api/mock/user';
import type { UserPreferences } from '../../api/types';
import type { SpoolDraft } from '../spool-form/spoolForm';
import { AddSpoolForm, type AddSpoolFormProps } from './AddSpoolForm';

const draft: SpoolDraft = {
  brand: 'Prusament',
  materialName: 'Galaxy Black',
  materialType: 'PLA',
  tags: ['glitter'],
  colorHex: '#26272f',
  netWeightG: 1000,
  filamentDiameterMm: 1.75,
  emptyContainerWeightG: 215,
  minNozzleTempC: 205,
  maxNozzleTempC: 225,
};

function renderForm(
  props: Partial<AddSpoolFormProps> = {},
  preferences: Partial<UserPreferences> = {},
) {
  const queryClient = new QueryClient();
  queryClient.setQueryData(['user'], {
    ...mockUser,
    preferences: { ...mockUser.preferences, ...preferences },
  });
  const onSubmit = vi.fn();
  const onCancel = vi.fn();
  render(
    <QueryClientProvider client={queryClient}>
      <AddSpoolForm
        draft={draft}
        title="Spool details"
        isSubmitting={false}
        error={null}
        onCancel={onCancel}
        onSubmit={onSubmit}
        {...props}
      />
    </QueryClientProvider>,
  );
  return { onSubmit, onCancel };
}

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const add = () => fireEvent.click(screen.getByRole('button', { name: 'Add to inventory' }));

describe('AddSpoolForm', () => {
  it('starts with what is known, and blank for what is not', () => {
    renderForm();
    expect(screen.getByLabelText('Brand')).toHaveValue('Prusament');
    expect(screen.getByLabelText('Finish')).toHaveValue('glitter');
    expect(screen.getByLabelText('Color hex code')).toHaveValue('#26272f');
    expect(screen.getByLabelText('Empty spool')).toHaveValue(215);
    expect(screen.getByLabelText('Bed')).toHaveValue(null);
    expect(screen.getByRole('checkbox', { name: 'Brand new spool (1000 g)' })).toBeChecked();
  });

  it('hands over what was typed', () => {
    const { onSubmit } = renderForm();
    type('Name', 'Midnight Blue');
    type('Color hex code', '#ff0000');
    type('Full weight', '850');
    add();
    expect(onSubmit).toHaveBeenCalledWith(
      {
        materialName: 'Midnight Blue',
        colorHex: '#ff0000',
        netWeightG: 850,
        remainingWeightG: 850,
      },
      expect.any(Function),
    );
  });

  it('empties a fact rather than turning it into a zero', () => {
    const { onSubmit } = renderForm();
    type('Nozzle from', '');
    add();
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ minNozzleTempC: null }),
      expect.any(Function),
    );
  });

  it('asks for temperatures in the chosen unit', () => {
    const { onSubmit } = renderForm({}, { temperatureUnit: 'F' });
    expect(screen.getByLabelText('Nozzle from')).toHaveValue(401);
    type('Bed', '140');
    add();
    // The nozzle wasn't touched, so it isn't converted back and forth.
    expect(onSubmit).toHaveBeenCalledWith(
      { minBedTempC: 60, remainingWeightG: 1000 },
      expect.any(Function),
    );
  });

  it('points at a backwards nozzle range instead of adding it', () => {
    const { onSubmit } = renderForm();
    type('Nozzle from', '250');
    add();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByText('Lower than nozzle from.')).toBeInTheDocument();
    expect(screen.getByLabelText('Nozzle to')).toHaveFocus();
  });

  it('needs a brand and a name', () => {
    const { onSubmit } = renderForm({ draft: { ...draft, brand: undefined, materialName: '' } });
    add();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getAllByText('Every spool needs this.')).toHaveLength(2);
    expect(screen.getByLabelText('Brand')).toHaveFocus();
  });

  describe('a spool that is not new', () => {
    it('asks how much is left', () => {
      const { onSubmit } = renderForm();
      expect(screen.queryByLabelText('Weight left')).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('checkbox', { name: /Brand new spool/ }));

      add();
      expect(onSubmit).not.toHaveBeenCalled();
      expect(screen.getByLabelText('Weight left')).toHaveFocus();

      type('Weight left', '430');
      add();
      expect(onSubmit).toHaveBeenCalledWith({ remainingWeightG: 430 }, expect.any(Function));
    });

    it('starts with what its tag says is left', () => {
      renderForm({ draft: { ...draft, remainingWeightG: 880 } });
      expect(screen.getByLabelText('Weight left')).toHaveValue(880);
      expect(screen.getByRole('checkbox', { name: /Brand new spool/ })).not.toBeChecked();
    });

    it("can't have more left than when it was full", () => {
      const { onSubmit } = renderForm({ draft: { ...draft, remainingWeightG: 1200 } });
      add();
      expect(onSubmit).not.toHaveBeenCalled();
      expect(screen.getByText('There are still 1200 g left on it.')).toBeInTheDocument();
      type('Weight left', '900');
      expect(screen.queryByText(/There are still/)).not.toBeInTheDocument();
    });
  });

  it('cancels', () => {
    const { onCancel } = renderForm();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalled();
  });

  it("can't be sent twice", () => {
    renderForm({ isSubmitting: true });
    expect(screen.getByRole('button', { name: 'Adding…' })).toBeDisabled();
  });
});
