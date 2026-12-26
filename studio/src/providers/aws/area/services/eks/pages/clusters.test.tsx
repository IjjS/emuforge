import { EKSClient, type ListClustersCommand, type ListClustersResponse } from '@aws-sdk/client-eks';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createRef } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import { ClustersPage } from './clusters';

// The page is mounted by itself: the service's folder registers its screens in a unit of its own.

const ENGINE = 'http://127.0.0.1:9951';
const OTHER_ENGINE = 'http://127.0.0.1:9952';

const list = vi.fn<(input: ListClustersCommand['input'], signal: AbortSignal) => Promise<ListClustersResponse>>();
const operations: string[] = [];

beforeEach(() => {
  list.mockReset();
  operations.length = 0;
  vi.spyOn(
    EKSClient.prototype as unknown as {
      send: (command: ListClustersCommand, options: { abortSignal: AbortSignal }) => Promise<unknown>;
    },
    'send',
  ).mockImplementation((command, { abortSignal }) => {
    operations.push(command.constructor.name);
    return list(command.input, abortSignal);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

function Address() {
  return <output aria-label="Address">{useLocation().pathname}</output>;
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const root = createRef<HTMLDivElement>();
  const tree = (engineOrigin: string) => (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <AreaRootContext value={root}>
          <div ref={root}>
            <ClustersPage connection={{ result: undefined, engineOrigin }} />
            <Address />
          </div>
        </AreaRootContext>
      </MemoryRouter>
    </QueryClientProvider>
  );
  const view = render(tree(ENGINE));
  return { ...view, switchTo: (engineOrigin: string) => view.rerender(tree(engineOrigin)) };
}

function hold() {
  let resolve!: (value: ListClustersResponse) => void;
  const pending = new Promise<ListClustersResponse>((settle) => {
    resolve = settle;
  });
  return { pending, answer: (value: ListClustersResponse) => act(async () => resolve(value)) };
}

const inputs = () => list.mock.calls.map(([input]) => input);
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const FIRST = { include: ['all'], maxResults: 25 };

const table = () => {
  const found = createWrapper().findTable();
  if (found === null) throw new Error('No table is shown.');
  return found;
};

async function choosePageSize(size: number) {
  const preferences = table().findCollectionPreferences();
  preferences?.findTriggerButton().click();
  await waitFor(() => expect(preferences?.findModal()).not.toBeNull());
  const modal = preferences?.findModal();
  const option = modal
    ?.findPageSizePreference()
    ?.findOptions()
    .map((radio) => radio.findNativeInput())
    .find((input) => input.getElement().value === String(size));
  expect(option).toBeDefined();
  option?.click();
  modal?.findConfirmButton()?.click();
}

it('shows loading, then the empty list and both ways to add a cluster', async () => {
  const first = hold();
  list.mockReturnValueOnce(first.pending);
  renderPage();
  await waitFor(() => expect(table().findLoadingText()?.getElement()).toHaveTextContent('Loading clusters'));
  await first.answer({ clusters: [] });

  expect(await screen.findByText('No clusters')).toBeInTheDocument();
  expect(screen.getByText('Create a cluster or register one to see it here.')).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 1, name: 'Clusters' })).toBeInTheDocument();
  expect(screen.getByText('Includes registered clusters.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Create cluster' })).toHaveAttribute('href', '/aws/eks/clusters/create');
  const register = screen.getByRole('link', { name: 'Register cluster' });
  expect(register).toHaveAttribute('href', '/aws/eks/clusters/register');
  fireEvent.click(register);
  expect(screen.getByLabelText('Address')).toHaveTextContent('/aws/eks/clusters/register');
});

it('pages by the tokens, links each name to its cluster and asks nothing per row', async () => {
  list.mockImplementation(async ({ nextToken }) =>
    nextToken === undefined ? { clusters: ['orders', 'create'], nextToken: 'n1' } : { clusters: ['billing'] },
  );
  renderPage();
  expect(await screen.findByRole('link', { name: 'orders' })).toHaveAttribute('href', '/aws/eks/clusters/name/orders');
  expect(screen.getByRole('link', { name: 'create' })).toHaveAttribute('href', '/aws/eks/clusters/name/create');
  expect(table().findColumnHeaders()).toHaveLength(1);

  press('Next page');
  expect(await screen.findByRole('link', { name: 'billing' })).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'orders' })).not.toBeInTheDocument();
  press('Previous page');
  expect(await screen.findByRole('link', { name: 'orders' })).toBeInTheDocument();
  press('Next page');
  await screen.findByRole('link', { name: 'billing' });
  press('Refresh');
  expect(await screen.findByRole('link', { name: 'orders' })).toBeInTheDocument();

  const next = { ...FIRST, nextToken: 'n1' };
  expect(inputs()).toEqual([FIRST, next, FIRST, next, FIRST]);
  expect(new Set(operations)).toEqual(new Set(['ListClustersCommand']));
});

it('starts from the first page in the chosen size and keeps it on every page', async () => {
  list.mockImplementation(async ({ nextToken }) =>
    nextToken === undefined ? { clusters: ['orders'], nextToken: 'n1' } : { clusters: ['billing'] },
  );
  renderPage();
  await screen.findByRole('link', { name: 'orders' });
  press('Next page');
  await screen.findByRole('link', { name: 'billing' });

  await choosePageSize(4);
  await screen.findByRole('link', { name: 'orders' });
  press('Next page');
  await screen.findByRole('link', { name: 'billing' });
  press('Previous page');
  await screen.findByRole('link', { name: 'orders' });
  press('Refresh');
  await waitFor(() => expect(list).toHaveBeenCalledTimes(6));

  const small = { include: ['all'], maxResults: 4 };
  expect(inputs()).toEqual([FIRST, { ...FIRST, nextToken: 'n1' }, small, { ...small, nextToken: 'n1' }, small, small]);
});

it('says a further page is empty without calling the list empty', async () => {
  list.mockResolvedValueOnce({ clusters: ['orders'], nextToken: 'n1' }).mockResolvedValueOnce({ clusters: [] });
  renderPage();
  await screen.findByRole('link', { name: 'orders' });
  press('Next page');
  expect(await screen.findByText('No clusters on this page')).toBeInTheDocument();
  expect(screen.queryByText('No clusters')).not.toBeInTheDocument();
  list.mockResolvedValueOnce({ clusters: ['orders'], nextToken: 'n1' });
  press('Previous');
  expect(await screen.findByRole('link', { name: 'orders' })).toBeInTheDocument();
});

it('starts another target from its first page and drops the late answer of the one before', async () => {
  list.mockResolvedValueOnce({ clusters: ['orders'], nextToken: 'n1' });
  const { switchTo } = renderPage();
  await screen.findByRole('link', { name: 'orders' });
  const late = hold();
  list.mockReturnValueOnce(late.pending);
  press('Next page');
  await waitFor(() => expect(list).toHaveBeenCalledTimes(2));

  list.mockResolvedValueOnce({ clusters: ['elsewhere'] });
  switchTo(OTHER_ENGINE);
  expect(await screen.findByRole('link', { name: 'elsewhere' })).toBeInTheDocument();
  expect(list.mock.calls[1]?.[1].aborted).toBe(true);
  await late.answer({ clusters: ['late'], nextToken: 'n2' });
  expect(screen.queryByRole('link', { name: 'late' })).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'orders' })).not.toBeInTheDocument();
  expect(inputs()[2]).toEqual(FIRST);
});

const operation = 'ListClusters';
const failures: [string, RequestFailure, string[]][] = [
  ['denied', { kind: 'access-denied', operation, message: 'No policy allows it.' }, ['No policy allows it.']],
  [
    'left unanswered by the engine',
    { kind: 'engine-did-not-answer', operation },
    ['The engine is not answering. Start the engine and retry.'],
  ],
  [
    'left unanswered by the emulator',
    { kind: 'emulator-did-not-answer', operation, message: 'Connection refused' },
    ['The emulator is not answering. Check the emulator and retry.', 'Connection refused'],
  ],
  [
    'refused for another reason',
    { kind: 'other', operation, code: 'ServerException', message: 'It broke.' },
    ['ServerException', 'It broke.'],
  ],
];

it.each(failures)('a list %s says why and is read again on Retry', async (_case, failure, texts) => {
  list.mockRejectedValueOnce(new RequestError(failure)).mockResolvedValueOnce({ clusters: ['orders'] });
  renderPage();
  const alert = await screen.findByRole('alert');
  for (const text of [operation, ...texts]) expect(alert).toHaveTextContent(text);
  expect(screen.queryByText('No clusters')).not.toBeInTheDocument();

  press('Retry');
  expect(await screen.findByRole('link', { name: 'orders' })).toBeInTheDocument();
  expect(inputs()).toEqual([FIRST, FIRST]);
});

it('names an operation the emulator does not implement and offers no retry', async () => {
  list.mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation }));
  renderPage();
  expect(await screen.findByText('Not implemented by the emulator')).toBeInTheDocument();
  expect(screen.getByText(/ListClusters/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Refresh' })).toBeDisabled();
});
