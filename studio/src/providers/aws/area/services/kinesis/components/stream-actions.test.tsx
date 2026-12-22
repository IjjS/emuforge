import Flashbar from '@cloudscape-design/components/flashbar';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import type { FlashResult } from '../../../components/page-flash';
import { useStreamPropertyEdits } from '../pages/settings-changes';
import type { StreamTagsState } from '../stream-queries';
import { addStreamTags, increaseRetention, removeStreamTags, UPDATE_OPERATIONS, updateShardCount } from '../update-api';
import { AreaRootContext } from '../../../area-root';
import { deleteStream, readStream, type StreamDetails } from '../streams-api';
import { StreamActions } from './stream-actions';

vi.mock('../streams-api', async (load) => ({
  ...(await load<typeof import('../streams-api')>()),
  deleteStream: vi.fn(),
  readStream: vi.fn(),
}));

vi.mock('../update-api', async (load) => ({
  ...(await load<typeof import('../update-api')>()),
  addStreamTags: vi.fn(),
  increaseRetention: vi.fn(),
  removeStreamTags: vi.fn(),
  updateShardCount: vi.fn(),
}));

const readyTags: StreamTagsState = {
  kind: 'ready',
  tags: [
    { key: 'a', value: '1' },
    { key: 'b', value: '2' },
  ],
};
const endpoint = 'http://127.0.0.1:8310';
const stream: StreamDetails = {
  name: 'orders',
  status: 'ACTIVE',
  arn: 'arn:aws:kinesis:us-east-1:000000000000:stream/orders',
  mode: 'PROVISIONED',
  createdAt: undefined,
  openShardCount: 3,
  retentionHours: 24,
  encryptionType: undefined,
  keyId: undefined,
  consumerCount: 0,
  maxRecordSizeInKiB: undefined,
  shardLevelMetrics: undefined,
};

beforeEach(() => {
  vi.mocked(readStream).mockReset().mockResolvedValue({ found: true, stream });
  vi.mocked(deleteStream).mockReset().mockResolvedValue(undefined);
  vi.mocked(addStreamTags).mockReset().mockResolvedValue(undefined);
  vi.mocked(increaseRetention).mockReset().mockResolvedValue(undefined);
  vi.mocked(removeStreamTags).mockReset().mockResolvedValue(undefined);
  vi.mocked(updateShardCount).mockReset().mockResolvedValue(undefined);
});

function open(initialStream = stream, initialTags = readyTags) {
  const refresh = vi.fn();
  const refreshTags = vi.fn();
  const onDeleted = vi.fn();
  const shown = vi.fn<(result: FlashResult) => void>();
  const queryClient = new QueryClient();
  function Harness({ read, tags }: { read: StreamDetails; tags: StreamTagsState }) {
    const root = useRef<HTMLDivElement>(null);
    const [result, setResult] = useState<FlashResult>();
    const propertyEdits = useStreamPropertyEdits(read);
    return (
      <div ref={root}>
        <AreaRootContext value={root}>
          <Flashbar items={result ?? []} />
          <StreamActions
            stream={read}
            connection={{ engineOrigin: endpoint, result: undefined }}
            tags={tags}
            propertyEdits={propertyEdits}
            refresh={refresh}
            refreshLimits={vi.fn()}
            accountLimits={null}
            refreshTags={refreshTags}
            flash={{
              show: (next) => {
                shown(next);
                setResult(next);
              },
              handOver: vi.fn(),
            }}
            onDeleted={onDeleted}
          />
        </AreaRootContext>
      </div>
    );
  }

  function view(read: StreamDetails, tags: StreamTagsState) {
    return (
      <QueryClientProvider client={queryClient}>
        <Harness read={read} tags={tags} />
      </QueryClientProvider>
    );
  }

  const rendered = render(view(initialStream, initialTags));
  return {
    refresh,
    refreshTags,
    onDeleted,
    shown,
    reads: (read: StreamDetails, tags: StreamTagsState) => rendered.rerender(view(read, tags)),
    menu: () => {
      const menu = createWrapper(rendered.container).findButtonDropdown();
      if (menu === null) throw new Error('Missing stream actions menu');
      act(() => menu.openDropdown());
      return menu;
    },
  };
}

async function select(view: ReturnType<typeof open>, id: string, title: string) {
  const action = view.menu().findItemById(id, { disabled: false });
  if (action === null) throw new Error(`Missing action ${title}`);
  expect(action.getElement()).toHaveTextContent(title);
  fireEvent.click(action.getElement());
  return screen.findByRole('dialog', { name: title });
}

function input(dialog: HTMLElement) {
  const field = createWrapper(dialog).findInput()?.findNativeInput().getElement();
  if (field === undefined) throw new Error('Missing numeric input');
  return field;
}

function tagField(dialog: HTMLElement, row: number, column: number) {
  const field = createWrapper(dialog)
    .findAttributeEditor()
    ?.findRow(row)
    ?.findField(column)
    ?.findControl()
    ?.findInput()
    ?.findNativeInput()
    .getElement();
  if (field === undefined) throw new Error('Missing tag field');
  return field;
}

function flashesWithContent(message: string) {
  return createWrapper()
    .findFlashbar()
    ?.findItems()
    .filter((item) => item.findContent()?.getElement().textContent === message);
}

function save(dialog: HTMLElement) {
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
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

it('opens each change with the values that were read', async () => {
  const view = open();
  const retention = await select(view, 'retention', 'Edit retention');
  expect(input(retention)).toHaveValue('24');
  fireEvent.click(within(retention).getByRole('button', { name: 'Cancel' }));
  const shards = await select(view, 'shards', 'Change shard count');
  expect(input(shards)).toHaveValue('3');
  fireEvent.click(within(shards).getByRole('button', { name: 'Cancel' }));
  const mode = await select(view, 'mode', 'Change mode');
  expect(
    createWrapper().findModal()?.findContent().findRadioGroup()?.findInputByValue('PROVISIONED')?.getElement(),
  ).toBeChecked();
  fireEvent.click(within(mode).getByRole('button', { name: 'Cancel' }));
  const tags = await select(view, 'tags', 'Manage tags');
  expect(tagField(tags, 1, 1)).toHaveValue('a');
  expect(tagField(tags, 1, 2)).toHaveValue('1');
});

it.each(['CREATING', 'UPDATING', 'DELETING'])('holds the stream changes until %s becomes active', async (status) => {
  const menu = open({ ...stream, status }).menu();
  for (const id of ['retention', 'shards', 'mode']) {
    const action = menu.findItemById(id, { disabled: true });
    if (action === null) throw new Error(`Missing disabled action ${id}`);
    fireEvent.mouseEnter(action.getElement());
    await waitFor(() =>
      expect(menu.findDisabledReason()?.getElement()).toHaveTextContent('Available once the stream is active.'),
    );
  }
  expect(menu.findItemById('tags', { disabled: false })).not.toBeNull();
});

it('offers changing the mode on demand and explains why the shard count is unavailable', async () => {
  const menu = open({ ...stream, mode: 'ON_DEMAND' }).menu();
  const shards = menu.findItemById('shards', { disabled: true });
  if (shards === null) throw new Error('Missing disabled shard action');
  fireEvent.mouseEnter(shards.getElement());
  await waitFor(() =>
    expect(menu.findDisabledReason()?.getElement()).toHaveTextContent('An on-demand stream sets its own shard count.'),
  );
  expect(menu.findItemById('mode', { disabled: false })).not.toBeNull();
});

const failedRead = {
  kind: 'failed',
  failure: { kind: 'other', operation: 'ListTagsForStream', code: 'ThrottlingException' },
} satisfies StreamTagsState;

it.each([{ kind: 'loading' }, failedRead] satisfies StreamTagsState[])(
  'holds Manage tags while tags are $kind',
  (tags) => {
    expect(open(stream, tags).menu().findItemById('tags', { disabled: true })).not.toBeNull();
  },
);

it('closes a saved dialog, flashes the result, and asks the page to read again', async () => {
  const view = open();
  const dialog = await select(view, 'retention', 'Edit retention');
  fireEvent.change(input(dialog), { target: { value: '48' } });
  save(dialog);
  await waitFor(() => expect(flashesWithContent('Retention of orders set to 48 hours.')).toHaveLength(1));
  expect(dialog).not.toBeInTheDocument();
  expect(view.refresh).toHaveBeenCalledOnce();
});

it.each([
  {
    kind: 'ready',
    tags: [
      { key: 'a', value: '1' },
      { key: 'c', value: 'current' },
    ],
  },
  failedRead,
] satisfies StreamTagsState[])(
  'keeps the partial tag result and entered rows when a tag reread becomes $kind',
  async (newTags) => {
    const operation = UPDATE_OPERATIONS.addStreamTags;
    const code = 'LimitExceededException';
    const message = 'The tag limit was reached.';
    vi.mocked(addStreamTags).mockRejectedValueOnce(new RequestError({ kind: 'other', operation, code, message }));
    const view = open();
    const dialog = await select(view, 'tags', 'Manage tags');
    fireEvent.change(tagField(dialog, 1, 2), { target: { value: 'new' } });
    const remove = createWrapper(dialog).findAttributeEditor()?.findRow(2)?.findRemoveButton()?.getElement();
    if (remove === undefined) throw new Error('Missing tag removal button');
    fireEvent.click(remove);
    const add = createWrapper(dialog).findAttributeEditor()?.findAddButton().getElement();
    if (add === undefined) throw new Error('Missing tag addition button');
    fireEvent.click(add);
    fireEvent.change(tagField(dialog, 2, 1), { target: { value: 'c' } });
    fireEvent.change(tagField(dialog, 2, 2), { target: { value: 'current' } });
    save(dialog);

    const partial = `The removals were saved. The added and changed tags were not: ${operation}: ${code}: ${message}`;
    const partialAlert = () =>
      createWrapper().findModal()?.findContent().findAlert()?.findContent().getElement().textContent;
    await waitFor(() => expect(partialAlert()).toBe(partial));
    expect(view.shown).toHaveBeenCalledExactlyOnceWith([{ type: 'error', content: partial, announcedInDialog: true }]);
    expect(view.refreshTags).toHaveBeenCalledOnce();
    expect(view.refresh).not.toHaveBeenCalled();

    for (const tags of [{ kind: 'loading' } as const, newTags]) {
      view.reads(stream, tags);
      expect(screen.getByRole('dialog', { name: 'Manage tags' })).toBe(dialog);
      expect(partialAlert()).toBe(partial);
      expect(flashesWithContent(partial)).toHaveLength(1);
      expect(tagField(dialog, 1, 2)).toHaveValue('new');
      expect(tagField(dialog, 2, 2)).toHaveValue('current');
    }

    if (newTags.kind === 'ready') {
      save(dialog);
      await waitFor(() => expect(flashesWithContent('Tags of orders saved.')).toHaveLength(1));
      expect(dialog).not.toBeInTheDocument();
      expect(view.refreshTags).toHaveBeenCalledTimes(2);
      expect(vi.mocked(removeStreamTags)).toHaveBeenCalledExactlyOnceWith(
        endpoint,
        'orders',
        ['b'],
        expect.any(AbortSignal),
      );
      expect(vi.mocked(addStreamTags)).toHaveBeenLastCalledWith(
        endpoint,
        'orders',
        { a: 'new' },
        expect.any(AbortSignal),
      );
    }
  },
);

it('keeps the shard flash after the tags and an updating stream arrive in that order', async () => {
  const view = open();
  const dialog = await select(view, 'shards', 'Change shard count');
  fireEvent.change(input(dialog), { target: { value: '6' } });
  save(dialog);
  const message = 'The shard count of orders is changing to 6.';
  await waitFor(() => expect(flashesWithContent(message)).toHaveLength(1));
  const reread = { kind: 'ready', tags: [] } satisfies StreamTagsState;
  view.reads(stream, reread);
  expect(flashesWithContent(message)).toHaveLength(1);
  view.reads({ ...stream, status: 'UPDATING' }, reread);
  expect(flashesWithContent(message)).toHaveLength(1);
  expect(dialog).not.toBeInTheDocument();
});

it('flashes retention once when the stream arrives before the request reports success', async () => {
  let resolve!: () => void;
  const reply = new Promise<void>((settle) => {
    resolve = settle;
  });
  vi.mocked(increaseRetention).mockReturnValueOnce(reply);
  const view = open();
  const dialog = await select(view, 'retention', 'Edit retention');
  fireEvent.change(input(dialog), { target: { value: '48' } });
  save(dialog);
  view.reads({ ...stream, retentionHours: 48 }, readyTags);
  expect(dialog).toBeInTheDocument();
  await act(async () => resolve());
  expect(dialog).not.toBeInTheDocument();
  expect(screen.queryByRole('dialog', { name: 'Edit retention' })).not.toBeInTheDocument();
  const message = 'Retention of orders set to 48 hours.';
  expect(flashesWithContent(message)).toHaveLength(1);
  expect(view.shown).toHaveBeenCalledOnce();
});

it('saves stream tag removals and additions and flashes the stream result', async () => {
  const view = open();
  const dialog = await select(view, 'tags', 'Manage tags');
  fireEvent.change(tagField(dialog, 1, 2), { target: { value: 'changed' } });
  const remove = createWrapper(dialog).findAttributeEditor()?.findRow(2)?.findRemoveButton()?.getElement();
  if (remove === undefined) throw new Error('Missing tag removal button');
  fireEvent.click(remove);
  save(dialog);

  await waitFor(() => expect(flashesWithContent('Tags of orders saved.')).toHaveLength(1));
  expect(dialog).not.toBeInTheDocument();
  expect(removeStreamTags).toHaveBeenCalledExactlyOnceWith(endpoint, 'orders', ['b'], expect.any(AbortSignal));
  expect(addStreamTags).toHaveBeenCalledExactlyOnceWith(endpoint, 'orders', { a: 'changed' }, expect.any(AbortSignal));
  expect(view.refreshTags).toHaveBeenCalledOnce();
});
