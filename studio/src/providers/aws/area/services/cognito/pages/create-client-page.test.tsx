import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useRef } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import type { AreaConnection } from '../../../components/emulator-line';
import { PageFlashContext, type PageFlash } from '../../../components/page-flash';
import { PageResourcesContext } from '../../../components/page-resources';
import { createUserPoolClient } from '../clients-api';
import { describeUserPool, type PoolRead } from '../pool-api';
import { CreateClientPage } from './create-client-page';

vi.mock('../clients-api', async (load) => ({
  ...(await load<typeof import('../clients-api')>()),
  createUserPoolClient: vi.fn(),
}));
vi.mock('../pool-api', async (load) => ({
  ...(await load<typeof import('../pool-api')>()),
  describeUserPool: vi.fn(),
}));

const ENGINE = 'http://127.0.0.1:8436';
const CONNECTED: AreaConnection['result'] = {
  kind: 'connected',
  checkedAt: 0,
  emulator: { port: 9436, endpoint: 'https://127.0.0.1:9436' },
};
const POOL = 'us-east-1_abc123';
const CREATE_PATH = `/aws/cognito/user-pools/${POOL}/clients/create`;
const create = vi.mocked(createUserPoolClient);
const describe_ = vi.mocked(describeUserPool);
const found: PoolRead = {
  kind: 'found',
  pool: {
    id: POOL,
    name: 'Orders pool',
    passwordPolicy: {},
    usernameAttributes: [],
    aliasAttributes: [],
    autoVerifiedAttributes: [],
    tags: {},
    schema: [],
  },
};

beforeEach(() => {
  create.mockReset();
  describe_.mockReset().mockResolvedValue(found);
});

function renderPage(poolId = POOL) {
  const resources = vi.fn();
  const handOver = vi.fn<PageFlash['handOver']>();
  const startAt = `/aws/cognito/user-pools/${poolId}/clients/create`;
  function Area() {
    const root = useRef<HTMLDivElement>(null);
    const { pathname } = useLocation();
    return (
      <AreaRootContext.Provider value={root}>
        <div ref={root}>
          <div data-testid="path">{pathname}</div>
          <PageResourcesContext.Provider value={resources}>
            <PageFlashContext.Provider value={{ show: vi.fn(), handOver }}>
              {pathname === startAt && (
                <CreateClientPage
                  connection={{ engineOrigin: ENGINE, result: CONNECTED }}
                  params={{ pool_id: poolId }}
                />
              )}
            </PageFlashContext.Provider>
          </PageResourcesContext.Provider>
        </div>
      </AreaRootContext.Provider>
    );
  }
  render(
    <MemoryRouter initialEntries={[startAt]}>
      <QueryClientProvider client={new QueryClient()}>
        <Area />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return { resources, handOver };
}

const name = () => screen.findByRole('textbox', { name: /User pool client name/ });
const access = () => screen.getByRole('textbox', { name: 'Access token validity number' });
const submit = () => screen.getByRole('button', { name: 'Create user pool client' });
const path = () => screen.getByTestId('path').textContent;

describe('under the pool gate', () => {
  it('shows loading, then the form; the pool is read once', async () => {
    renderPage();
    expect(screen.getByText('Loading user pool')).toBeInTheDocument();
    expect(await name()).toBeInTheDocument();
    expect(describe_).toHaveBeenCalledExactlyOnceWith(ENGINE, POOL, expect.any(AbortSignal));
  });

  it('shows "User pool not found" for a pool the emulator does not hold and for an id of no form, with no form', async () => {
    describe_.mockResolvedValue({ kind: 'not-found' });
    renderPage();
    expect(await screen.findByText('User pool not found')).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: /User pool client name/ })).not.toBeInTheDocument();
  });

  it('shows the read\'s failure state with "Retry"', async () => {
    describe_.mockRejectedValue(new RequestError({ kind: 'not-implemented', operation: 'DescribeUserPool' }));
    renderPage();
    expect(await screen.findByText('Not implemented by the emulator')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });
});

it('opens with the title, the notice word and the starting values', async () => {
  const { resources } = renderPage();
  expect(await name()).toHaveValue('');
  expect(screen.getByRole('heading', { level: 1, name: 'Create user pool client' })).toBeInTheDocument();
  expect(resources).toHaveBeenCalledWith({ word: 'user pool clients' });
  expect(screen.getByRole('checkbox', { name: /Generate a client secret/ })).not.toBeChecked();
  expect(access()).toHaveValue('');
  expect(document.body).toHaveTextContent('Refresh token');
  expect(document.body).toHaveTextContent('User SRP');
});

it("shows the name rule's message and sends nothing for a name the rule refuses", async () => {
  renderPage();
  fireEvent.change(await name(), { target: { value: 'a/b' } });
  fireEvent.click(submit());
  expect(await screen.findByText('Use letters, digits, spaces and _ + = , . @ - only.')).toBeInTheDocument();
  expect(create).not.toHaveBeenCalled();
  expect(await name()).toHaveFocus();
});

it('says the range under a validity out of it (25 hours for an access token) and sends nothing', async () => {
  renderPage();
  fireEvent.change(await name(), { target: { value: 'short' } });
  fireEvent.change(access(), { target: { value: '25' } });
  fireEvent.click(submit());
  expect(await screen.findByText('Enter a whole number that is from 5 minutes to 1 day.')).toBeInTheDocument();
  expect(create).not.toHaveBeenCalled();
  expect(access()).toHaveFocus();
});

it('makes the client once and hands S10 of the answer\'s id over with "User pool client {name} created." and no secret', async () => {
  create.mockResolvedValue('abc123def456');
  const { handOver } = renderPage();
  fireEvent.change(await name(), { target: { value: ' Web app ' } });
  fireEvent.click(screen.getByRole('checkbox', { name: /Generate a client secret/ }));
  fireEvent.click(submit());
  fireEvent.click(submit());
  await waitFor(() => expect(handOver).toHaveBeenCalledOnce());
  expect(create).toHaveBeenCalledExactlyOnceWith(
    ENGINE,
    POOL,
    expect.objectContaining({ name: ' Web app ', generateSecret: true }),
    expect.any(AbortSignal),
  );
  const [to, items] = handOver.mock.calls[0] ?? [];
  expect(to).toBe(`/aws/cognito/user-pools/${POOL}/clients/abc123def456`);
  expect(items?.[0].type).toBe('success');
  const { container } = render(<>{items?.[0].content}</>);
  expect(container.textContent).toMatch(/^User pool client .*Web app.* created\.$/);
  expect(to).not.toMatch(/secret/i);
});

it("keeps every field and shows CreateUserPoolClient with the emulator's reason when refused", async () => {
  create.mockRejectedValue(
    new RequestError({
      kind: 'other',
      operation: 'CreateUserPoolClient',
      code: 'InvalidParameterException',
      message: 'Invalid range for token validity.',
    }),
  );
  const { handOver } = renderPage();
  fireEvent.change(await name(), { target: { value: 'Web' } });
  fireEvent.change(access(), { target: { value: '10' } });
  fireEvent.click(submit());
  expect(await screen.findByText(/Invalid range for token validity\./)).toBeInTheDocument();
  expect(screen.getByText(/CreateUserPoolClient failed/)).toBeInTheDocument();
  expect(await name()).toHaveValue('Web');
  expect(access()).toHaveValue('10');
  expect(handOver).not.toHaveBeenCalled();
  expect(submit()).toBeEnabled();
});

it('(501) stays open with what was entered, names CreateUserPoolClient and disables the action', async () => {
  create.mockRejectedValue(new RequestError({ kind: 'not-implemented', operation: 'CreateUserPoolClient' }));
  const { handOver } = renderPage();
  fireEvent.change(await name(), { target: { value: 'Web' } });
  fireEvent.click(submit());
  expect(await screen.findByText('Not implemented by the emulator')).toBeInTheDocument();
  expect(screen.getByText(/CreateUserPoolClient/)).toBeInTheDocument();
  expect(await name()).toHaveValue('Web');
  expect(submit()).toBeDisabled();
  expect(handOver).not.toHaveBeenCalled();
});

it('leaves "Cancel" at once for S8 with nothing changed', async () => {
  renderPage();
  await name();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(path()).toBe(`/aws/cognito/user-pools/${POOL}/clients`));
});

it('asks before "Cancel" discards a change: "Keep editing" keeps the form, "Discard" goes to S8', async () => {
  renderPage();
  fireEvent.change(await name(), { target: { value: 'Web' } });
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(await screen.findByText('Discard what you entered?')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
  await waitFor(() => expect(screen.queryByText('Discard what you entered?')).not.toBeInTheDocument());
  expect(path()).toBe(CREATE_PATH);
  expect(await name()).toHaveValue('Web');
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
  await waitFor(() => expect(path()).toBe(`/aws/cognito/user-pools/${POOL}/clients`));
});
