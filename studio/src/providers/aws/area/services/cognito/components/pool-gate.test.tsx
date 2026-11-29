import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { describeUserPool, type PoolRead, type UserPool } from '../pool-api';
import { PoolGate } from './pool-gate';

vi.mock('../pool-api', async (load) => ({
  ...(await load<typeof import('../pool-api')>()),
  describeUserPool: vi.fn(),
}));

const ENGINE = 'http://127.0.0.1:8422';
const ID = 'us-east-1_abc123';
const read = vi.mocked(describeUserPool);
const pool: UserPool = {
  id: ID,
  name: 'Orders',
  passwordPolicy: {},
  usernameAttributes: [],
  aliasAttributes: [],
  autoVerifiedAttributes: [],
  tags: {},
  schema: [],
};
const CONNECTED: AreaConnection['result'] = {
  kind: 'connected',
  checkedAt: 0,
  emulator: { port: 9422, endpoint: 'https://127.0.0.1:9422' },
};

beforeEach(() => {
  read.mockReset();
});

function open(poolId = ID, result: AreaConnection['result'] = CONNECTED) {
  const child = vi.fn((context: { pool: UserPool }) => <p>content of {context.pool.name}</p>);
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <PoolGate connection={{ engineOrigin: ENGINE, result }} poolId={poolId}>
          {child}
        </PoolGate>
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return child;
}

it('shows "Loading user pool" while the read is out, and the child is not drawn', async () => {
  read.mockReturnValue(new Promise(() => undefined));
  const child = open();
  expect(screen.getByText('Loading user pool')).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(ID);
  expect(child).not.toHaveBeenCalled();
});

it('shows "User pool not found" with a link to the list for an id of no form, sending nothing', () => {
  open('create');
  // Shown, and said once in the page's polite region.
  expect(screen.getAllByText('User pool not found')[0]).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'User pools' })).toHaveAttribute('href', '/aws/cognito/user-pools');
  expect(read).not.toHaveBeenCalled();
});

it('shows "User pool not found" when the emulator does not hold the pool', async () => {
  read.mockResolvedValue({ kind: 'not-found', message: 'gone' } satisfies PoolRead);
  const child = open();
  expect(await screen.findByText('User pool not found')).toBeInTheDocument();
  expect(child).not.toHaveBeenCalled();
});

const EMULATOR = { port: 9422, endpoint: 'https://127.0.0.1:9422' };
const unreachable = (reason: 'not_started' | 'timeout'): AreaConnection['result'] => ({
  kind: 'emulator-unreachable',
  checkedAt: 0,
  emulator: EMULATOR,
  reason,
  message: '',
});
const refusal = (failure: RequestFailure): RequestFailure => failure;

const failures: [string, RequestFailure, AreaConnection['result'], RegExp][] = [
  [
    '501',
    refusal({ kind: 'not-implemented', operation: 'DescribeUserPool' }),
    CONNECTED,
    /Not implemented by the emulator/,
  ],
  [
    'access denied',
    refusal({ kind: 'access-denied', operation: 'DescribeUserPool', message: 'Not allowed.' }),
    CONNECTED,
    /Not allowed\./,
  ],
  [
    'the emulator not started',
    refusal({ kind: 'emulator-did-not-answer', operation: 'DescribeUserPool', message: 'down' }),
    unreachable('not_started'),
    /Not started on port 9422/,
  ],
  [
    'the emulator not answering',
    refusal({ kind: 'emulator-did-not-answer', operation: 'DescribeUserPool', message: 'slow' }),
    unreachable('timeout'),
    /Not answering at https:\/\/127\.0\.0\.1:9422/,
  ],
  [
    'the engine not answering',
    refusal({ kind: 'engine-did-not-answer', operation: 'DescribeUserPool' }),
    { kind: 'engine-unreachable', checkedAt: 0, lastEmulatorPort: undefined },
    /The EmuForge engine at http:\/\/127\.0\.0\.1:8422 is not answering/,
  ],
  [
    'another refusal',
    refusal({ kind: 'other', operation: 'DescribeUserPool', code: 'InternalErrorException', message: 'Boom.' }),
    CONNECTED,
    /InternalErrorException/,
  ],
];

it.each(failures)(
  'shows the read\'s failure state for %s, with "Retry" reading again',
  async (_, failure, result, text) => {
    read.mockRejectedValueOnce(new RequestError(failure)).mockResolvedValue({ kind: 'found', pool });
    const child = open(ID, result);
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(child).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('content of Orders')).toBeInTheDocument();
    expect(read).toHaveBeenCalledTimes(2);
  },
);

it('draws the child, given the pool, once the pool is read', async () => {
  read.mockResolvedValue({ kind: 'found', pool });
  const child = open();
  expect(await screen.findByText('content of Orders')).toBeInTheDocument();
  await waitFor(() => expect(child).toHaveBeenCalledWith(expect.objectContaining({ pool })));
  expect(screen.queryByText('Loading user pool')).not.toBeInTheDocument();
});
