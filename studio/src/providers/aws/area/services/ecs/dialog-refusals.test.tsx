import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../lib/aws/request';
import { AreaRootContext } from '../../area-root';
import { deleteCluster } from './api';
import { DeleteClusterDialog } from './components/delete-cluster-dialog';
import { UpdateServiceDialog } from './components/update-service-dialog';
import { updateService } from './service-change-api';

vi.mock('./api', async (load) => ({ ...(await load<typeof import('./api')>()), deleteCluster: vi.fn() }));
vi.mock('./service-change-api', async (load) => ({
  ...(await load<typeof import('./service-change-api')>()),
  updateService: vi.fn(),
}));

const connection = { engineOrigin: 'http://127.0.0.1:8310', result: undefined };
const service = { name: 'web', status: 'ACTIVE', desired: 2, running: 2, deployments: [], events: [] };

it.each([
  ['Delete', 'DeleteCluster', deleteCluster, /did not delete the cluster/, 'dev'],
  ['Update', 'UpdateService', updateService, /did not update the service/, '4'],
] as const)(
  'announces each refused %s with its reason and keeps the confirmation or draft',
  async (action, operation, request, heading, draft) => {
    const message = 'The cluster is busy.';
    vi.mocked(request)
      .mockReset()
      .mockRejectedValue(
        new RequestError({
          kind: 'other',
          operation,
          code: 'InvalidParameterException',
          message,
        }),
      );
    function Area({ revision }: { revision: number }) {
      const root = useRef<HTMLDivElement>(null);
      const [open, show] = useState(true);
      const dismiss = () => show(false);
      return (
        <div ref={root} data-revision={revision}>
          <AreaRootContext value={root}>
            {open &&
              (action === 'Delete' ? (
                <DeleteClusterDialog cluster="dev" connection={connection} onDeleted={vi.fn()} onDismiss={dismiss} />
              ) : (
                <UpdateServiceDialog
                  cluster="dev"
                  service={service}
                  connection={connection}
                  onUpdated={vi.fn()}
                  onDismiss={dismiss}
                />
              ))}
          </AreaRootContext>
        </div>
      );
    }
    const client = new QueryClient();
    const tree = (revision: number) => (
      <QueryClientProvider client={client}>
        <Area revision={revision} />
      </QueryClientProvider>
    );
    const view = render(tree(1));
    const dialog = await screen.findByRole('dialog');
    const input = createWrapper(dialog).findInput()?.findNativeInput().getElement();
    if (!input) throw new Error('Missing confirmation or task count.');
    fireEvent.change(input, { target: { value: draft } });
    const scope = within(dialog);
    const submit = scope.getByRole('button', { name: action });
    const names: string[] = [];
    dialog.addEventListener('focusin', ({ target }) => {
      if (target instanceof HTMLElement && target.getAttribute('role') === 'group')
        names.push(target.textContent ?? '');
    });
    for (const count of [1, 2]) {
      await act(async () => fireEvent.click(submit));
      const refusal = scope.getByRole('group', { name: heading });
      expect(refusal).toHaveFocus();
      expect(refusal).toHaveAccessibleName(expect.stringContaining(message));
      expect(scope.queryByRole('alert')).not.toBeInTheDocument();
      expect(names).toHaveLength(count);
      expect(request).toHaveBeenCalledTimes(count);
      expect(input).toHaveValue(draft);
      view.rerender(tree(count + 1));
      expect(names).toHaveLength(count);
    }
    fireEvent.click(scope.getByRole('button', { name: 'Cancel' }));
    expect(dialog).not.toBeInTheDocument();
  },
);
