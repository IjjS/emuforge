import { DescribeLimitsCommand, KinesisClient } from '@aws-sdk/client-kinesis';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { DESCRIBE_LIMITS } from '../limits-api';
import { useAccountLimits } from '../limits-queries';
import { AccountLimits } from './account-limits';

const connection: AreaConnection = { engineOrigin: 'http://127.0.0.1:8310', result: undefined };
const firstAnswer = {
  OpenShardCount: 0,
  ShardLimit: 84,
  OnDemandStreamCount: 6,
  OnDemandStreamCountLimit: 45,
  ChannelCount: 9,
  ChannelCountLimit: 23,
};
type Send = (command: DescribeLimitsCommand, options: { abortSignal: AbortSignal }) => Promise<unknown>;
const send = vi.fn<Send>();

beforeEach(() => {
  send.mockReset().mockResolvedValue(firstAnswer);
  vi.spyOn(KinesisClient.prototype as { send: Send }, 'send').mockImplementation(send);
});

afterEach(() => vi.restoreAllMocks());

function open(at = connection) {
  const client = new QueryClient();
  function Limits({ target }: { target: AreaConnection }) {
    const limits = useAccountLimits(target.engineOrigin);
    return <AccountLimits connection={target} limits={limits} />;
  }
  function view(target: AreaConnection) {
    return (
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <Limits target={target} />
        </MemoryRouter>
      </QueryClientProvider>
    );
  }
  const { rerender } = render(view(at));
  return (target: AreaConnection) => rerender(view(target));
}

function refresh() {
  fireEvent.click(screen.getByRole('button', { name: 'Refresh account limits' }));
}

function values() {
  return createWrapper()
    .findKeyValuePairs()
    ?.findItems()
    .map((item) => [item.findLabel()?.getElement().textContent, item.findValue()?.getElement().textContent]);
}

function deferredAnswer() {
  let resolve!: (answer: typeof firstAnswer) => void;
  const promise = new Promise<typeof firstAnswer>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

it('shows loading, pairs each reported value with its limit, and distinguishes partial and empty answers', async () => {
  open();
  expect(screen.getByText('Loading account limits')).toBeVisible();
  await waitFor(() =>
    expect(values()).toEqual([
      ['Open shards in the account', '0 of 84'],
      ['On-demand streams in the account', '6 of 45'],
      ['Channels in the account', '9 of 23'],
    ]),
  );

  send.mockResolvedValueOnce({ ShardLimit: 84, OnDemandStreamCount: 6, ChannelCount: 0, ChannelCountLimit: 0 });
  refresh();
  await waitFor(() =>
    expect(values()).toEqual([
      ['Open shards in the account', 'Not reported of 84'],
      ['On-demand streams in the account', '6 of Not reported'],
      ['Channels in the account', '0 of 0'],
    ]),
  );

  send.mockResolvedValueOnce({});
  refresh();
  expect(await screen.findByText('No account limits returned')).toBeVisible();
  expect(values()).toBeUndefined();
});

it.each<{ failure: RequestFailure; text: RegExp; at?: AreaConnection }>([
  {
    failure: { kind: 'engine-did-not-answer', operation: DESCRIBE_LIMITS },
    text: /engine.*not answering/,
    at: {
      ...connection,
      result: { kind: 'engine-unreachable', checkedAt: 0, lastEmulatorPort: undefined },
    },
  },
  {
    failure: { kind: 'emulator-did-not-answer', operation: DESCRIBE_LIMITS, message: 'Local emulator timed out.' },
    text: /emulator did not answer.*Local emulator timed out/,
  },
  {
    failure: { kind: 'access-denied', operation: DESCRIBE_LIMITS, message: 'Missing permission to read limits.' },
    text: /Access denied.*Missing permission to read limits/,
  },
  {
    failure: { kind: 'other', operation: DESCRIBE_LIMITS, code: 'LimitError', message: '<img> local reason' },
    text: /LimitError.*<img> local reason/,
  },
])('shows the $failure.kind state and retries only the account request', async ({ failure, text, at }) => {
  send.mockRejectedValueOnce(new RequestError(failure));
  open(at);
  const error = await screen.findByRole('status');
  expect(error).toHaveTextContent(text);
  expect(error.querySelector('img')).toBeNull();
  if (at !== undefined) expect(screen.getByRole('link', { name: 'Connection status' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await waitFor(() => expect(values()?.[0]).toEqual(['Open shards in the account', '0 of 84']));
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(send).toHaveBeenCalledTimes(2);
  for (const [command, options] of send.mock.calls) {
    expect(command).toBeInstanceOf(DescribeLimitsCommand);
    expect(command.input).toEqual({});
    expect(options.abortSignal).toBeInstanceOf(AbortSignal);
  }
});

it('names the unavailable operation and keeps its refresh action visible', async () => {
  send.mockRejectedValueOnce({ $metadata: { httpStatusCode: 501 } });
  open();
  const state = within(await screen.findByRole('status'));
  expect(state.getByText('Not implemented by the emulator')).toBeVisible();
  expect(state.getByText(/501 Not Implemented for DescribeLimits/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Refresh account limits' })).toBeDisabled();
});

it('ignores an older refresh and an in-flight read for a previous endpoint', async () => {
  const changeEndpoint = open();
  await waitFor(() => expect(values()?.[0]?.[1]).toBe('0 of 84'));
  const older = deferredAnswer();
  send.mockReturnValueOnce(older.promise).mockResolvedValueOnce({ ...firstAnswer, OpenShardCount: 4 });
  refresh();
  refresh();
  await waitFor(() => expect(values()?.[0]?.[1]).toBe('4 of 84'));
  expect(send.mock.calls[1]?.[1].abortSignal.aborted).toBe(true);
  await act(() => older.resolve({ ...firstAnswer, OpenShardCount: 3 }));
  expect(values()?.[0]?.[1]).toBe('4 of 84');

  const previousEndpoint = deferredAnswer();
  send.mockReturnValueOnce(previousEndpoint.promise).mockResolvedValueOnce({ ...firstAnswer, OpenShardCount: 7 });
  refresh();
  changeEndpoint({ ...connection, engineOrigin: 'http://127.0.0.1:8311' });
  await waitFor(() => expect(values()?.[0]?.[1]).toBe('7 of 84'));
  expect(send.mock.calls[3]?.[1].abortSignal.aborted).toBe(true);
  await act(() => previousEndpoint.resolve({ ...firstAnswer, OpenShardCount: 8 }));
  expect(values()?.[0]?.[1]).toBe('7 of 84');
});
