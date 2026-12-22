import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { cloneElement, useRef, type ReactElement } from 'react';
import { MemoryRouter } from 'react-router';
import { expect, it, vi } from 'vitest';

import type { RequestFailure } from '../../../../../lib/aws/request';
import { AreaRootContext } from '../../area-root';
import { PageFlashContext } from '../../components/page-flash';
import type { LambdaFunction } from './api';
import { EditGeneralDialog } from './components/edit-general-dialog';
import { EditRuntimeDialog } from './components/edit-runtime-dialog';
import { EditVariablesDialog } from './components/edit-variables-dialog';
import type { ChangeCallbacks } from './queries';

const mutate = vi.hoisted(() => vi.fn());
vi.mock('./queries', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./queries')>()),
  useUpdateFunctionConfiguration: () => ({ isPending: false, mutate }),
}));

const message = 'The emulator refused this update.';
const failure: RequestFailure = {
  kind: 'other',
  operation: 'UpdateFunctionConfiguration',
  code: 'Refused',
  message,
};
const noop = () => undefined;
const fn: LambdaFunction = {
  name: 'orders',
  durable: false,
  runtime: 'python3.13',
  handler: 'index.handler',
  description: 'original',
  memorySize: 128,
  timeout: 30,
  environment: [{ key: 'ENV', value: 'original' }],
  architectures: ['x86_64'],
  url: { kind: 'none' },
};
const props = { fn, name: fn.name, engineOrigin: undefined, ready: true, onClose: noop };

function Area({ form, queries }: { form: ReactElement; queries: QueryClient }) {
  const root = useRef<HTMLDivElement>(null);
  return (
    <QueryClientProvider client={queries}>
      <MemoryRouter>
        <AreaRootContext value={root}>
          <PageFlashContext value={{ show: noop, handOver: noop }}>
            <div ref={root}>{form}</div>
          </PageFlashContext>
        </AreaRootContext>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

it.each([
  { name: 'runtime settings', form: <EditRuntimeDialog {...props} />, field: 'Handler', value: 'draft.handler' },
  { name: 'general configuration', form: <EditGeneralDialog {...props} />, field: 'Description', value: 'draft' },
  { name: 'environment variables', form: <EditVariablesDialog {...props} />, field: 'Value', value: 'draft' },
])('announces two submitted refusals with the same text in $name', async ({ form, field, value }) => {
  mutate
    .mockReset()
    .mockImplementation((_changes: unknown, callbacks: ChangeCallbacks) => callbacks.onError?.(failure));
  const queries = new QueryClient();
  const view = render(<Area form={form} queries={queries} />);
  const dialog = within(await screen.findByRole('dialog'));
  const input = dialog.getByRole('textbox', { name: field });
  fireEvent.change(input, { target: { value } });
  const submit = dialog.getByRole('button', { name: 'Save' });
  for (const attempt of [1, 2]) {
    submit.focus();
    fireEvent.click(submit);
    const notice =
      field === 'Handler'
        ? dialog.getByRole('group', { name: /UpdateFunctionConfiguration failed.*The emulator refused this update/ })
        : dialog.getByRole('alert');
    expect(notice).toHaveTextContent('UpdateFunctionConfiguration failed');
    expect(notice).toHaveTextContent(message);
    expect(notice === document.activeElement || notice.contains(document.activeElement)).toBe(true);
    expect(mutate).toHaveBeenCalledTimes(attempt);
    input.focus();
    view.rerender(<Area form={cloneElement(form)} queries={queries} />);
    expect(input).toHaveFocus();
    expect(input).toHaveValue(value);
  }
  expect(dialog.getByRole('button', { name: 'Cancel' })).toBeEnabled();
});
