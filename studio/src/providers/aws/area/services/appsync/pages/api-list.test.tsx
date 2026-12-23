import {
  AppSyncClient,
  GetGraphqlApiCommand,
  ListGraphqlApisCommand,
  type GraphqlApi,
  type ListGraphqlApisCommandOutput,
} from '@aws-sdk/client-appsync';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import { preloadArea } from '../../../../../../test/area-preload';
import { advance, connectedTo, FakeEngine, present, renderApp } from '../../../../../../test/home-test-kit';
import { GRAPHQL_APIS_PATH } from '../paths';

await preloadArea(() => import('../../../index'));

const list =
  vi.fn<(input: ListGraphqlApisCommand['input'], signal: AbortSignal) => Promise<ListGraphqlApisCommandOutput>>();

let engine: FakeEngine;

beforeEach(() => {
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  engine = new FakeEngine();
  engine.healthAnswers = [connectedTo('local')];
  vi.stubGlobal('fetch', engine.fetch);
  list.mockReset();
  vi.spyOn(
    AppSyncClient.prototype as {
      send: (
        command: ListGraphqlApisCommand | GetGraphqlApiCommand,
        options: { abortSignal: AbortSignal },
      ) => Promise<unknown>;
    },
    'send',
  ).mockImplementation((command, { abortSignal }) => {
    return command instanceof ListGraphqlApisCommand
      ? list(command.input, abortSignal)
      : Promise.resolve({ $metadata: {}, graphqlApi: { apiId: command.input.apiId } });
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function page(graphqlApis: GraphqlApi[] = [], nextToken?: string): ListGraphqlApisCommandOutput {
  return { $metadata: {}, graphqlApis, nextToken };
}

function named(name: string, nextToken?: string) {
  return page([{ name, apiId: `id-${name}` }], nextToken);
}

function hold() {
  let resolve!: (value: ListGraphqlApisCommandOutput) => void;
  const pending = new Promise<ListGraphqlApisCommandOutput>((settle) => {
    resolve = settle;
  });
  return { pending, resolve };
}

function inputs() {
  return list.mock.calls.map(([input]) => input);
}

function press(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}

it('shows loading, reads ten without filters, then offers the empty guidance', async () => {
  const first = hold();
  list.mockReturnValueOnce(first.pending);
  renderApp(GRAPHQL_APIS_PATH);
  expect(await screen.findByText('Loading GraphQL APIs')).toBeInTheDocument();
  await waitFor(() => expect(inputs()).toEqual([{ maxResults: 10 }]));
  await act(() => first.resolve(page()));
  expect(await screen.findByText('No GraphQL APIs')).toBeInTheDocument();
  expect(screen.getByText('Create a GraphQL API to see it here.')).toBeInTheDocument();
});

it('shows five columns for GraphQL and merged APIs', async () => {
  list.mockResolvedValue(
    page([
      { name: 'Catalog', apiId: 'standalone', apiType: 'GRAPHQL', visibility: 'GLOBAL', authenticationType: 'API_KEY' },
      { name: 'Gateway', apiId: 'merged', apiType: 'MERGED', visibility: 'PRIVATE', authenticationType: 'AWS_IAM' },
    ]),
  );
  renderApp(GRAPHQL_APIS_PATH);
  await screen.findByRole('row', { name: /Catalog/ });
  expect(screen.getByRole('row', { name: /Gateway/ })).toBeInTheDocument();
  const table = present(createWrapper().findTable(), 'GraphQL APIs table');
  const columns = table.findColumnHeaders();
  expect(columns.map((cell) => cell.getElement().textContent)).toEqual([
    'API name',
    'API ID',
    'Type',
    'Visibility',
    'Primary authorization',
  ]);
  const cells = (row: number) =>
    columns.map((_, column) => table.findBodyCell(row, column + 1)?.getElement().textContent);
  expect(cells(1)).toEqual(['Catalog', 'standalone', 'GRAPHQL', 'GLOBAL', 'API_KEY']);
  expect(cells(2)).toEqual(['Gateway', 'merged', 'MERGED', 'PRIVATE', 'AWS_IAM']);
});

it.each([
  ['one', 'Shared'],
  ['two', 'Shared'],
  ['empty', 'Unnamed API'],
  ['white/%2F', '\\u0020\\t\\u0020'],
])('opens %s independently of how its name is displayed', async (id, label) => {
  list.mockResolvedValue(
    page([
      { name: 'Shared', apiId: 'one' },
      { name: 'Shared', apiId: 'two' },
      { name: '', apiId: 'empty' },
      { name: ' \t ', apiId: 'white/%2F' },
    ]),
  );
  const { router } = renderApp(GRAPHQL_APIS_PATH);
  await screen.findByRole('cell', { name: id });
  const table = present(createWrapper().findTable(), 'GraphQL APIs table');
  const row = table
    .findRows()
    .findIndex((_, index) => table.findBodyCell(index + 1, 2)?.getElement().textContent === id);
  expect(row).toBeGreaterThanOrEqual(0);
  const link = present(table.findBodyCell(row + 1, 1)?.findLink(), 'API name link').getElement();
  expect(link).toHaveAccessibleName(label);
  const path = `${GRAPHQL_APIS_PATH}/${encodeURIComponent(id)}`;
  expect(link).toHaveAttribute('href', path);
  fireEvent.click(link);
  expect(await screen.findByRole('heading', { level: 1, name: id })).toBeInTheDocument();
  expect(router.state.location.pathname).toBe(path);
});

it('follows the exact token, ends pagination, and rereads when moving back', async () => {
  const token = ' opaque+/1= ';
  list
    .mockResolvedValueOnce(named('first', token))
    .mockResolvedValueOnce(named('second'))
    .mockResolvedValueOnce(named('first-now'));
  renderApp(GRAPHQL_APIS_PATH);
  await screen.findByRole('link', { name: 'first' });
  press('Next page');
  await screen.findByRole('link', { name: 'second' });
  expect(screen.getByRole('button', { name: 'Next page' })).toHaveAttribute('aria-disabled', 'true');
  press('Previous page');
  expect(await screen.findByRole('link', { name: 'first-now' })).toBeInTheDocument();
  expect(inputs()).toEqual([{ maxResults: 10 }, { maxResults: 10, nextToken: token }, { maxResults: 10 }]);
});

it('starts over on Refresh and shows external changes on the first page', async () => {
  list
    .mockResolvedValueOnce(named('first', 'next'))
    .mockResolvedValueOnce(named('second'))
    .mockResolvedValueOnce(named('outside'));
  renderApp(GRAPHQL_APIS_PATH);
  await screen.findByRole('link', { name: 'first' });
  press('Next page');
  await screen.findByRole('link', { name: 'second' });
  press('Refresh');
  expect(await screen.findByRole('link', { name: 'outside' })).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'second' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Next page' })).not.toBeInTheDocument();
  expect(inputs()).toEqual([{ maxResults: 10 }, { maxResults: 10, nextToken: 'next' }, { maxResults: 10 }]);
});

it('ignores a page that answers after the current page', async () => {
  const older = hold();
  list
    .mockResolvedValueOnce(named('first', 'next'))
    .mockReturnValueOnce(older.pending)
    .mockResolvedValueOnce(named('current'));
  renderApp(GRAPHQL_APIS_PATH);
  await screen.findByRole('link', { name: 'first' });
  press('Next page');
  await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  press('Previous page');
  await screen.findByRole('link', { name: 'current' });
  await act(() => older.resolve(named('obsolete', 'obsolete-token')));
  expect(list.mock.calls[1]?.[1].aborted).toBe(true);
  expect(screen.queryByRole('link', { name: 'obsolete' })).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'current' })).toBeInTheDocument();
});

it('starts a new first page without old rows or tokens when the target changes', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  engine.healthAnswers = [connectedTo('local'), connectedTo('second')];
  const current = hold();
  list
    .mockResolvedValueOnce(named('before', 'next'))
    .mockResolvedValueOnce(named('old-target'))
    .mockReturnValueOnce(current.pending);
  renderApp(GRAPHQL_APIS_PATH);
  await advance();
  expect(screen.getByRole('link', { name: 'before' })).toBeInTheDocument();
  press('Next page');
  await advance();
  expect(screen.getByRole('link', { name: 'old-target' })).toBeInTheDocument();

  await advance(5_000);
  expect(screen.queryByRole('link', { name: 'old-target' })).not.toBeInTheDocument();
  expect(screen.getByText('Loading GraphQL APIs')).toBeInTheDocument();
  await act(() => current.resolve(named('new-target')));
  await advance();
  expect(screen.getByRole('link', { name: 'new-target' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Next page' })).not.toBeInTheDocument();
  expect(inputs()).toEqual([{ maxResults: 10 }, { maxResults: 10, nextToken: 'next' }, { maxResults: 10 }]);
});

const operation = 'ListGraphqlApis';
const failures: { failure: RequestFailure; text: string }[] = [
  { failure: { kind: 'access-denied', operation, message: 'outside policy' }, text: 'Access denied' },
  {
    failure: { kind: 'other', operation, code: 'BadRequestException', message: 'invalid token' },
    text: 'BadRequestException: invalid token',
  },
  {
    failure: { kind: 'engine-did-not-answer', operation },
    text: 'The EmuForge engine is not answering. Check the engine connection.',
  },
  {
    failure: { kind: 'emulator-did-not-answer', operation, message: 'timed out' },
    text: 'The emulator is not answering. Check the emulator connection.',
  },
];

it.each(failures)('shows $failure.kind with operation and recovery', async ({ failure, text }) => {
  list.mockRejectedValueOnce(new RequestError(failure));
  renderApp(GRAPHQL_APIS_PATH);
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent(text);
  expect(alert).toHaveTextContent(operation);
  if ('message' in failure) expect(alert).toHaveTextContent(failure.message ?? '');
  expect(within(alert).getByRole('button', { name: 'Retry' })).toBeEnabled();
  expect(screen.queryByText('No GraphQL APIs')).not.toBeInTheDocument();
  expect(list).toHaveBeenCalledTimes(1);
});

it('marks ListGraphqlApis unavailable following a 501', async () => {
  list.mockRejectedValueOnce({ name: 'NotImplemented', $metadata: { httpStatusCode: 501 } });
  renderApp(GRAPHQL_APIS_PATH);
  expect(await screen.findByText('Not implemented by the emulator')).toBeInTheDocument();
  expect(screen.getByText(/501 Not Implemented for ListGraphqlApis/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Refresh' })).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  expect(screen.queryByText('No GraphQL APIs')).not.toBeInTheDocument();
});

it('reads fresh rows after retrying an ordinary refusal', async () => {
  list
    .mockRejectedValueOnce(new RequestError({ kind: 'other', operation, code: 'HTTP 503' }))
    .mockResolvedValueOnce(named('recovered'));
  renderApp(GRAPHQL_APIS_PATH);
  fireEvent.click(within(await screen.findByRole('alert')).getByRole('button', { name: 'Retry' }));
  expect(await screen.findByRole('link', { name: 'recovered' })).toBeInTheDocument();
  expect(inputs()).toEqual([{ maxResults: 10 }, { maxResults: 10 }]);
});
