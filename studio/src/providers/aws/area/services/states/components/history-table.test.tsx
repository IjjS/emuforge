import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createRef } from 'react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import type { CheckResult } from '../../../../../../lib/engine/engine-client';
import type { AreaConnection } from '../../../components/emulator-line';
import { creationDateText } from '../../../components/format-date';
import { getExecutionHistory, type HistoryRow } from '../execution-api';
import { HistoryTable, type HistoryTableRef } from './history-table';

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('Expected an element');
  return value;
}

vi.mock('../execution-api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../execution-api')>();
  return { ...real, getExecutionHistory: vi.fn() };
});

const ui = createWrapper();
const ENGINE = 'http://127.0.0.1:8650';
const EMULATOR = { port: 9650, endpoint: 'https://127.0.0.1:9650' };
const ARN = 'arn:aws:states:us-east-1:000000000000:execution:orders:run-1';
const AT = new Date('2026-11-29T10:00:00Z');
const ROWS: HistoryRow[] = [
  { id: 1, type: 'ExecutionStarted', timestamp: AT, input: '{"a":1}' },
  { id: 2, type: 'PassStateEntered', timestamp: AT, stateName: 'Hello' },
  { id: 3, type: 'PassStateExited', timestamp: AT, stateName: 'Hello', output: '{"x":1}' },
  { id: 4, type: 'ExecutionFailed', timestamp: AT, error: 'Boom', cause: 'It broke' },
];

const CONNECTED: CheckResult = { kind: 'connected', checkedAt: 1, emulator: EMULATOR };
const NOT_STARTED: CheckResult = {
  kind: 'emulator-unreachable',
  checkedAt: 1,
  emulator: EMULATOR,
  reason: 'not_started',
  message: '',
};
const NOT_ANSWERING: CheckResult = {
  kind: 'emulator-unreachable',
  checkedAt: 1,
  emulator: EMULATOR,
  reason: 'connection_refused',
  message: 'Connection refused.',
};
const ENGINE_DOWN: CheckResult = { kind: 'engine-unreachable', checkedAt: 1, lastEmulatorPort: undefined };

function renderTable(result: CheckResult = CONNECTED, running = false) {
  const connection: AreaConnection = { engineOrigin: ENGINE, result };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const ref = createRef<HistoryTableRef>();
  render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <HistoryTable ref={ref} connection={connection} arn={ARN} running={running} />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return ref;
}

function table() {
  const found = ui.findTable();
  if (found === null) throw new Error('Expected the table');
  return found;
}
const emptyText = () => table().findEmptySlot()?.getElement().textContent ?? '';
const calls = () => vi.mocked(getExecutionHistory).mock.calls;

beforeEach(() => {
  vi.mocked(getExecutionHistory).mockReset();
});

describe("an execution's history", () => {
  it('shows a row each, oldest first: ID, type, the state or "-", time, and what the event carries', async () => {
    vi.mocked(getExecutionHistory).mockResolvedValue({ items: ROWS });
    renderTable();
    await waitFor(() => {
      expect(table().findRows()).toHaveLength(4);
    });
    const cell = (row: number, column: number) => table().findBodyCell(row, column)?.getElement().textContent ?? '';
    expect([1, 2, 3, 4].map((row) => cell(row, 1))).toEqual(['1', '2', '3', '4']);
    expect(cell(1, 2)).toBe('ExecutionStarted');
    expect(cell(1, 3)).toBe('-');
    expect(cell(2, 3)).toBe('Hello');
    expect(cell(1, 4)).toBe(creationDateText(AT));
    expect(cell(1, 5)).toContain('Input');
    expect(cell(1, 5)).toContain('"a": 1');
    expect(cell(3, 5)).toContain('Output');
    expect(cell(3, 5)).toContain('"x": 1');
    expect(cell(4, 5)).toContain('Error');
    expect(cell(4, 5)).toContain('Boom');
    expect(cell(4, 5)).toContain('Cause');
    expect(cell(4, 5)).toContain('It broke');
    expect(cell(2, 5)).toBe('-');
    expect(calls()[0]?.slice(0, 3)).toEqual([ENGINE, ARN, undefined]);
  });

  it('shows "Loading history" while read and "No events" for none', async () => {
    let answer: (page: { items: HistoryRow[] }) => void = () => undefined;
    vi.mocked(getExecutionHistory).mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    renderTable();
    expect(await screen.findByText('Loading history')).toBeInTheDocument();
    act(() => {
      answer({ items: [] });
    });
    await waitFor(() => {
      expect(emptyText()).toBe('No events');
    });
  });

  it('a next page reads with the token given; the page\'s refresh and "Refresh history" read the shown page again', async () => {
    vi.mocked(getExecutionHistory).mockResolvedValueOnce({ items: ROWS, next: 'page-2' });
    vi.mocked(getExecutionHistory).mockResolvedValue({ items: [{ id: 5, type: 'ExecutionSucceeded' }] });
    const ref = renderTable();
    await waitFor(() => {
      expect(table().findRows()).toHaveLength(4);
    });
    fireEvent.click(must(table().findPagination()).findNextPageButton().getElement());
    await waitFor(() => {
      expect(table().findBodyCell(1, 2)?.getElement().textContent).toBe('ExecutionSucceeded');
    });
    expect(calls()[1]?.[2]).toBe('page-2');
    fireEvent.click(screen.getByRole('button', { name: 'Refresh history' }));
    await waitFor(() => {
      expect(calls()).toHaveLength(3);
    });
    expect(calls()[2]?.[2]).toBe('page-2');
    act(() => {
      ref.current?.refresh();
    });
    await waitFor(() => {
      expect(calls()).toHaveLength(4);
    });
    expect(calls()[3]?.[2]).toBe('page-2');
  });

  it('says "No more events" when a later page comes back empty', async () => {
    vi.mocked(getExecutionHistory).mockResolvedValueOnce({ items: ROWS, next: 'page-2' });
    vi.mocked(getExecutionHistory).mockResolvedValue({ items: [] });
    renderTable();
    await waitFor(() => {
      expect(table().findRows()).toHaveLength(4);
    });
    fireEvent.click(must(table().findPagination()).findNextPageButton().getElement());
    await waitFor(() => {
      expect(emptyText()).toBe('No more events');
    });
  });

  const READ_CASES: Array<{ name: string; connection: CheckResult; failure: RequestFailure; shown: string[] }> = [
    {
      name: 'answers 501',
      connection: CONNECTED,
      failure: { kind: 'not-implemented', operation: 'GetExecutionHistory' },
      shown: ['Not implemented by the emulator', 'for GetExecutionHistory'],
    },
    {
      name: 'is refused for access',
      connection: CONNECTED,
      failure: { kind: 'access-denied', operation: 'GetExecutionHistory', message: 'Not allowed.' },
      shown: ['Access denied', 'GetExecutionHistory was refused: Not allowed.'],
    },
    {
      name: 'finds the emulator not started',
      connection: NOT_STARTED,
      failure: { kind: 'emulator-did-not-answer', operation: 'GetExecutionHistory', message: '' },
      shown: ['Not started on port 9650'],
    },
    {
      name: 'finds the emulator not answering',
      connection: NOT_ANSWERING,
      failure: { kind: 'emulator-did-not-answer', operation: 'GetExecutionHistory', message: 'Timed out.' },
      shown: ['Not answering at https://127.0.0.1:9650'],
    },
    {
      name: 'finds the engine not answering',
      connection: ENGINE_DOWN,
      failure: { kind: 'engine-did-not-answer', operation: 'GetExecutionHistory' },
      shown: ['The EmuForge engine at http://127.0.0.1:8650 is not answering'],
    },
    {
      name: 'gets another refusal',
      connection: CONNECTED,
      failure: { kind: 'other', operation: 'GetExecutionHistory', code: 'Boom', message: 'Failed.' },
      shown: ['The history could not be read', 'Boom: Failed.'],
    },
  ];

  it.each(READ_CASES)(
    'a read that $name shows its state, and "Retry" reads again',
    async ({ connection, failure, shown }) => {
      vi.mocked(getExecutionHistory)
        .mockRejectedValueOnce(new RequestError(failure))
        .mockResolvedValue({ items: ROWS });
      renderTable(connection);
      await waitFor(() => {
        expect(emptyText()).toContain(shown[0]);
      });
      for (const text of shown) expect(emptyText()).toContain(text);
      fireEvent.click(within(must(table().findEmptySlot()).getElement()).getByRole('button', { name: 'Retry' }));
      await waitFor(() => {
        expect(table().findRows()).toHaveLength(4);
      });
      expect(calls()).toHaveLength(2);
    },
  );
});
