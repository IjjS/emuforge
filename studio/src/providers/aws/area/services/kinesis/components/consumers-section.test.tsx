import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { MemoryRouter } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import { creationDateText } from '../../../components/format-date';
import { PageFlashContext, type FlashResult } from '../../../components/page-flash';
import type { TokenPage } from '../../../components/use-token-listing';
import { deregisterConsumer, listConsumers, type ConsumerRow } from '../consumer-api';
import { StreamPage } from '../pages/stream-page';
import { listShards, listStreamTags } from '../stream-api';
import { readStream, type StreamRead } from '../streams-api';

vi.mock('../consumer-api', async (load) => ({
  ...(await load<typeof import('../consumer-api')>()),
  listConsumers: vi.fn(),
  deregisterConsumer: vi.fn(),
}));
vi.mock('../policy-api', async (load) => ({
  ...(await load<typeof import('../policy-api')>()),
  readResourcePolicy: async () => ({ kind: 'none' as const }),
}));
vi.mock('../stream-api', async (load) => ({
  ...(await load<typeof import('../stream-api')>()),
  listShards: vi.fn(),
  listStreamTags: vi.fn(),
}));
vi.mock('../streams-api', async (load) => ({
  ...(await load<typeof import('../streams-api')>()),
  readStream: vi.fn(),
}));

const list = vi.mocked(listConsumers);
const remove = vi.mocked(deregisterConsumer);
const summary = vi.mocked(readStream);
const engineOrigin = 'http://127.0.0.1:8323';
const connection = { engineOrigin, result: undefined };
const streamArn = 'arn:aws:kinesis:us-east-1:000000000000:stream/orders';
const streamPath = '/aws/kinesis/streams/stream';
const operation = 'ListStreamConsumers';
const first = {
  name: 'report-worker',
  arn: `${streamArn}/consumer/report-worker:1234`,
  status: 'ACTIVE',
  registeredAt: new Date('2026-12-05T00:00:01Z'),
};
const second = {
  name: 'index-worker',
  arn: `${streamArn}/consumer/index-worker:1235`,
  status: 'CREATING',
  registeredAt: new Date('2026-12-05T00:00:02Z'),
};

function found(status = 'ACTIVE'): StreamRead {
  return {
    found: true,
    stream: {
      name: 'orders',
      arn: streamArn,
      status,
      mode: 'PROVISIONED',
      createdAt: undefined,
      openShardCount: 1,
      retentionHours: 24,
      encryptionType: 'NONE',
      keyId: undefined,
      consumerCount: 2,
      maxRecordSizeInKiB: undefined,
      shardLevelMetrics: undefined,
    },
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

beforeEach(() => {
  vi.resetAllMocks();
  summary.mockResolvedValue(found());
  list.mockResolvedValue({ items: [] });
  remove.mockResolvedValue(undefined);
  vi.mocked(listShards).mockResolvedValue({ items: [] });
  vi.mocked(listStreamTags).mockResolvedValue([]);
});

function open() {
  function Area() {
    const root = useRef<HTMLDivElement>(null);
    const [result, setResult] = useState<FlashResult>();
    return (
      <div ref={root}>
        <AreaRootContext value={root}>
          <PageFlashContext value={{ show: setResult, handOver: () => undefined }}>
            {result?.map((item) => (
              <div key={item.type} role="status">
                {item.content}
              </div>
            ))}
            <StreamPage connection={connection} params={{}} />
          </PageFlashContext>
        </AreaRootContext>
      </div>
    );
  }

  render(
    <MemoryRouter initialEntries={[`${streamPath}?name=orders`]}>
      <QueryClientProvider client={new QueryClient()}>
        <Area />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

function consumerTable() {
  return within(screen.getByRole('table', { name: 'Consumers' }));
}

function consumerTableWrapper() {
  const table = createWrapper()
    .findAllTables()
    .find(
      (candidate) =>
        candidate.findHeaderSlot()?.findHeader()?.findHeadingText().getElement().textContent === 'Consumers',
    );
  if (table === undefined) throw new Error('Consumers table is missing');
  return table;
}

function consumerLink(name: string) {
  return screen.findByRole('link', { name });
}

it('shows each consumer with its link, status and registration date', async () => {
  list.mockResolvedValueOnce({ items: [first, second] });
  open();
  expect(await consumerLink(first.name)).toHaveAttribute(
    'href',
    `${streamPath}/consumer?stream=orders&name=${first.name}`,
  );
  expect(await consumerLink(second.name)).toHaveAttribute(
    'href',
    `${streamPath}/consumer?stream=orders&name=${second.name}`,
  );
  const header = consumerTableWrapper().findHeaderSlot()?.findHeader();
  expect(header?.findHeadingText().getElement()).toBeVisible();
  expect(header?.findCounter()?.getElement()).toHaveTextContent(/^\(2\)$/);
  const table = consumerTable();
  const [selection, name, status, registered] = table.getAllByRole('columnheader');
  expect(selection).toHaveAccessibleName('Consumer selection');
  expect(name).toHaveAccessibleName('Name');
  expect(status).toHaveAccessibleName('Status');
  expect(registered).toHaveAccessibleName('Registered');
  expect(table.getByText('Active')).toBeVisible();
  expect(table.getByText('Creating')).toBeVisible();
  expect(table.getByRole('cell', { name: creationDateText(first.registeredAt) })).toBeVisible();
  expect(table.getByRole('cell', { name: creationDateText(second.registeredAt) })).toBeVisible();
});

it('shows an unknown status as the emulator sent it', async () => {
  list.mockResolvedValueOnce({ items: [{ ...first, status: 'REPLAYING' }] });
  open();
  expect(await screen.findByText('REPLAYING')).toBeVisible();
});

it('reads the next page with the token and the same stream ARN', async () => {
  list.mockResolvedValueOnce({ items: [first], next: 'next-token' }).mockResolvedValueOnce({ items: [second] });
  open();
  expect(await consumerLink(first.name)).toBeVisible();
  expect(list).toHaveBeenNthCalledWith(1, engineOrigin, streamArn, undefined, expect.any(AbortSignal));
  const pagination = consumerTableWrapper().findPagination();
  if (pagination === null) throw new Error('Consumers pagination is missing');
  pagination.findNextPageButton().click();
  expect(await consumerLink(second.name)).toBeVisible();
  expect(screen.queryByRole('link', { name: first.name })).not.toBeInTheDocument();
  expect(list).toHaveBeenNthCalledWith(2, engineOrigin, streamArn, 'next-token', expect.any(AbortSignal));
});

it('shows loading before the first answer and offers registration when the list is empty', async () => {
  const page = deferred<TokenPage<ConsumerRow>>();
  list.mockReturnValueOnce(page.promise);
  open();
  expect(await screen.findByText('Loading consumers')).toBeVisible();
  await act(() => page.resolve({ items: [] }));
  expect(await screen.findByText('No consumers')).toBeVisible();
  expect(consumerTable().getByRole('link', { name: 'Register consumer' })).toHaveAttribute(
    'href',
    `${streamPath}/register-consumer?stream=orders`,
  );
});

it.each<[RequestFailure, RegExp]>([
  [
    { kind: 'other', operation, code: 'InvalidArgumentException', message: 'Invalid token' },
    /The consumers could not be read.*InvalidArgumentException: Invalid token/,
  ],
  [{ kind: 'not-implemented', operation }, /Not implemented by the emulator.*ListStreamConsumers/],
])('shows the read failure and retries the current page: %j', async (failure, text) => {
  list.mockRejectedValueOnce(new RequestError(failure)).mockResolvedValueOnce({ items: [first] });
  open();
  expect(await screen.findByRole('alert')).toHaveTextContent(text);
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await consumerLink(first.name)).toBeVisible();
  expect(list).toHaveBeenCalledTimes(2);
});

it.each(['CREATING', 'DELETING'])('waits to read consumers while the stream is %s', async (status) => {
  summary.mockResolvedValueOnce(found(status));
  open();
  expect(await screen.findByText('Consumers are read once the stream is active.')).toBeVisible();
  expect(list).not.toHaveBeenCalled();
});

it('links the header registration action to the active stream’s form', async () => {
  list.mockResolvedValueOnce({ items: [first] });
  open();
  await consumerLink(first.name);
  expect(screen.getByRole('link', { name: 'Register consumer' })).toHaveAttribute(
    'href',
    `${streamPath}/register-consumer?stream=orders`,
  );
});

it('lists consumers while updating and explains why registration is unavailable', async () => {
  summary.mockResolvedValueOnce(found('UPDATING'));
  list.mockResolvedValueOnce({ items: [first] });
  open();
  expect(await consumerLink(first.name)).toBeVisible();
  const register = screen.getByRole('link', { name: 'Register consumer' });
  expect(register).toHaveAttribute('aria-disabled', 'true');
  expect(register).toHaveAccessibleDescription('Consumers can be registered only while the stream is active.');
});

async function confirmDeregister() {
  const action = screen.getByRole('button', { name: 'Deregister' });
  expect(action).toBeDisabled();
  fireEvent.click(screen.getByRole('radio', { name: `Select ${first.name}` }));
  expect(action).toBeEnabled();
  fireEvent.click(action);
  const dialog = await screen.findByRole('dialog', { name: `Deregister consumer ${first.name}?` });
  expect(dialog).toHaveTextContent(`Consumer ${first.name} is removed from stream orders in your local emulator.`);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Deregister' }));
  return dialog;
}

it.each(['summary', 'list'])('keeps the flash and refreshed rows when the %s answers first', async (firstRead) => {
  const rereadSummary = deferred<StreamRead>();
  const rereadList = deferred<TokenPage<ConsumerRow>>();
  const remaining = { ...second, status: 'ACTIVE' };
  summary.mockResolvedValueOnce(found()).mockReturnValueOnce(rereadSummary.promise);
  list.mockResolvedValueOnce({ items: [first, remaining] }).mockReturnValueOnce(rereadList.promise);
  open();
  await consumerLink(first.name);
  const dialog = await confirmDeregister();
  expect(remove).toHaveBeenCalledExactlyOnceWith(engineOrigin, first.arn, expect.any(AbortSignal));
  const flash = await screen.findByText(`Consumer ${first.name} deregistered.`);
  expect(dialog).not.toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Consumers' })).toBeVisible();
  expect(screen.queryByText('Loading stream')).not.toBeInTheDocument();
  await waitFor(() => {
    expect(summary).toHaveBeenCalledTimes(2);
    expect(list).toHaveBeenCalledTimes(2);
  });

  if (firstRead === 'summary') {
    await act(() => rereadSummary.resolve(found()));
    expect(screen.getByText('Loading consumers')).toBeVisible();
    expect(flash).toBeVisible();
    await act(() => rereadList.resolve({ items: [remaining] }));
  } else {
    await act(() => rereadList.resolve({ items: [remaining] }));
    expect(await consumerLink(remaining.name)).toBeVisible();
    expect(flash).toBeVisible();
    await act(() => rereadSummary.resolve(found()));
  }

  expect(await consumerLink(remaining.name)).toBeVisible();
  expect(screen.queryByRole('link', { name: first.name })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Deregister' })).toBeDisabled();
  expect(screen.getByRole('radio', { name: `Select ${remaining.name}` })).not.toBeChecked();
  expect(flash).toBeVisible();
});
