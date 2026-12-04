import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter } from 'react-router';
import { expect, it, vi } from 'vitest';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import type { StreamTagsState } from '../stream-queries';
import { TagsTable } from './tags-table';

const endpoint = 'http://127.0.0.1:8310';
const emulator = { endpoint: 'https://127.0.0.1:9310', port: 9310 };
const notStarted = {
  kind: 'emulator-unreachable',
  emulator,
  checkedAt: 0,
  reason: 'not_started',
  message: '',
} as const;
const operation = 'ListTagsForStream';

it('keeps tags in read order and gives only the empty key its explanation', () => {
  render(
    <TagsTable
      connection={{ engineOrigin: endpoint, result: undefined }}
      state={{
        kind: 'ready',
        tags: [
          { key: 'z', value: '<b>text</b>' },
          { key: '', value: 'empty' },
          { key: ' ', value: 'space' },
          { key: 'a', value: 'last' },
        ],
      }}
      onRetry={vi.fn()}
    />,
  );
  const message = 'This tag has an empty key, which the emulator cannot be asked to remove.';
  const table = createWrapper().findTable();
  const rows = table?.findRows();
  expect(
    rows?.map((_, row) => [
      table?.findBodyCell(row + 1, 1)?.getElement().textContent,
      table?.findBodyCell(row + 1, 2)?.getElement().textContent,
    ]),
  ).toEqual([
    ['z', '<b>text</b>'],
    [message, 'empty'],
    [' ', 'space'],
    ['a', 'last'],
  ]);
  expect(screen.getAllByText(message)).toHaveLength(1);
});

it('distinguishes loading and an empty tag list', () => {
  const connection = { engineOrigin: endpoint, result: undefined };
  const onRetry = vi.fn();
  const { rerender } = render(<TagsTable connection={connection} state={{ kind: 'loading' }} onRetry={onRetry} />);
  expect(screen.getByText('Loading tags')).toBeVisible();
  rerender(<TagsTable connection={connection} state={{ kind: 'ready', tags: [] }} onRetry={onRetry} />);
  const empty = createWrapper().findTable()?.findEmptySlot()?.getElement();
  expect(empty).toHaveTextContent(/^No tags$/);
  expect(empty).toBeVisible();
});

it.each<[RequestFailure, AreaConnection['result'], RegExp]>([
  [{ kind: 'engine-did-not-answer', operation }, undefined, /engine at .* did not answer/],
  [{ kind: 'emulator-did-not-answer', operation, message: '' }, notStarted, /Not started on port 9310/],
  [
    { kind: 'emulator-did-not-answer', operation, message: 'Timed out' },
    undefined,
    /The emulator did not answer.*Timed out/,
  ],
  [{ kind: 'not-implemented', operation }, undefined, /Not implemented by the emulator.*ListTagsForStream/],
  [{ kind: 'access-denied', operation, message: 'No permission' }, undefined, /Access denied.*No permission/],
  [
    { kind: 'other', operation, code: 'ValidationException', message: 'Bad key' },
    undefined,
    /ValidationException: Bad key/,
  ],
])('shows the read failure in the tags part and offers retry: %j', (failure, result, message) => {
  const retry = vi.fn();
  function Harness() {
    const [state, setState] = useState<StreamTagsState>({ kind: 'failed', failure });
    return (
      <TagsTable
        connection={{ engineOrigin: endpoint, result }}
        state={state}
        onRetry={() => {
          retry();
          setState({ kind: 'ready', tags: [{ key: 'owner', value: 'team' }] });
        }}
      />
    );
  }
  render(
    <MemoryRouter>
      <Harness />
    </MemoryRouter>,
  );
  expect(screen.getByRole('alert')).toHaveTextContent(message);
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(retry).toHaveBeenCalledOnce();
  const value = createWrapper().findTable()?.findBodyCell(1, 2)?.getElement();
  expect(value).toHaveTextContent(/^team$/);
  expect(value).toBeVisible();
});
