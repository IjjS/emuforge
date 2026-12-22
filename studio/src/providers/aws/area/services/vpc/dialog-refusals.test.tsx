import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../lib/aws/request';
import { AreaRootContext } from '../../area-root';
import { DeleteGatewayDialog } from './components/delete-gateway-dialog';
import { DeleteRouteTableDialog } from './components/delete-route-table-dialog';
import { DeleteSubnetDialog } from './components/delete-subnet-dialog';
import { DeleteVpcDialog } from './components/delete-vpc-dialog';
import { deleteInternetGateway } from './gateway-changes-api';
import { deleteRouteTable } from './route-table-changes-api';
import { deleteSubnet } from './subnet-changes-api';
import { deleteVpc } from './vpc-changes-api';

vi.mock('./gateway-changes-api', async (original) => ({
  ...(await original<typeof import('./gateway-changes-api')>()),
  deleteInternetGateway: vi.fn(),
}));
vi.mock('./route-table-changes-api', async (original) => ({
  ...(await original<typeof import('./route-table-changes-api')>()),
  deleteRouteTable: vi.fn(),
}));
vi.mock('./subnet-changes-api', async (original) => ({
  ...(await original<typeof import('./subnet-changes-api')>()),
  deleteSubnet: vi.fn(),
}));
vi.mock('./vpc-changes-api', async (original) => ({
  ...(await original<typeof import('./vpc-changes-api')>()),
  deleteVpc: vi.fn(),
}));

const CONNECTION = { result: undefined, engineOrigin: 'http://127.0.0.1:8537' };
const DETAIL = 'This resource is still in use.';

function Area({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  return (
    <div ref={root}>
      <AreaRootContext value={root}>{children}</AreaRootContext>
    </div>
  );
}

const cases = [
  {
    description: 'internet gateway',
    operation: 'DeleteInternetGateway',
    remove: deleteInternetGateway,
    dialog: (props: DialogCallbacks) => <DeleteGatewayDialog gateway={{ id: 'igw-1', label: 'edge' }} {...props} />,
  },
  {
    description: 'route table',
    operation: 'DeleteRouteTable',
    remove: deleteRouteTable,
    dialog: (props: DialogCallbacks) => <DeleteRouteTableDialog table={{ id: 'rtb-1', label: 'routes' }} {...props} />,
  },
  {
    description: 'subnet',
    operation: 'DeleteSubnet',
    remove: deleteSubnet,
    dialog: (props: DialogCallbacks) => <DeleteSubnetDialog subnet={{ id: 'subnet-1', label: 'app' }} {...props} />,
  },
  {
    description: 'VPC',
    operation: 'DeleteVpc',
    remove: deleteVpc,
    dialog: (props: DialogCallbacks) => <DeleteVpcDialog vpc={{ id: 'vpc-1', label: 'local' }} {...props} />,
  },
];

interface DialogCallbacks {
  connection: typeof CONNECTION;
  onDeleted: () => void;
  onDismiss: () => void;
}

async function open(content: (props: DialogCallbacks) => ReactNode) {
  const client = new QueryClient();
  const onDeleted = vi.fn();
  const onDismiss = vi.fn();
  const area = () => (
    <QueryClientProvider client={client}>
      <Area>{content({ connection: CONNECTION, onDeleted, onDismiss })}</Area>
    </QueryClientProvider>
  );
  const view = render(area());
  const dialog = await screen.findByRole('dialog');
  const confirmation = within(dialog).getByRole('textbox');
  fireEvent.change(confirmation, { target: { value: 'delete' } });
  return { dialog, confirmation, onDeleted, onDismiss, rerender: () => view.rerender(area()) };
}

beforeEach(() => vi.resetAllMocks());

describe.each(cases)('$description deletion refusals', ({ description, operation, remove, dialog: content }) => {
  it('announces repeated refusals while preserving confirmation and dismissal', async () => {
    vi.mocked(remove).mockImplementation(async () => {
      throw new RequestError({ kind: 'other', operation, code: 'DependencyViolation', message: DETAIL });
    });
    const { dialog, confirmation, onDeleted, onDismiss, rerender } = await open(content);
    const action = within(dialog).getByRole('button', { name: 'Delete' });
    const cancel = within(dialog).getByRole('button', { name: 'Cancel' });
    const name = (label: string) =>
      label.startsWith(`Deleting ${description}`) && label.includes('DependencyViolation') && label.includes(DETAIL);
    const focused: HTMLElement[] = [];
    dialog.addEventListener('focusin', ({ target }) => {
      if (target instanceof HTMLElement && target.matches('[role="group"][tabindex="-1"]')) focused.push(target);
    });
    fireEvent.click(action);
    const first = await waitFor(() => {
      const refusal = within(dialog).getByRole('group', { name });
      expect(refusal).toHaveFocus();
      return refusal;
    });
    expect(focused).toEqual([first]);
    act(() => confirmation.focus());
    rerender();
    expect(confirmation).toHaveFocus();
    expect(focused).toEqual([first]);
    fireEvent.click(action);
    const second = await waitFor(() => {
      const refusal = within(dialog).getByRole('group', { name });
      expect(refusal).toHaveFocus();
      return refusal;
    });
    expect(focused).toEqual([first, second]);
    expect(within(dialog).queryByRole('alert')).toBeNull();
    expect(confirmation).toHaveValue('delete');
    expect(remove).toHaveBeenCalledTimes(2);
    expect(onDeleted).not.toHaveBeenCalled();
    fireEvent.click(cancel);
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it('announces the operation and detail when deletion is unavailable', async () => {
    vi.mocked(remove).mockRejectedValue(new RequestError({ kind: 'not-implemented', operation }));
    const { dialog, onDeleted } = await open(content);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    const refusal = await within(dialog).findByRole('group', {
      name: (label) => label.startsWith('Not implemented by the emulator') && label.includes(operation),
    });
    await waitFor(() => expect(refusal).toHaveFocus());
    expect(within(dialog).queryByRole('alert')).toBeNull();
    expect(onDeleted).not.toHaveBeenCalled();
  });
});
