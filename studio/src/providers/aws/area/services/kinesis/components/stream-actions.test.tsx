import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

import { AreaRootContext } from '../../../area-root';
import { deleteStream, readStream, type StreamDetails } from '../streams-api';
import { StreamActions } from './stream-actions';

vi.mock('../streams-api', async (load) => ({
  ...(await load<typeof import('../streams-api')>()),
  deleteStream: vi.fn(),
  readStream: vi.fn(),
}));

const endpoint = 'http://127.0.0.1:8310';
const stream: StreamDetails = {
  name: 'orders',
  status: 'ACTIVE',
  arn: undefined,
  mode: undefined,
  createdAt: undefined,
  openShardCount: undefined,
  retentionHours: undefined,
  encryptionType: undefined,
  keyId: undefined,
  consumerCount: 0,
  maxRecordSizeInKiB: undefined,
  shardLevelMetrics: undefined,
};

beforeEach(() => {
  vi.mocked(readStream).mockReset().mockResolvedValue({ found: true, stream });
  vi.mocked(deleteStream).mockReset().mockResolvedValue(undefined);
});

function open() {
  const refresh = vi.fn();
  const onDeleted = vi.fn();
  function Harness() {
    const root = useRef<HTMLDivElement>(null);
    return (
      <div ref={root}>
        <AreaRootContext value={root}>
          <StreamActions
            stream={stream}
            connection={{ engineOrigin: endpoint, result: undefined }}
            tags={{ kind: 'loading' }}
            refresh={refresh}
            refreshTags={vi.fn()}
            flash={{ show: vi.fn(), handOver: vi.fn() }}
            onDeleted={onDeleted}
          />
        </AreaRootContext>
      </div>
    );
  }
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Harness />
    </QueryClientProvider>,
  );
  return { refresh, onDeleted };
}

it('shows Refresh and Delete and asks the page to refresh', () => {
  const { refresh } = open();
  expect(screen.getByRole('button', { name: 'Delete' })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  expect(refresh).toHaveBeenCalledOnce();
});

it('opens the confirmation for the stream and reports the name after delete', async () => {
  const { onDeleted } = open();
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
  const dialog = await screen.findByRole('dialog', { name: 'Delete stream orders?' });
  const field = createWrapper(dialog).findInput()?.findNativeInput().getElement();
  if (field === undefined) throw new Error('Confirmation input is missing');
  fireEvent.change(field, { target: { value: 'delete' } });
  const confirm = within(dialog).getByRole('button', { name: 'Delete' });
  await waitFor(() => expect(confirm).toBeEnabled());
  fireEvent.click(confirm);
  await waitFor(() => expect(onDeleted).toHaveBeenCalledExactlyOnceWith('orders'));
  expect(deleteStream).toHaveBeenCalledExactlyOnceWith(endpoint, 'orders', false, expect.any(AbortSignal));
});
