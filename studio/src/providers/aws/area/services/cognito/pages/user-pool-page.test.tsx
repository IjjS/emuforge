import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useRef } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import { AreaLayout } from '../../../area-layout';
import { AreaRootContext } from '../../../area-root';
import type { AreaConnection } from '../../../components/emulator-line';
import { PageFlashContext, type PageFlash } from '../../../components/page-flash';
import { PageResourcesContext } from '../../../components/page-resources';
import type { TokenPage } from '../../../components/use-token-listing';
import { USER_POOLS_PATH, userPoolPath } from '../paths';
import { describeUserPool, type PoolRead, type UserPool } from '../pool-api';
import { deleteUserPool, listUserPools, type PoolRow } from '../pools-api';
import { UserPoolPage } from './user-pool-page';

vi.mock('../pool-api', async (load) => ({
  ...(await load<typeof import('../pool-api')>()),
  describeUserPool: vi.fn(),
}));
vi.mock('../pools-api', async (load) => ({
  ...(await load<typeof import('../pools-api')>()),
  deleteUserPool: vi.fn(),
  listUserPools: vi.fn(),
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
const list = vi.mocked(listUserPools);
const page = createWrapper();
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

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  describe_.mockReset();
  remove.mockReset().mockResolvedValue(undefined);
  list.mockReset().mockResolvedValue({ items: [] });
});

afterEach(() => vi.unstubAllGlobals());

function openPage(poolId = ID, result: AreaConnection['result'] = CONNECTED) {
  const resources = vi.fn();
  const handOver = vi.fn<PageFlash['handOver']>();
  function Area() {
    const root = useRef<HTMLDivElement>(null);
    return (
      <AreaRootContext.Provider value={root}>
        <div ref={root}>
          <PageResourcesContext.Provider value={resources}>
            <PageFlashContext.Provider value={{ show: vi.fn(), handOver }}>
              <UserPoolPage connection={{ engineOrigin: ENGINE, result }} params={{ pool_id: poolId }} />
            </PageFlashContext.Provider>
          </PageResourcesContext.Provider>
        </div>
      </AreaRootContext.Provider>
    );
  }
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <Area />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return { resources, handOver };
}

/** The page under the area's layout and router, so a hand-over reaches its destination and the area's flash. */
function openArea() {
  function Area() {
    const { pathname } = useLocation();
    const changes = useRef({ path: pathname, count: 0 });
    if (changes.current.path !== pathname) changes.current = { path: pathname, count: changes.current.count + 1 };
    return (
      <>
        <output aria-label="Address">{pathname}</output>
        <AreaLayout
          connection={{ engineOrigin: ENGINE, result: CONNECTED }}
          headerSelector="#studio-header"
          onContentTarget={vi.fn()}
          onPageTitle={vi.fn()}
          routeChanges={changes.current.count}
        />
      </>
    );
  }
  render(
    <MemoryRouter initialEntries={[userPoolPath(ID)]}>
      <QueryClientProvider client={new QueryClient()}>
        <Area />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

const headingText = () => page.findContentLayout()?.findHeader()?.findHeader()?.findHeadingText()?.getElement();
const button = (name: string) => screen.getByRole('button', { name });
const link = (name: string) => screen.getByRole('link', { name });
const poolHeading = () => waitFor(() => expect(headingText()).toHaveTextContent('Orders pool'));

describe('under the pool gate', () => {
  it('shows loading, then the pool titled by its name, with the notice word "user pools"', async () => {
    describe_.mockResolvedValue(found());
    const { resources } = openPage();
    expect(resources).toHaveBeenCalledWith({ word: 'user pools' });
    expect(screen.getByText('Loading user pool')).toBeInTheDocument();
    expect(headingText()).toHaveTextContent(ID);
    await poolHeading();
    expect(describe_).toHaveBeenCalledExactlyOnceWith(ENGINE, ID, expect.any(AbortSignal));
  });

  it('shows "User pool not found" for a pool the emulator does not hold', async () => {
    describe_.mockResolvedValue({ kind: 'not-found' });
    openPage();
    expect(await screen.findByText('User pool not found')).toBeInTheDocument();
    expect(describe_).toHaveBeenCalledOnce();
    expect(screen.queryByRole('link', { name: 'Users' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
  });

  it('shows "User pool not found" for an id of no form, with nothing sent', () => {
    openPage('nope');
    expect(screen.getAllByText('User pool not found')[0]).toBeInTheDocument();
    expect(describe_).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
  });

  it('shows the read\'s 501 with DescribeUserPool and no action of the page, "Retry" reading again', async () => {
    describe_
      .mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation: 'DescribeUserPool' }))
      .mockResolvedValue(found());
    openPage();
    expect(await screen.findByText('Not implemented by the emulator')).toBeInTheDocument();
    expect(screen.getByText(/DescribeUserPool/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    fireEvent.click(button('Retry'));
    await poolHeading();
    expect(describe_).toHaveBeenCalledTimes(2);
  });

  it('shows the read\'s refusal with its reason, "Retry" reading again', async () => {
    describe_
      .mockRejectedValueOnce(
        new RequestError({ kind: 'access-denied', operation: 'DescribeUserPool', message: 'Not allowed.' }),
      )
      .mockResolvedValue(found());
    openPage();
    expect(await screen.findByText(/Not allowed\./)).toBeInTheDocument();
    fireEvent.click(button('Retry'));
    await poolHeading();
  });
});

it('links "Users" and "User pool clients" to S5 and S8 of the pool, and "Refresh" reads the pool again', async () => {
  describe_.mockResolvedValue(found());
  openPage();
  await poolHeading();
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
  await poolHeading();
  expect(link('Edit')).toHaveAttribute('href', `/aws/cognito/user-pools/${ID}/edit`);
});

it.each(['ON', 'OPTIONAL'])(
  'draws "Edit" unavailable, with its reason and leading nowhere, with MFA %s',
  async (mfa) => {
    describe_.mockResolvedValue(found({ mfa }));
    openPage();
    await poolHeading();
    expect(screen.queryByRole('link', { name: 'Edit' })).not.toBeInTheDocument();
    const edit = button('Edit');
    expect(edit).toHaveAttribute('aria-disabled', 'true');
    expect(edit).not.toHaveAttribute('href');
    expect(edit).toHaveAccessibleDescription(
      'Studio cannot edit this user pool yet. Multi-factor authentication is on for this user pool.',
    );
    fireEvent.click(edit);
    expect(headingText()).toHaveTextContent('Orders pool');
  },
);

describe('"Delete"', () => {
  const dialog = () => {
    const modal = page.findModal();
    if (!modal?.isVisible()) throw new Error('Delete confirmation is missing');
    return modal;
  };
  type Dialog = ReturnType<typeof dialog>;

  const dialogButton = (modal: Dialog, label: string) => {
    const found_ = modal
      .findFooter()
      ?.findAllButtons()
      .find((item) => item.findTextRegion()?.getElement().textContent === label);
    if (!found_) throw new Error(`Delete confirmation button missing: ${label}`);
    return found_.getElement();
  };

  async function openDialog() {
    await poolHeading();
    fireEvent.click(button('Delete'));
    return waitFor(dialog);
  }

  function confirm(modal: Dialog) {
    const input = modal.findContent().findInput()?.findNativeInput().getElement();
    if (!input) throw new Error('Delete confirmation field is missing');
    fireEvent.change(input, { target: { value: 'delete' } });
    fireEvent.click(dialogButton(modal, 'Delete'));
  }

  it('opens the delete dialog, told whether protection is on, and "Cancel" closes it', async () => {
    describe_.mockResolvedValue(found({ deletionProtection: 'ACTIVE' }));
    openPage();
    const modal = await openDialog();
    expect(modal.findContent().findAlert()?.getElement()).toHaveTextContent(/Deletion protection is on\./);
    expect(modal.findContent().getElement()).toHaveTextContent(`User pool ID ${ID}`);
    fireEvent.click(dialogButton(modal, 'Cancel'));
    await waitFor(() => expect(page.findModal()).toBeNull());
  });

  it('says nothing of protection when it is off', async () => {
    describe_.mockResolvedValue(found());
    openPage();
    const modal = await openDialog();
    expect(modal.findContent().getElement()).toHaveTextContent(/To confirm, type delete\./);
    expect(modal.findContent().findAlert()).toBeNull();
  });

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
    const modal = await openDialog();
    confirm(modal);
    await waitFor(() => expect(modal.findContent().getElement()).toHaveTextContent(/Deletion protection is active\./));
    expect(page.findModal()?.isVisible()).toBe(true);
    expect(handOver).not.toHaveBeenCalled();
    expect(headingText()).toHaveTextContent('Orders pool');
  });

  it('deleted, hands S1 over with "User pool {name} deleted." and asks for no read of the pool after it', async () => {
    describe_.mockResolvedValue(found());
    const { handOver } = openPage();
    confirm(await openDialog());
    await waitFor(() => expect(handOver).toHaveBeenCalledOnce());
    expect(remove).toHaveBeenCalledExactlyOnceWith(ENGINE, ID, expect.any(AbortSignal));
    expect(handOver.mock.calls[0]?.[0]).toBe(USER_POOLS_PATH);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(describe_).toHaveBeenCalledTimes(1);
  });

  it('answers 501: the dialog stays with "Not implemented by the emulator" and DeleteUserPool, the action disabled, "Delete" still on the page, and opened again it is disabled and sends nothing', async () => {
    describe_.mockResolvedValue(found());
    remove.mockRejectedValue(new RequestError({ kind: 'not-implemented', operation: 'DeleteUserPool' }));
    const { handOver } = openPage();
    const first = await openDialog();
    confirm(first);
    await waitFor(() =>
      expect(first.findContent().findAlert()?.findHeader()?.getElement()).toHaveTextContent(
        'Not implemented by the emulator',
      ),
    );
    expect(first.findContent().findAlert()?.getElement()).toHaveTextContent(/DeleteUserPool/);
    expect(dialogButton(first, 'Delete')).toBeDisabled();
    expect(handOver).not.toHaveBeenCalled();
    fireEvent.click(dialogButton(first, 'Cancel'));
    await waitFor(() => expect(page.findModal()).toBeNull());
    expect(button('Delete')).toBeEnabled();
    fireEvent.click(button('Delete'));
    const next = await waitFor(dialog);
    const alert = next.findContent().findAlert();
    expect(alert?.findHeader()?.getElement()).toHaveTextContent('Not implemented by the emulator');
    expect(alert?.getElement()).toHaveTextContent(/DeleteUserPool/);
    confirm(next);
    expect(dialogButton(next, 'Delete')).toBeDisabled();
    expect(remove).toHaveBeenCalledTimes(1);
    expect(handOver).not.toHaveBeenCalled();
  });

  describe('under the area, S1 opens with the result', () => {
    const flash = () => page.findFlashbar()?.findItemsByType('success')[0]?.findContent()?.getElement().textContent;

    it.each(['answers', 'fails'])('and the flash stays while the list read loads and then %s', async (outcome) => {
      describe_.mockResolvedValue(found());
      const reading = deferred<TokenPage<PoolRow>>();
      list.mockReturnValueOnce(reading.promise);
      openArea();
      confirm(await openDialog());
      await waitFor(() => expect(screen.getByLabelText('Address').textContent).toBe(USER_POOLS_PATH));
      await waitFor(() => expect(page.findTable()?.findLoadingText()?.getElement()).toHaveTextContent('Loading'));
      expect(flash()).toBe('User pool Orders pool deleted.');
      if (outcome === 'answers') {
        await act(async () => reading.resolve({ items: [{ id: 'us-east-1_zzz999', name: 'Other pool' }] }));
        await waitFor(() => expect(page.findTable()?.findRows()).toHaveLength(1));
      } else {
        await act(async () =>
          reading.reject(
            new RequestError({ kind: 'access-denied', operation: 'ListUserPools', message: 'Not allowed.' }),
          ),
        );
        await waitFor(() => expect(page.findTable()?.findEmptySlot()?.findButton()).not.toBeNull());
      }
      expect(flash()).toBe('User pool Orders pool deleted.');
      expect(describe_).toHaveBeenCalledTimes(1);
      expect(page.findModal()).toBeNull();
    });
  });
});
