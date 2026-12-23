import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { MemoryRouter } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import type { TokenPage } from '../../../components/use-token-listing';
import { mergeShards, splitShard, type ReshardAction } from '../reshard-api';
import { RESHARD_LABELS } from '../shard-choices';
import { listShards, type StreamShard } from '../stream-api';
import { ReshardDialog } from './reshard-dialog';

vi.mock('../reshard-api', async (load) => ({
  ...(await load<typeof import('../reshard-api')>()),
  splitShard: vi.fn(),
  mergeShards: vi.fn(),
}));
vi.mock('../stream-api', async (load) => ({
  ...(await load<typeof import('../stream-api')>()),
  listShards: vi.fn(),
}));

const list = vi.mocked(listShards);
const split = vi.mocked(splitShard);
const merge = vi.mocked(mergeShards);
const endpoint = 'http://127.0.0.1:8318';
const name = 'orders';
const base = 9007199254740993000n;

function shard(id: string, start: bigint, end: bigint, closed = false): StreamShard {
  return { id, startHashKey: String(base + start), endHashKey: String(base + end), parentId: undefined, closed };
}

const middle = shard('shard-9', 10n, 19n);
const left = shard('shard-80', 0n, 9n);
const right = shard('shard-2', 20n, 29n);
const last = shard('shard-11', 30n, 39n);
const gap = shard('shard-1', 50n, 55n);
const closed = shard('shard-5', 0n, 99n, true);

beforeEach(() => {
  list.mockReset().mockResolvedValue({ items: [middle, left, right, last, gap, closed] });
  split.mockReset().mockResolvedValue(undefined);
  merge.mockReset().mockResolvedValue(undefined);
});

async function open(action: ReshardAction) {
  const onSaved = vi.fn();
  const onFailure = vi.fn();
  const client = new QueryClient();
  const connection = { engineOrigin: endpoint, result: undefined };
  function Area() {
    const root = useRef<HTMLDivElement>(null);
    const [visible, setVisible] = useState(true);
    return (
      <div ref={root}>
        <AreaRootContext value={root}>
          {visible && (
            <ReshardDialog
              action={action}
              name={name}
              connection={connection}
              accountLimits={null}
              onSaved={onSaved}
              onFailure={onFailure}
              onDismiss={() => setVisible(false)}
            />
          )}
        </AreaRootContext>
      </div>
    );
  }
  render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <Area />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  const title = RESHARD_LABELS[action];
  const dialog = await screen.findByRole('dialog', { name: title });
  const scope = within(dialog);
  const control = (index = 0) => {
    const select = createWrapper(dialog).findAllSelects()[index];
    if (!select) throw new Error('Missing shard selector.');
    return select;
  };
  const choose = async (id: string, index = 0) => {
    const select = control(index);
    select.openDropdown();
    await waitFor(() => expect(select.findDropdown().findOptionByValue(id)).not.toBeNull());
    select.selectOptionByValue(id);
  };
  const submit = scope.getByRole('button', { name: title });
  const key = () => scope.getByRole('textbox', { name: 'New starting hash key' });
  const enter = (value: string) => fireEvent.change(key(), { target: { value } });
  return { dialog, scope, control, choose, submit, key, enter, onSaved, onFailure };
}

const splitRule = `Enter a whole number from ${base + 12n} to ${base + 18n} without leading zeros.`;

it.each(['split', 'merge'] as const)(
  'reads fresh open shard pages on entry and every %s choice opening',
  async (action) => {
    let current = middle;
    list.mockImplementation(async (_endpoint, _name, token) =>
      token === undefined ? { items: [closed], next: 'open' } : { items: [current] },
    );
    const { control, submit, dialog } = await open(action);
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
    for (const choice of [middle, right]) {
      current = choice;
      const select = control();
      select.openDropdown();
      const dropdown = select.findDropdown();
      await waitFor(() => {
        const option = dropdown.findOptionByValue(choice.id);
        expect(option?.findDescription()?.getElement()).toHaveTextContent(
          `${choice.startHashKey} to ${choice.endHashKey}`,
        );
      });
      expect(dropdown.findOptionByValue(closed.id)).toBeNull();
      act(() => select.closeDropdown());
    }
    expect(list.mock.calls.map(([at, stream, token]) => [at, stream, token])).toEqual(
      Array.from({ length: 3 }, () => [
        [endpoint, name, undefined],
        [endpoint, name, 'open'],
      ]).flat(),
    );
    await act(() => fireEvent.click(submit));
    const shardError = createWrapper(dialog).findAllFormFields()[0]?.findError()?.getElement();
    expect(shardError).toBeVisible();
    expect(shardError).toHaveTextContent(/^Choose a shard\.$/);
    expect(split).not.toHaveBeenCalled();
    expect(merge).not.toHaveBeenCalled();
  },
);

it('shows loading and an exhausted list without choosing a closed shard', async () => {
  let resolve!: (page: TokenPage<StreamShard>) => void;
  const pending = new Promise<TokenPage<StreamShard>>((settle) => {
    resolve = settle;
  });
  list.mockImplementation(async (_endpoint, _name, token) => (token ? pending : { items: [closed], next: 'end' }));
  const { control, scope } = await open('merge');
  await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  expect(scope.getByText('Loading shards')).toBeVisible();
  control().openDropdown();
  await waitFor(() => expect(list).toHaveBeenCalledTimes(4));
  await act(() => resolve({ items: [closed] }));
  expect(await scope.findByText('No open shards')).toBeVisible();
});

it('validates exact split bounds and revalidates when the range changes', async () => {
  const tiny = shard('too-small', 90n, 92n);
  list.mockResolvedValue({ items: [middle, right, tiny] });
  const { dialog, choose, scope, enter, key, submit } = await open('split');
  const keyField = createWrapper(dialog).findAllFormFields()[1];
  if (!keyField) throw new Error('Missing hash key field.');
  expect(
    scope.getByText('This shard closes and two new shards take its place. The second starts at this key.'),
  ).toBeVisible();
  expect(key()).toBeDisabled();
  expect(key()).toHaveAccessibleDescription('Choose a shard first.');
  expect(keyField.findConstraint()?.getElement()).toHaveTextContent('Choose a shard first.');
  await choose(middle.id);
  expect(key()).toBeEnabled();
  expect(key()).toHaveAccessibleDescription(splitRule);
  expect(keyField.findConstraint()?.getElement()).toHaveTextContent(splitRule);
  for (const invalid of [
    '',
    '+1',
    '-1',
    `0${base + 12n}`,
    ` ${base + 12n}`,
    '1.5',
    '1e19',
    String(base + 11n),
    String(base + 19n),
  ]) {
    enter(invalid);
    fireEvent.click(submit);
    expect(key()).toHaveAttribute('aria-invalid', 'true');
    expect(key()).toHaveAccessibleDescription(splitRule);
    expect(scope.getByText(splitRule)).toBeVisible();
    expect(keyField.findError()?.getElement()).toHaveTextContent(splitRule);
    expect(keyField.findConstraint()).toBeNull();
  }
  enter(String(base + 12n));
  expect(key()).not.toHaveAttribute('aria-invalid', 'true');
  expect(key()).toHaveAccessibleDescription(splitRule);
  expect(keyField.findError()).toBeNull();
  expect(keyField.findConstraint()?.getElement()).toHaveTextContent(splitRule);
  expect(scope.getByText(splitRule)).toBeVisible();

  await choose(right.id);
  const rightRule = `Enter a whole number from ${base + 22n} to ${base + 28n} without leading zeros.`;
  expect(key()).toHaveAttribute('aria-invalid', 'true');
  expect(key()).toHaveAccessibleDescription(rightRule);
  expect(scope.getByText(rightRule)).toBeVisible();
  expect(keyField.findError()?.getElement()).toHaveTextContent(rightRule);
  expect(keyField.findConstraint()).toBeNull();
  await choose(tiny.id);
  expect(scope.getByText('This range is too small to split.')).toBeVisible();
  expect(submit).toBeDisabled();
  expect(split).not.toHaveBeenCalled();
});

it.each([base + 12n, base + 18n])('sends the exact inclusive split boundary %s', async (boundary) => {
  const { choose, submit, enter, onSaved } = await open('split');
  await choose(middle.id);
  enter(String(boundary));
  fireEvent.click(submit);
  await waitFor(() => expect(onSaved).toHaveBeenCalledWith(`Split requested for ${middle.id}.`));
  expect(split).toHaveBeenCalledExactlyOnceWith(endpoint, name, middle.id, String(boundary), expect.any(AbortSignal));
});

it('filters both exact neighbors across pages and retains only a choice that still belongs', async () => {
  list.mockImplementation(async (_endpoint, _name, token) => {
    if (token === undefined) return { items: [middle, gap, left], next: 'closed-only' };
    if (token === 'closed-only') return { items: [closed], next: 'right' };
    return { items: [right, last] };
  });
  const { control, choose, dialog, scope, submit } = await open('merge');
  expect(scope.getByText('Choose a shard first.', { exact: true })).toBeVisible();
  expect(control(1).findTrigger().getElement()).toBeDisabled();
  await choose(middle.id);
  fireEvent.click(submit);
  const adjacentError = createWrapper(dialog).findAllFormFields()[1]?.findError()?.getElement();
  expect(adjacentError).toBeVisible();
  expect(adjacentError).toHaveTextContent(/^Choose an adjacent shard\.$/);

  const select = control(1);
  select.openDropdown();
  const dropdown = select.findDropdown();
  await waitFor(() => expect(dropdown.findOptionByValue(left.id)?.getElement()).toBeVisible());
  const more = select.findDropdownFooter()?.getElement();
  if (!more) throw new Error('Missing next page action.');
  fireEvent.click(within(more).getByRole('button', { name: 'Load more' }));
  await waitFor(() => expect(dropdown.findOptionByValue(right.id)?.getElement()).toBeVisible());
  for (const excluded of [middle, closed, gap, last]) expect(dropdown.findOptionByValue(excluded.id)).toBeNull();
  select.selectOptionByValue(right.id);

  control().openDropdown();
  await waitFor(() => expect(control().findDropdown().findOptionByValue(middle.id)).not.toBeNull());
  const parentMore = control().findDropdownFooter()?.getElement();
  if (!parentMore) throw new Error('Missing parent next page action.');
  fireEvent.click(within(parentMore).getByRole('button', { name: 'Load more' }));
  await waitFor(() => expect(control().findDropdown().findOptionByValue(closed.id)).toBeNull());
  await waitFor(() => expect(control().findDropdown().findOptionByValue(last.id)).not.toBeNull());
  control().selectOptionByValue(last.id);
  await waitFor(() => expect(control(1).findTrigger().getElement()).toHaveTextContent(right.id));

  await choose(gap.id);
  await waitFor(() => expect(submit).toBeEnabled());
  expect(control(1).findTrigger().getElement()).not.toHaveTextContent(right.id);
  control(1).openDropdown();
  expect(await scope.findByText('No adjacent open shard')).toBeVisible();
  expect(merge).not.toHaveBeenCalled();
});

it('ignores a neighbor verification that answers after the parent changes again', async () => {
  const { control, choose } = await open('merge');
  await choose(middle.id);
  await choose(right.id, 1);
  await choose(gap.id);
  await waitFor(() => expect(control(1).findTrigger().getElement()).not.toHaveTextContent(right.id));
  await choose(middle.id);
  await choose(right.id, 1);
  let resolve!: (value: TokenPage<StreamShard>) => void;
  const old = new Promise<TokenPage<StreamShard>>((settle) => {
    resolve = settle;
  });
  control().openDropdown();
  await waitFor(() => expect(control().findDropdown().findOptionByValue(gap.id)).not.toBeNull());
  list.mockReturnValueOnce(old);
  control().selectOptionByValue(gap.id);
  await waitFor(() => expect(list.mock.results.at(-1)?.value).toBe(old));

  await choose(last.id);
  await waitFor(() => expect(control(1).findTrigger().getElement()).toHaveTextContent(right.id));
  await act(() => resolve({ items: [] }));
  expect(control(1).findTrigger().getElement()).toHaveTextContent(right.id);
});

it('uses the chosen merge order and submits only once while pending', async () => {
  let resolve!: () => void;
  merge.mockReturnValueOnce(
    new Promise<void>((settle) => {
      resolve = settle;
    }),
  );
  const { choose, scope, submit, onSaved } = await open('merge');
  expect(scope.getByText('Both shards close and one new shard covers their combined range.')).toBeVisible();
  await choose(right.id);
  await choose(middle.id, 1);
  fireEvent.click(submit);
  fireEvent.click(submit);
  fireEvent.click(scope.getByRole('button', { name: 'Cancel' }));
  expect(merge).toHaveBeenCalledExactlyOnceWith(endpoint, name, right.id, middle.id, expect.any(AbortSignal));
  await act(() => resolve());
  expect(onSaved).toHaveBeenCalledExactlyOnceWith(`Merge requested for ${right.id} and ${middle.id}.`);
});

it.each(['split', 'merge'] as const)('cancels a ready %s without writing', async (action) => {
  const { choose, enter, scope } = await open(action);
  await choose(middle.id);
  if (action === 'merge') await choose(left.id, 1);
  else enter(String(base + 12n));
  fireEvent.click(scope.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(split).not.toHaveBeenCalled();
  expect(merge).not.toHaveBeenCalled();
});

it.each<RequestFailure>([
  { kind: 'other', operation: 'SplitShard', code: 'InvalidArgumentException', message: '<b>Shard is closed</b>' },
  { kind: 'other', operation: 'SplitShard', code: 'ResourceNotFoundException', message: 'Shard missing' },
  { kind: 'other', operation: 'SplitShard', code: 'ResourceInUseException', message: 'Stream busy' },
  { kind: 'other', operation: 'SplitShard', code: 'LimitExceededException', message: 'Quota exceeded' },
  { kind: 'access-denied', operation: 'SplitShard', message: 'No permission' },
])('keeps a refused split local and lets the developer pick afresh: %j', async (failure) => {
  split.mockRejectedValueOnce(new RequestError(failure));
  const { choose, enter, scope, dialog, submit, onSaved } = await open('split');
  await choose(middle.id);
  enter(String(base + 12n));
  fireEvent.click(submit);
  expect(
    await scope.findByText(
      failure.kind === 'other' ? (failure.message ?? failure.code) : 'SplitShard was refused: No permission',
      {
        exact: false,
      },
    ),
  ).toBeVisible();
  expect(dialog.querySelector('b')).toBeNull();
  expect(scope.getByRole('group', { name: /SplitShard/ })).toHaveFocus();
  list.mockResolvedValue({ items: [right] });
  await choose(right.id);
  enter(String(base + 22n));
  fireEvent.click(submit);
  await waitFor(() => expect(onSaved).toHaveBeenCalledWith(`Split requested for ${right.id}.`));
});

it('shows a 501 with the operation name and disables confirmation', async () => {
  merge.mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation: 'MergeShards' }));
  const { choose, submit, scope, onFailure } = await open('merge');
  await choose(middle.id);
  await choose(left.id, 1);
  fireEvent.click(submit);
  expect(await scope.findByText('Not implemented by the emulator')).toBeVisible();
  expect(scope.getByText(/501 Not Implemented for MergeShards/)).toBeVisible();
  expect(scope.getByRole('group', { name: /Not implemented by the emulator.*MergeShards/ })).toHaveFocus();
  expect(submit).toBeDisabled();
  expect(onFailure).toHaveBeenCalledOnce();
});

it.each([
  ['engine-did-not-answer', /engine.*did not answer/],
  ['emulator-did-not-answer', /emulator did not answer/],
] as const)('retries only a failed continuation when the %s', async (kind, message) => {
  const failure =
    kind === 'engine-did-not-answer'
      ? ({ kind, operation: 'ListShards' } as const)
      : ({ kind, operation: 'ListShards', message: 'Timeout' } as const);
  list.mockImplementation(async (_at, _name, token) =>
    token === undefined ? { items: [middle], next: 'token' } : Promise.reject(new RequestError(failure)),
  );
  const { control, scope, submit } = await open('split');
  const select = control();
  select.openDropdown();
  await waitFor(() => expect(select.findDropdown().findOptionByValue(middle.id)).not.toBeNull());
  fireEvent.click(scope.getByRole('button', { name: 'Load more' }));
  expect(await scope.findByText(message)).toBeVisible();
  const calls = list.mock.calls.length;
  list.mockResolvedValueOnce({ items: [right] });
  fireEvent.click(scope.getByRole('button', { name: 'Retry' }));
  await waitFor(() => expect(select.findDropdown().findOptionByValue(right.id)).not.toBeNull());
  expect(list.mock.calls.slice(calls).map((call) => call[2])).toEqual(['token']);
  fireEvent.click(submit);
  expect(split).not.toHaveBeenCalled();
});
