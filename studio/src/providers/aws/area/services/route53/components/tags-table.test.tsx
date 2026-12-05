import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { fireEvent, render, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { ComponentProps } from 'react';
import { expect, it, vi } from 'vitest';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { TagsTable } from './tags-table';

const origin = 'http://127.0.0.1:8318';
const emulator = { endpoint: 'https://127.0.0.1:9318', port: 9318 };
const stopped: AreaConnection['result'] = {
  kind: 'emulator-unreachable',
  reason: 'not_started',
  emulator,
  checkedAt: 0,
  message: '',
};

function open(overrides: Partial<ComponentProps<typeof TagsTable>> = {}) {
  const retry = vi.fn();
  const { container } = render(
    <MemoryRouter>
      <TagsTable
        items={[
          { key: 'team', value: 'edge' },
          { key: '', value: 'empty key' },
          { key: 'app', value: 'dns' },
        ]}
        loading={false}
        failure={undefined}
        connection={{ engineOrigin: origin, result: undefined }}
        onRetry={retry}
        actions={null}
        {...overrides}
      />
    </MemoryRouter>,
  );
  const table = createWrapper(container).findTable();
  if (table === null) throw new Error('Expected the Tags table');
  return { table, retry };
}

it('shows the tags in answer order, including one with an empty key', () => {
  const { table } = open();
  expect(table.findColumnHeaders().map((column) => column.getElement().textContent?.trim())).toEqual(['Key', 'Value']);
  expect(table.findRows().map((row) => within(row.getElement()).getByRole('rowheader').textContent)).toEqual([
    'team',
    '',
    'app',
  ]);
  expect(table.findRows().map((row) => within(row.getElement()).getByRole('cell').textContent)).toEqual([
    'edge',
    'empty key',
    'dns',
  ]);
});

it('shows when the zone has no tags', () => {
  const empty = open({ items: [] }).table.findEmptySlot()?.getElement();
  expect(empty).toHaveTextContent('No tags');
  expect(empty).toHaveTextContent('This hosted zone has no tags.');
});

it('shows when tags are loading', () => {
  expect(open({ items: undefined, loading: true }).table.findLoadingText()?.getElement()).toHaveTextContent(
    'Loading tags',
  );
});

const operation = 'ListTagsForResource';
const failures: [RequestFailure, string, AreaConnection['result']?][] = [
  [{ kind: 'engine-did-not-answer', operation }, 'did not answer'],
  [{ kind: 'emulator-did-not-answer', operation, message: '' }, 'Not started on port 9318', stopped],
  [{ kind: 'emulator-did-not-answer', operation, message: 'Emulator timeout.' }, 'The emulator did not answer'],
  [{ kind: 'not-implemented', operation }, 'Not implemented by the emulator'],
  [{ kind: 'access-denied', operation, message: 'Tags denied.' }, 'Tags denied.'],
  [{ kind: 'other', operation, code: 'InvalidInput', message: 'Unknown zone ID.' }, 'Unknown zone ID.'],
];

it.each(failures)('shows the tags read failure %j inside the table and retries it', (failure, text, result) => {
  const { table, retry } = open({ items: undefined, failure, connection: { engineOrigin: origin, result } });
  const slot = table.findEmptySlot()?.getElement();
  if (slot === undefined) throw new Error('Expected the tags state');
  expect(within(slot).getByRole('alert')).toHaveTextContent(text);
  fireEvent.click(within(slot).getByRole('button', { name: 'Try again' }));
  expect(retry).toHaveBeenCalledOnce();
});
