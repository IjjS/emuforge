import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../lib/aws/request';
import { AreaRootContext } from '../../area-root';
import { deleteApi } from './api-delete-api';
import { DeleteApiDialog } from './components/delete-api-dialog';
import { DeleteResourceDialog } from './components/delete-resource-dialog';
import { DeleteRestStageDialog } from './components/delete-rest-stage-dialog';
import { DeployDialog } from './components/deploy-dialog';
import { deleteResource } from './rest-change-api';
import { deleteRestStage, deployRestApi } from './rest-stage-api';

vi.mock('./api-delete-api', { spy: true });
vi.mock('./rest-change-api', { spy: true });
vi.mock('./rest-stage-api', { spy: true });

const endpoint = 'http://127.0.0.1:8537';
const connection = { engineOrigin: endpoint, result: undefined };
const detail = 'BadRequestException: The requested change is unavailable.';

function refusal(operation: string) {
  return new RequestError({
    kind: 'other',
    operation,
    code: 'BadRequestException',
    message: 'The requested change is unavailable.',
  });
}

function Area({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  return (
    <AreaRootContext value={root}>
      <div ref={root}>{children}</div>
    </AreaRootContext>
  );
}

function show(children: ReactNode) {
  const client = new QueryClient();
  const view = () => (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Area>{children}</Area>
      </MemoryRouter>
    </QueryClientProvider>
  );
  const mounted = render(view());
  return () => mounted.rerender(view());
}

beforeEach(() => vi.resetAllMocks());

it.each([
  {
    heading: 'CreateDeployment failed',
    write: vi.mocked(deployRestApi),
    action: 'Deploy',
    draft: 'local',
    dialog: (dismiss: () => void) => (
      <DeployDialog apiId="api" connection={connection} hasStages={false} onClose={dismiss} onSuccess={vi.fn()} />
    ),
  },
  {
    heading: 'DeleteStage failed',
    write: vi.mocked(deleteRestStage),
    action: 'Delete',
    draft: 'local',
    dialog: (dismiss: () => void) => (
      <DeleteRestStageDialog
        apiId="api"
        stageName="local"
        connection={connection}
        onClose={dismiss}
        onSuccess={vi.fn()}
      />
    ),
  },
  {
    heading: 'DeleteResource failed',
    write: vi.mocked(deleteResource),
    action: 'Delete',
    draft: '/orders',
    dialog: (dismiss: () => void) => (
      <DeleteResourceDialog
        apiId="api"
        endpoint={endpoint}
        resourceId="resource"
        path="/orders"
        onDismiss={dismiss}
        onDeleted={vi.fn()}
      />
    ),
  },
])('focuses each refusal from $heading and preserves the input', async ({ heading, write, action, draft, dialog }) => {
  write.mockRejectedValue(refusal(heading.split(' ')[0] ?? ''));
  const dismiss = vi.fn();
  const rerender = show(dialog(dismiss));
  const modal = await screen.findByRole('dialog');
  const controls = within(modal);
  const input = createWrapper(document.body).findModal()?.findContent().findInput()?.findNativeInput().getElement();
  if (input === undefined) throw new Error('Missing dialog input');
  fireEvent.change(input, { target: { value: draft } });
  const focus = vi.fn<(event: FocusEvent) => void>();
  modal.addEventListener('focusin', focus);

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    focus.mockClear();

    fireEvent.click(controls.getByRole('button', { name: action }));
    await waitFor(() => {
      expect(write).toHaveBeenCalledTimes(attempt);
      const group = controls.getByRole('group', { name: `${heading} ${detail}` });
      expect(group).toHaveFocus();
      expect(focus.mock.calls.filter(([event]) => event.target === group)).toHaveLength(1);
    });
    expect(input).toHaveValue(draft);
    expect(controls.queryByRole('alert')).not.toBeInTheDocument();
    input.focus();
    rerender();
    expect(input).toHaveFocus();
  }

  fireEvent.click(controls.getByRole('button', { name: 'Cancel' }));
  expect(dismiss).toHaveBeenCalledOnce();
});

it('focuses an unsupported API deletion without clearing the confirmation', async () => {
  vi.mocked(deleteApi).mockRejectedValue(new RequestError({ kind: 'not-implemented', operation: 'DeleteRestApi' }));
  const dismiss = vi.fn();
  const rerender = show(
    <DeleteApiDialog
      api={{ id: 'api', kind: 'REST', name: 'Orders' }}
      endpoint={endpoint}
      onDeleted={vi.fn()}
      onDismiss={dismiss}
    />,
  );
  const modal = await screen.findByRole('dialog');
  const controls = within(modal);
  const input = controls.getByRole('textbox');
  fireEvent.change(input, { target: { value: 'Orders' } });
  const submit = controls.getByRole('button', { name: 'Delete' });
  fireEvent.click(submit);
  await waitFor(() => {
    expect(
      controls.getByRole('group', {
        name: 'Not implemented by the emulator The emulator answered 501 Not Implemented for DeleteRestApi.',
      }),
    ).toHaveFocus();
  });
  expect(submit).toBeDisabled();
  expect(input).toHaveValue('Orders');
  input.focus();
  rerender();
  expect(input).toHaveFocus();
  fireEvent.click(controls.getByRole('button', { name: 'Cancel' }));
  expect(dismiss).toHaveBeenCalledOnce();
});
