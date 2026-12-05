import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { expect, it, vi } from 'vitest';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import type { TokenListing } from '../../../components/use-token-listing';
import type { RecordRow } from '../records-api';
import { RecordsTable } from './records-table';

const escapedName = String.raw`\052.example\040test.`;
const first: RecordRow = {
  set: { Name: escapedName, Type: 'TXT' },
  name: escapedName,
  type: 'TXT',
  ttl: 300,
  values: ['<mark>raw</mark>', 'second value'],
  alias: undefined,
  routing: { kind: 'Simple' },
  healthCheckId: 'check-123',
};
const second: RecordRow = {
  ...first,
  name: 'alias.test.',
  ttl: undefined,
  values: [],
  alias: { dnsName: 'target.test.', hostedZoneId: 'Z2', evaluateTargetHealth: true },
  routing: { kind: 'Weighted', value: '0', identifier: 'blue' },
  healthCheckId: undefined,
};

const origin = 'http://127.0.0.1:8318';
const emulator = { endpoint: 'https://127.0.0.1:9318', port: 9318 };
const stopped: AreaConnection['result'] = {
  kind: 'emulator-unreachable',
  reason: 'not_started',
  emulator,
  checkedAt: 0,
  message: '',
};

function open(overrides: Partial<TokenListing<RecordRow>> = {}, result?: AreaConnection['result']) {
  const refresh = vi.fn();
  const next = vi.fn();
  const select = vi.fn();
  const listing: TokenListing<RecordRow> = {
    items: [first, second],
    failure: undefined,
    loading: false,
    pastEnd: false,
    currentPage: 1,
    pagesCount: 1,
    openEnd: true,
    goToPage: next,
    refresh,
    ...overrides,
  };
  const { container } = render(
    <MemoryRouter>
      <RecordsTable
        listing={listing}
        selected={undefined}
        onSelect={select}
        connection={{ engineOrigin: origin, result }}
        actions={null}
      />
    </MemoryRouter>,
  );
  const table = createWrapper(container).findTable();
  if (table === null) throw new Error('Expected the Records table');
  return { table, refresh, next, select };
}

it('shows the returned order, literal name and values on separate lines, and renders markup as text', () => {
  const { table } = open();
  expect(table.findColumnHeaders().map((column) => column.getElement().textContent?.trim())).toEqual([
    'Record selection',
    'Name',
    'Type',
    'Routing',
    'TTL',
    'Value',
  ]);
  expect(screen.getByRole('rowheader', { name: escapedName })).toHaveTextContent(escapedName);
  const row = screen.getByRole('rowheader', { name: escapedName }).closest('tr');
  expect(row?.textContent).toContain('TXT');
  expect(row?.textContent).toContain('Simple');
  expect(row?.textContent).toContain('300');
  expect(table.findRows().map((item) => item.getElement().querySelector('th[scope="row"]')?.textContent)).toEqual([
    escapedName,
    'alias.test.',
  ]);
  const value = screen.getByText('<mark>raw</mark>', { exact: true });
  expect(value.parentElement?.nextElementSibling).toHaveTextContent('second value');
  expect(row?.querySelector('mark')).toBeNull();
  expect(row?.textContent).toContain('Health check check-123');
});

it.each([true, false])('shows alias details, a dash for TTL, and target health %s', (evaluateTargetHealth) => {
  const items = [{ ...second, alias: { dnsName: 'target.test.', hostedZoneId: 'Z2', evaluateTargetHealth } }];
  open({ items });
  const row = screen.getByRole('rowheader', { name: 'alias.test.' }).closest('tr');
  if (row === null) throw new Error('Expected the alias row');
  expect(within(row).getByText('-', { exact: true })).toBeVisible();
  expect(row).toHaveTextContent('Alias to target.test.');
  expect(row).toHaveTextContent('Hosted zone Z2');
  expect(row).toHaveTextContent(`Evaluate target health ${evaluateTargetHealth ? 'Yes' : 'No'}`);
  expect(row).toHaveTextContent('Weighted 0');
  expect(row).toHaveTextContent('blue');
});

it('shows the identifier alone when the routing kind is absent', () => {
  open({ items: [{ ...first, routing: { identifier: 'other-policy' } }] });
  expect(screen.getByText('other-policy', { exact: true })).toBeVisible();
  expect(screen.queryByText('Simple', { exact: true })).toBeNull();
});

it('shows loading and the end of pagination in the table', () => {
  const loading = open({ items: undefined, loading: true });
  expect(loading.table.findLoadingText()?.getElement()).toHaveTextContent('Loading records');
  const end = open({ items: [], currentPage: 2, pagesCount: 2, openEnd: false, pastEnd: true });
  expect(end.table.findEmptySlot()?.getElement()).toHaveTextContent('No more records');
});

it('passes the selected row and clears it when another page is chosen', () => {
  const { select, next } = open();
  fireEvent.click(screen.getByRole('radio', { name: 'Select alias.test. TXT blue' }));
  expect(select).toHaveBeenLastCalledWith(second);
  fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
  expect(select).toHaveBeenLastCalledWith(undefined);
  expect(next).toHaveBeenCalledExactlyOnceWith(2);
});

const operation = 'ListResourceRecordSets';
const failures: [RequestFailure, string, AreaConnection['result']?][] = [
  [{ kind: 'engine-did-not-answer', operation }, 'did not answer'],
  [{ kind: 'emulator-did-not-answer', operation, message: '' }, 'Not started on port 9318', stopped],
  [{ kind: 'emulator-did-not-answer', operation, message: 'Emulator timeout.' }, 'The emulator did not answer'],
  [{ kind: 'not-implemented', operation }, 'Not implemented by the emulator'],
  [{ kind: 'access-denied', operation, message: 'Records denied.' }, 'Records denied.'],
  [{ kind: 'other', operation, code: 'InvalidInput', message: 'Unknown record type.' }, 'Unknown record type.'],
];

it.each(failures)('shows the records read failure %j inside the table and retries it', (failure, text, result) => {
  const { table, refresh } = open({ items: undefined, failure }, result);
  const slot = table.findEmptySlot()?.getElement();
  if (slot === undefined) throw new Error('Expected the records state');
  expect(within(slot).getByRole('alert')).toHaveTextContent(text);
  fireEvent.click(within(slot).getByRole('button', { name: 'Try again' }));
  expect(refresh).toHaveBeenCalledOnce();
});
