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
import { listExecutions, type ExecutionRow } from '../machine-api';
import { ExecutionsTable, type ExecutionsTableRef } from './executions-table';

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('Expected an element');
  return value;
}

const indicators: { wrapText: boolean | undefined }[] = [];
vi.mock('@cloudscape-design/components/status-indicator', async (importOriginal) => {
  const real = await importOriginal<typeof import('@cloudscape-design/components/status-indicator')>();
  const Real = real.default;
  return {
    ...real,
    default: (props: React.ComponentProps<typeof Real>) => {
      indicators.push({ wrapText: props.wrapText });
      return <Real {...props} />;
    },
  };
});

vi.mock('../machine-api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../machine-api')>();
  return { ...real, listExecutions: vi.fn() };
});

const ui = createWrapper();
const ENGINE = 'http://127.0.0.1:8620';
const EMULATOR = { port: 9620, endpoint: 'https://127.0.0.1:9620' };
const ACCOUNT = 'arn:aws:states:us-east-1:000000000000';
const MACHINE = `${ACCOUNT}:stateMachine:orders`;
const OK = `${ACCOUNT}:execution:orders:ok`;
const RUN = `${ACCOUNT}:execution:orders:run`;
const START = new Date('2026-11-29T10:00:00Z');
const STOP = new Date('2026-11-29T10:00:02Z');
const ROWS: ExecutionRow[] = [
  { arn: OK, name: 'ok', status: 'SUCCEEDED', startDate: START, stopDate: STOP },
  { arn: RUN, name: 'run', status: 'RUNNING', startDate: START },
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

function renderTable(result: CheckResult = CONNECTED) {
  const connection: AreaConnection = { engineOrigin: ENGINE, result };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const ref = createRef<ExecutionsTableRef>();
  render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <ExecutionsTable ref={ref} connection={connection} arn={MACHINE} />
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
const calls = () => vi.mocked(listExecutions).mock.calls;
const select = () => {
  const found = table().findFilterSlot()?.findSelect();
  if (!found) throw new Error('Expected the status choice');
  return found;
};
function choose(value: string) {
  select().openDropdown();
  select().selectOptionByValue(value);
}

beforeEach(() => {
  vi.mocked(listExecutions).mockReset();
  indicators.length = 0;
});

describe("a machine's executions", () => {
  it('shows a row each: the name linking to its page by the ARN as one segment, the status word, start and stop', async () => {
    vi.mocked(listExecutions).mockResolvedValue({ items: ROWS });
    renderTable();
    const link = await screen.findByRole('link', { name: 'ok' });
    expect(link).toHaveAttribute('href', `/aws/states/executions/execution/${encodeURIComponent(OK)}`);
    const rows = table().findRows();
    expect(rows[0]?.getElement().textContent).toContain('Succeeded');
    expect(rows[0]?.getElement().textContent).toContain(creationDateText(STOP));
    expect(table().findBodyCell(2, 2)?.getElement().textContent).toBe('Running');
    expect(table().findBodyCell(2, 3)?.getElement().textContent).toBe(creationDateText(START));
    expect(table().findBodyCell(2, 4)?.getElement().textContent).toBe('-');
    expect(calls()[0]?.slice(0, 4)).toEqual([ENGINE, MACHINE, undefined, undefined]);
  });

  it('keeps a status and a time from breaking inside a word: a minimum width on every column', async () => {
    vi.mocked(listExecutions).mockResolvedValue({ items: ROWS });
    renderTable();
    await screen.findByRole('link', { name: 'ok' });
    const headers = table().findColumnHeaders();
    expect(headers).toHaveLength(4);
    for (const header of headers) {
      expect(Number.parseFloat(header.getElement().style.minWidth)).toBeGreaterThan(0);
    }
  });

  it('renders each status word on one line: the indicator does not wrap', async () => {
    const statuses = ['RUNNING', 'SUCCEEDED', 'FAILED', 'TIMED_OUT', 'ABORTED', 'PENDING_REDRIVE'];
    vi.mocked(listExecutions).mockResolvedValue({
      items: statuses.map((status) => ({ arn: `${ACCOUNT}:execution:orders:${status}`, name: status, status })),
    });
    renderTable();
    await screen.findByRole('link', { name: 'RUNNING' });
    expect(indicators).toHaveLength(statuses.length);
    for (const props of indicators) expect(props.wrapText).toBe(false);
  });

  it('shows "Loading executions" while read, "No executions" for none', async () => {
    let answer: (page: { items: ExecutionRow[] }) => void = () => undefined;
    vi.mocked(listExecutions).mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    renderTable();
    expect(await screen.findByText('Loading executions')).toBeInTheDocument();
    act(() => {
      answer({ items: [] });
    });
    await waitFor(() => {
      expect(emptyText()).toBe('No executions');
    });
  });

  it('the status choice offers all and the six statuses, described; a choice reads the first page of it', async () => {
    vi.mocked(listExecutions).mockResolvedValueOnce({ items: ROWS, next: 'page-2' });
    vi.mocked(listExecutions).mockResolvedValueOnce({ items: [{ arn: RUN, name: 'run' }] });
    vi.mocked(listExecutions).mockResolvedValueOnce({ items: [] });
    vi.mocked(listExecutions).mockResolvedValue({ items: ROWS });
    renderTable();
    await screen.findByRole('link', { name: 'ok' });
    expect(table().findFilterSlot()?.getElement().textContent).toContain('Shows the executions of one status.');
    select().openDropdown();
    const labels = select()
      .findDropdown()
      .findOptions()
      .map((option) => option.getElement().textContent);
    expect(labels).toEqual([
      'All statuses',
      'Running',
      'Succeeded',
      'Failed',
      'Timed out',
      'Aborted',
      'Pending redrive',
    ]);
    select().selectOptionByValue('all');
    // On the second page, a status starts again at the first.
    fireEvent.click(must(table().findPagination()).findNextPageButton().getElement());
    await waitFor(() => {
      expect(calls()).toHaveLength(2);
    });
    expect(calls()[1]?.[3]).toBe('page-2');
    choose('TIMED_OUT');
    await waitFor(() => {
      expect(calls()).toHaveLength(3);
    });
    expect(calls()[2]?.slice(2, 4)).toEqual(['TIMED_OUT', undefined]);
    await waitFor(() => {
      expect(emptyText()).toBe('No executions with this status');
    });
    choose('all');
    await waitFor(() => {
      expect(calls()).toHaveLength(4);
    });
    expect(calls()[3]?.slice(2, 4)).toEqual([undefined, undefined]);
    await screen.findByRole('link', { name: 'ok' });
  });

  it('a next page reads with the token given; "Refresh" and the page\'s refresh read the shown page again', async () => {
    vi.mocked(listExecutions).mockResolvedValueOnce({ items: ROWS, next: 'page-2' });
    vi.mocked(listExecutions).mockResolvedValue({ items: [{ arn: RUN, name: 'run' }] });
    const ref = renderTable();
    await screen.findByRole('link', { name: 'ok' });
    fireEvent.click(must(table().findPagination()).findNextPageButton().getElement());
    await screen.findByRole('link', { name: 'run' });
    expect(calls()[1]?.[3]).toBe('page-2');
    fireEvent.click(screen.getByRole('button', { name: 'Refresh executions' }));
    await waitFor(() => {
      expect(calls()).toHaveLength(3);
    });
    expect(calls()[2]?.[3]).toBe('page-2');
    act(() => {
      ref.current?.refresh();
    });
    await waitFor(() => {
      expect(calls()).toHaveLength(4);
    });
    expect(calls()[3]?.[3]).toBe('page-2');
  });

  it('says "No more executions" when a later page comes back empty after earlier pages held rows', async () => {
    vi.mocked(listExecutions).mockResolvedValueOnce({ items: ROWS, next: 'page-2' });
    vi.mocked(listExecutions).mockResolvedValue({ items: [] });
    renderTable();
    await screen.findByRole('link', { name: 'ok' });
    fireEvent.click(must(table().findPagination()).findNextPageButton().getElement());
    await waitFor(() => {
      expect(emptyText()).toBe('No more executions');
    });
  });

  const READ_CASES: Array<{ name: string; connection: CheckResult; failure: RequestFailure; shown: string[] }> = [
    {
      name: 'answers 501',
      connection: CONNECTED,
      failure: { kind: 'not-implemented', operation: 'ListExecutions' },
      shown: ['Not implemented by the emulator', 'for ListExecutions'],
    },
    {
      name: 'is refused for access',
      connection: CONNECTED,
      failure: { kind: 'access-denied', operation: 'ListExecutions', message: 'Not allowed.' },
      shown: ['Access denied', 'ListExecutions was refused: Not allowed.'],
    },
    {
      name: 'finds the emulator not started',
      connection: NOT_STARTED,
      failure: { kind: 'emulator-did-not-answer', operation: 'ListExecutions', message: '' },
      shown: ['Not started on port 9620'],
    },
    {
      name: 'finds the emulator not answering',
      connection: NOT_ANSWERING,
      failure: { kind: 'emulator-did-not-answer', operation: 'ListExecutions', message: 'Timed out.' },
      shown: ['Not answering at https://127.0.0.1:9620'],
    },
    {
      name: 'finds the engine not answering',
      connection: ENGINE_DOWN,
      failure: { kind: 'engine-did-not-answer', operation: 'ListExecutions' },
      shown: ['The EmuForge engine at http://127.0.0.1:8620 is not answering'],
    },
    {
      name: 'gets another refusal',
      connection: CONNECTED,
      failure: { kind: 'other', operation: 'ListExecutions', code: 'Boom', message: 'Failed.' },
      shown: ['The executions could not be read', 'Boom: Failed.'],
    },
  ];

  it.each(READ_CASES)(
    'a read that $name shows its state, and "Retry" reads again',
    async ({ connection, failure, shown }) => {
      vi.mocked(listExecutions).mockRejectedValueOnce(new RequestError(failure)).mockResolvedValue({ items: ROWS });
      renderTable(connection);
      await waitFor(() => {
        expect(emptyText()).toContain(shown[0]);
      });
      for (const text of shown) expect(emptyText()).toContain(text);
      if (connection !== NOT_STARTED) expect(emptyText()).not.toContain('Not started');
      if (connection !== NOT_ANSWERING) expect(emptyText()).not.toContain('Not answering at');
      fireEvent.click(within(must(table().findEmptySlot()).getElement()).getByRole('button', { name: 'Retry' }));
      await screen.findByRole('link', { name: 'ok' });
      expect(calls()).toHaveLength(2);
    },
  );
});
