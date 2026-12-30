import type { ReactElement, ReactNode } from 'react';
import { fireEvent, render, type RenderOptions } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { HttpResponse } from 'msw';
import type { ErrorBody, FieldProblem } from '../api/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

function AllProviders({ children }: { children: ReactNode }) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>{children}</MemoryRouter>
    </QueryClientProvider>
  );
}

function renderWithProviders(ui: ReactElement, options?: Omit<RenderOptions, 'wrapper'>) {
  return render(ui, { wrapper: AllProviders, ...options });
}

/** The API's answer to a request with something wrong in it. Its message is "Refused". */
function refusal(...fields: FieldProblem[]) {
  const error: ErrorBody = { code: 'VALIDATION_ERROR', message: 'Refused', fields };
  return HttpResponse.json({ error }, { status: 400 });
}

/** Chooses files in the picker that a `FileButton` opens. */
function chooseFiles(button: HTMLElement, ...files: File[]) {
  const input = button.parentElement!.querySelector('input[type="file"]')!;
  fireEvent.change(input, { target: { files } });
}

export { chooseFiles, refusal, renderWithProviders };
