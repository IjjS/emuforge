import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useRef } from 'react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import type { AreaConnection } from '../../../components/emulator-line';
import { PageFlashContext, type PageFlash } from '../../../components/page-flash';
import { PageResourcesContext } from '../../../components/page-resources';
import { describeUserPool, type PoolRead, type UserPool } from '../pool-api';
import { deleteUserPool } from '../pools-api';
import { UserPoolPage } from './user-pool-page';

vi.mock('../pool-api', async (load) => ({
  ...(await load<typeof import('../pool-api')>()),
  describeUserPool: vi.fn(),
}));
vi.mock('../pools-api', async (load) => ({
  ...(await load<typeof import('../pools-api')>()),
  deleteUserPool: vi.fn(),
}));

const ENGINE = 'http://127.0.0.1:8423';
const CONNECTED: AreaConnection['result'] = {
  kind: 'connected',
  checkedAt: 0,
  emulator: { port: 9423, endpoint: 'https://127.0.0.1:9423' },
};
const ID = 'us-east-1_abc123';
const describe_ = vi.mocked(describeUserPool);
const remove = vi.mocked(deleteUserPool);
const pool: UserPool = {
  id: ID,
  arn: 'arn:aws:cognito-idp:us-east-1:000000000000:userpool/us-east-1_abc123',
  name: 'Orders pool',
  mfa: 'OFF',
  deletionProtection: 'INACTIVE',
  passwordPolicy: {},
  usernameAttributes: [],
  aliasAttributes: [],
  autoVerifiedAttributes: [],
  tags: {},
  schema: [],
};
const found = (patch: Partial<UserPool> = {}): PoolRead => ({ kind: 'found', pool: { ...pool, ...patch } });

beforeEach(() => {
  describe_.mockReset();
  remove.mockReset().mockResolvedValue(undefined);
});

function openPage(poolId = ID) {
  const resources = vi.fn();
  const handOver = vi.fn<PageFlash['handOver']>();
  function Area() {
    const root = useRef<HTMLDivElement>(null);
    return (
      <AreaRootContext.Provider value={root}>
        <div ref={root}>
          <PageResourcesContext.Provider value={resources}>
            <PageFlashContext.Provider value={{ show: vi.fn(), handOver }}>
              <UserPoolPage connection={{ engineOrigin: ENGINE, result: CONNECTED }} params={{ pool_id: poolId }} />
            </PageFlashContext.Provider>
          </PageResourcesContext.Provider>
        </div>
      </AreaRootContext.Provider>
    );
  }
  const { container } = render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <Area />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return { container, resources, handOver };
}

const button = (name: string) => screen.getByRole('button', { name });
const link = (name: string) => screen.getByRole('link', { name });

describe('under the pool gate', () => {
  it('shows loading, then the pool titled by its name, with the notice word "user pools"', async () => {
    describe_.mockResolvedValue(found());
    const { resources } = openPage();
    expect(resources).toHaveBeenCalledWith({ word: 'user pools' });
    expect(screen.getByText('Loading user pool')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { level: 1, name: 'Orders pool' })).toBeInTheDocument();
    expect(describe_).toHaveBeenCalledExactlyOnceWith(ENGINE, ID, expect.any(AbortSignal));
  });

  it('shows "User pool not found" for a pool the emulator does not hold, and for an id of no form with nothing sent', async () => {
    describe_.mockResolvedValue({ kind: 'not-found' });
    openPage();
    expect(await screen.findByText('User pool not found')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Users' })).not.toBeInTheDocument();
    openPage('nope');
    expect(describe_).toHaveBeenCalledTimes(1);
  });
});

it('links "Users" and "User pool clients" to S5 and S8 of the pool, and "Refresh" reads the pool again', async () => {
  describe_.mockResolvedValue(found());
  openPage();
  await screen.findByRole('heading', { level: 1, name: 'Orders pool' });
  expect(link('Users')).toHaveAttribute('href', `/aws/cognito/user-pools/${ID}/users`);
  expect(link('User pool clients')).toHaveAttribute('href', `/aws/cognito/user-pools/${ID}/clients`);
  // They are links of the body, not buttons of the header's actions.
  expect(screen.queryByRole('button', { name: 'Users' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'User pool clients' })).not.toBeInTheDocument();
  fireEvent.click(button('Refresh'));
  await waitFor(() => expect(describe_).toHaveBeenCalledTimes(2));
});

it('offers "Edit" as a link to S4 with MFA off', async () => {
  describe_.mockResolvedValue(found());
  openPage();
  await screen.findByRole('heading', { level: 1, name: 'Orders pool' });
  expect(link('Edit')).toHaveAttribute('href', `/aws/cognito/user-pools/${ID}/edit`);
});

it.each(['ON', 'OPTIONAL'])(
  'draws "Edit" unavailable, with its reason and leading nowhere, with MFA %s',
  async (mfa) => {
    describe_.mockResolvedValue(found({ mfa }));
    openPage();
    await screen.findByRole('heading', { level: 1, name: 'Orders pool' });
    expect(screen.queryByRole('link', { name: 'Edit' })).not.toBeInTheDocument();
    const edit = button('Edit');
    expect(edit).toHaveAttribute('aria-disabled', 'true');
    expect(edit).not.toHaveAttribute('href');
    expect(edit).toHaveAccessibleDescription(
      'Studio cannot edit this user pool yet. Multi-factor authentication is on for this user pool.',
    );
    fireEvent.click(edit);
    expect(screen.queryByRole('heading', { name: 'Edit user pool' })).not.toBeInTheDocument();
  },
);

describe('"Delete"', () => {
  it('opens the delete dialog, told whether protection is on, and "Cancel" closes it', async () => {
    describe_.mockResolvedValue(found({ deletionProtection: 'ACTIVE' }));
    openPage();
    await screen.findByRole('heading', { level: 1, name: 'Orders pool' });
    fireEvent.click(button('Delete'));
    expect(await screen.findByText(/Deletion protection is on\./)).toBeInTheDocument();
    expect(document.body).toHaveTextContent(`User pool ID ${ID}`);
    fireEvent.click(button('Cancel'));
    await waitFor(() => expect(screen.queryByText(/Deletion protection is on\./)).not.toBeInTheDocument());
  });

  it('says nothing of protection when it is off', async () => {
    describe_.mockResolvedValue(found());
    openPage();
    await screen.findByRole('heading', { level: 1, name: 'Orders pool' });
    fireEvent.click(button('Delete'));
    await screen.findByText(/To confirm, type delete\./);
    expect(screen.queryByText(/Deletion protection is on\./)).not.toBeInTheDocument();
  });

  async function confirmDelete() {
    await screen.findByRole('heading', { level: 1, name: 'Orders pool' });
    fireEvent.click(button('Delete'));
    const input = await screen.findByPlaceholderText('delete');
    fireEvent.change(input, { target: { value: 'delete' } });
    const dialogDelete = screen.getAllByRole('button', { name: 'Delete' }).at(-1);
    if (dialogDelete === undefined) throw new Error('No delete button');
    fireEvent.click(dialogDelete);
  }

  it('refused, keeps the dialog with the reason and the page unchanged', async () => {
    describe_.mockResolvedValue(found({ deletionProtection: 'ACTIVE' }));
    remove.mockRejectedValue(
      new RequestError({
        kind: 'other',
        operation: 'DeleteUserPool',
        code: 'InvalidParameterException',
        message: 'Deletion protection is active.',
      }),
    );
    const { handOver } = openPage();
    await confirmDelete();
    expect(await screen.findByText(/Deletion protection is active\./)).toBeInTheDocument();
    expect(handOver).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { level: 1, name: 'Orders pool' })).toBeInTheDocument();
  });

  it('deleted, hands S1 over with "User pool {name} deleted." and asks for no read of the pool after it', async () => {
    describe_.mockResolvedValue(found());
    const { handOver } = openPage();
    await confirmDelete();
    await waitFor(() => expect(handOver).toHaveBeenCalledOnce());
    expect(remove).toHaveBeenCalledExactlyOnceWith(ENGINE, ID, expect.any(AbortSignal));
    const [path, items] = handOver.mock.calls[0] ?? [];
    expect(path).toBe('/aws/cognito/user-pools');
    expect(items?.[0].type).toBe('success');
    const { container } = render(<>{items?.[0].content}</>);
    expect(container).toHaveTextContent('User pool Orders pool deleted.');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(describe_).toHaveBeenCalledTimes(1);
  });

  it('answers 501: the dialog stays with "Not implemented by the emulator" and DeleteUserPool, the action disabled, "Delete" still on the page, and opened again it is disabled', async () => {
    describe_.mockResolvedValue(found());
    remove.mockRejectedValue(new RequestError({ kind: 'not-implemented', operation: 'DeleteUserPool' }));
    const { handOver } = openPage();
    await confirmDelete();
    expect(await screen.findByText('Not implemented by the emulator')).toBeInTheDocument();
    expect(screen.getByText(/DeleteUserPool/)).toBeInTheDocument();
    const actions = screen.getAllByRole('button', { name: 'Delete' });
    expect(actions.at(-1)).toBeDisabled();
    expect(handOver).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByPlaceholderText('delete')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await screen.findByText('Not implemented by the emulator');
    expect(screen.getAllByRole('button', { name: 'Delete' }).at(-1)).toBeDisabled();
    expect(remove).toHaveBeenCalledTimes(1);
  });
});
