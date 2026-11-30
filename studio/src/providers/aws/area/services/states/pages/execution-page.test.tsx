import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, useState, type ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useParams } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import type { CheckResult } from '../../../../../../lib/engine/engine-client';
import { AreaRootContext } from '../../../area-root';
import type { AreaConnection } from '../../../components/emulator-line';
import { creationDateText } from '../../../components/format-date';
import { PageFlashContext, type FlashResult, type PageFlash } from '../../../components/page-flash';
import { PageResourcesContext } from '../../../components/page-resources';
import {
  describeExecution,
  getExecutionHistory,
  redriveExecution,
  stopExecution,
  type Execution,
  type ExecutionRead,
  type HistoryRow,
} from '../execution-api';
import { ExecutionPage } from './execution-page';

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('Expected an element');
  return value;
}

vi.mock('../execution-api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../execution-api')>();
  return {
    ...real,
    describeExecution: vi.fn(),
    getExecutionHistory: vi.fn(),
    stopExecution: vi.fn(),
    redriveExecution: vi.fn(),
  };
});

const ui = createWrapper();
const ENGINE = 'http://127.0.0.1:8670';
const EMULATOR = { port: 9670, endpoint: 'https://127.0.0.1:9670' };
const ACCOUNT = 'arn:aws:states:us-east-1:000000000000';
const MACHINE = `${ACCOUNT}:stateMachine:orders`;
const ARN = `${ACCOUNT}:execution:orders:run-1`;
const ADDRESS = `/aws/states/executions/execution/${encodeURIComponent(ARN)}`;
const START = new Date('2026-11-29T10:00:00Z');
const STOP = new Date('2026-11-29T10:00:02Z');

const RUNNING: Execution = {
  arn: ARN,
  name: 'run-1',
  stateMachineArn: MACHINE,
  status: 'RUNNING',
  startDate: START,
  input: '{"a":1}',
};
const FAILED: Execution = {
  arn: ARN,
  name: 'run-1',
  stateMachineArn: MACHINE,
  status: 'FAILED',
  startDate: START,
  stopDate: STOP,
  input: '{"a":1}',
  output: '{"b":[1,2]}',
  error: 'Boom',
  cause: 'It broke',
  redriveCount: 1,
  redriveDate: STOP,
  redriveStatus: 'REDRIVABLE',
  versionArn: `${MACHINE}:3`,
  aliasArn: `${MACHINE}:live`,
};
/** An execution that ended as `status` and cannot be redriven. */
function ended(status: string): Execution {
  const rest: Execution = { ...FAILED, status };
  delete rest.redriveStatus;
  return rest;
}
const found = (execution: Execution): ExecutionRead => ({ kind: 'found', execution });
const EVENTS: HistoryRow[] = [
  { id: 1, type: 'ExecutionStarted', timestamp: START, input: '{"a":1}' },
  { id: 2, type: 'PassStateEntered', timestamp: START, stateName: 'Hello' },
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

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function Execution_({ connection }: { connection: AreaConnection }) {
  const { arn = '' } = useParams();
  return <ExecutionPage connection={connection} params={{ arn }} />;
}

function renderPage(result: CheckResult = CONNECTED) {
  const connection: AreaConnection = { engineOrigin: ENGINE, result };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const resources = vi.fn();

  function Flash({ children }: { children: (flash: PageFlash) => ReactNode }) {
    const [shown, setShown] = useState<FlashResult>();
    const flash: PageFlash = { show: setShown, handOver: () => undefined };
    return (
      <>
        {children(flash)}
        <div aria-label="Flash">
          {shown?.map((item, index) => (
            <div key={index}>
              {item.header}
              {item.content}
            </div>
          ))}
        </div>
      </>
    );
  }

  function Root({ children }: { children: ReactNode }) {
    const root = useRef<HTMLDivElement>(null);
    return (
      <AreaRootContext.Provider value={root}>
        <div ref={root}>{children}</div>
      </AreaRootContext.Provider>
    );
  }

  render(
    <MemoryRouter initialEntries={[ADDRESS]}>
      <Root>
        <QueryClientProvider client={client}>
          <PageResourcesContext.Provider value={resources}>
            <Flash>
              {(flash) => (
                <PageFlashContext.Provider value={flash}>
                  <Routes>
                    <Route
                      path="/aws/states/executions/execution/:arn"
                      element={<Execution_ connection={connection} />}
                    />
                    <Route path="/aws/states/state-machines/machine/:arn" element={<p>Machine page</p>} />
                    <Route path="/aws/states/state-machines" element={<p>State machines page</p>} />
                  </Routes>
                </PageFlashContext.Provider>
              )}
            </Flash>
          </PageResourcesContext.Provider>
        </QueryClientProvider>
      </Root>
    </MemoryRouter>,
  );
  return { resources };
}

const heading = () => screen.getByRole('heading', { level: 1 });
const flashText = () => screen.getByLabelText('Flash').textContent ?? '';
const pageText = () => document.body.textContent ?? '';
const button = (name: string) => screen.getByRole('button', { name });
const describes = () => vi.mocked(describeExecution).mock.calls;
const histories = () => vi.mocked(getExecutionHistory).mock.calls;

function modal() {
  const dialog = ui.findModal();
  if (dialog === null) throw new Error('Expected a dialog');
  return dialog;
}

async function openStop() {
  fireEvent.click(await screen.findByRole('button', { name: 'Stop' }));
  await waitFor(() => {
    expect(ui.findModal()).not.toBeNull();
  });
}

beforeEach(() => {
  vi.mocked(describeExecution).mockReset();
  vi.mocked(getExecutionHistory).mockReset();
  vi.mocked(stopExecution).mockReset();
  vi.mocked(redriveExecution).mockReset();
  vi.mocked(getExecutionHistory).mockResolvedValue({ items: EVENTS });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('S6, an execution', () => {
  it('is titled by the execution\'s name off the address before any read answers, and names its resources "executions"', async () => {
    vi.mocked(describeExecution).mockReturnValue(new Promise(() => undefined));
    const { resources } = renderPage();
    expect(heading()).toHaveTextContent('run-1');
    expect(await screen.findByText('Loading execution')).toBeInTheDocument();
    expect(resources).toHaveBeenCalledWith({ word: 'executions' });
    expect(describes()[0]?.slice(0, 2)).toEqual([ENGINE, ARN]);
  });

  it('shows what the emulator gave: the status, the machine linking to S3, the times, input and output indented, error, cause, redrive and ARNs', async () => {
    vi.mocked(describeExecution).mockResolvedValue(found(FAILED));
    renderPage();
    expect(await screen.findByText('Failed')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'orders' });
    expect(link).toHaveAttribute('href', `/aws/states/state-machines/machine/${encodeURIComponent(MACHINE)}`);
    const text = pageText();
    expect(text).toContain(creationDateText(START));
    expect(text).toContain(creationDateText(STOP));
    expect(text).toContain('Boom');
    expect(text).toContain('It broke');
    expect(text).toContain('Redrive count');
    expect(text).toContain(`${MACHINE}:3`);
    expect(text).toContain(`${MACHINE}:live`);
    expect(text).toMatch(/"a": 1/);
    expect(text).toMatch(/"b": \[\s*1,\s*2\s*\]/);
    // The copy controls copy the emulator's text, not the indented one.
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    fireEvent.click(button('Copy input'));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith('{"a":1}');
    });
    fireEvent.click(button('Copy output'));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith('{"b":[1,2]}');
    });
    await waitFor(() => {
      expect(screen.getByRole('table', { name: 'History' })).toBeInTheDocument();
    });
  });

  it('shows the error and cause of a failed run in an error alert above Details, and "ended without output" for an empty Output', async () => {
    const rest: Execution = { ...FAILED };
    delete rest.output;
    vi.mocked(describeExecution).mockResolvedValue(found(rest));
    renderPage();
    await screen.findByText('Failed');
    const alert = must(ui.findAlert()).getElement();
    expect(alert.textContent).toContain('Boom');
    expect(alert.textContent).toContain('It broke');
    const details = screen.getByRole('heading', { name: 'Details' });
    expect(alert.compareDocumentPosition(details)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(screen.getByText('The execution ended without output.')).toBeInTheDocument();
    expect(screen.queryByText('There is no output yet.')).not.toBeInTheDocument();
  });

  it.each(['TIMED_OUT', 'ABORTED'] as const)('says a %s run ended without output', async (status) => {
    const rest: Execution = { ...FAILED, status };
    delete rest.output;
    vi.mocked(describeExecution).mockResolvedValue(found(rest));
    renderPage();
    await screen.findByText('The execution ended without output.');
    expect(screen.queryByText('There is no output yet.')).not.toBeInTheDocument();
  });

  it("shows the history oldest first, read with the execution's ARN", async () => {
    vi.mocked(describeExecution).mockResolvedValue(found(FAILED));
    renderPage();
    await screen.findByText('ExecutionStarted');
    expect(screen.getByText('PassStateEntered')).toBeInTheDocument();
    expect(histories()[0]?.slice(0, 3)).toEqual([ENGINE, ARN, undefined]);
  });

  it('an execution the emulator does not hold is "Execution not found" with its message, and its history is not read', async () => {
    vi.mocked(describeExecution).mockResolvedValue({ kind: 'not-found', message: "Execution Does Not Exist: 'x'" });
    renderPage();
    expect(await screen.findByText('Execution not found')).toBeInTheDocument();
    expect(pageText()).toContain("Execution Does Not Exist: 'x'");
    expect(histories()).toHaveLength(0);
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
  });

  const READ_CASES: Array<{ name: string; connection: CheckResult; failure: RequestFailure; shown: string[] }> = [
    {
      name: 'answers 501',
      connection: CONNECTED,
      failure: { kind: 'not-implemented', operation: 'DescribeExecution' },
      shown: ['Not implemented by the emulator', 'for DescribeExecution'],
    },
    {
      name: 'is refused for access',
      connection: CONNECTED,
      failure: { kind: 'access-denied', operation: 'DescribeExecution', message: 'Not allowed.' },
      shown: ['Access denied', 'DescribeExecution was refused: Not allowed.'],
    },
    {
      name: 'finds the emulator not started',
      connection: NOT_STARTED,
      failure: { kind: 'emulator-did-not-answer', operation: 'DescribeExecution', message: '' },
      shown: ['Not started on port 9670'],
    },
    {
      name: 'finds the emulator not answering',
      connection: NOT_ANSWERING,
      failure: { kind: 'emulator-did-not-answer', operation: 'DescribeExecution', message: 'Timed out.' },
      shown: ['Not answering at https://127.0.0.1:9670'],
    },
    {
      name: 'finds the engine not answering',
      connection: ENGINE_DOWN,
      failure: { kind: 'engine-did-not-answer', operation: 'DescribeExecution' },
      shown: ['The EmuForge engine at http://127.0.0.1:8670 is not answering'],
    },
    {
      name: 'gets another refusal',
      connection: CONNECTED,
      failure: { kind: 'other', operation: 'DescribeExecution', code: 'Boom', message: 'Failed.' },
      shown: ['The execution could not be read', 'Boom: Failed.'],
    },
  ];

  it.each(READ_CASES)(
    'a read that $name shows its state, and "Retry" reads again',
    async ({ connection, failure, shown }) => {
      vi.mocked(describeExecution).mockRejectedValueOnce(new RequestError(failure)).mockResolvedValue(found(FAILED));
      renderPage(connection);
      await screen.findByText(shown[0] ?? '');
      for (const text of shown) expect(pageText()).toContain(text);
      fireEvent.click(button('Retry'));
      expect(await screen.findByText('Failed')).toBeInTheDocument();
      expect(describes()).toHaveLength(2);
    },
  );

  it('the history\'s read failure is shown in the history\'s place, with "Retry"', async () => {
    vi.mocked(describeExecution).mockResolvedValue(found(FAILED));
    vi.mocked(getExecutionHistory)
      .mockRejectedValueOnce(
        new RequestError({ kind: 'other', operation: 'GetExecutionHistory', code: 'Boom', message: 'Failed.' }),
      )
      .mockResolvedValue({ items: EVENTS });
    renderPage();
    await screen.findByText('The history could not be read');
    fireEvent.click(button('Retry'));
    expect(await screen.findByText('ExecutionStarted')).toBeInTheDocument();
  });

  it('while running reads both again every 2 seconds, the shown history page again, and stops when it is no longer running', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(describeExecution).mockResolvedValueOnce(found(RUNNING)).mockResolvedValueOnce(found(RUNNING));
    vi.mocked(describeExecution).mockResolvedValue(found(ended('FAILED')));
    renderPage();
    await screen.findByText('Running');
    expect(describes()).toHaveLength(1);
    expect(histories()).toHaveLength(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(describes()).toHaveLength(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    await waitFor(() => {
      expect(describes()).toHaveLength(2);
      expect(histories()).toHaveLength(2);
    });
    expect(histories()[1]?.[2]).toBeUndefined();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });
    await screen.findByText('Failed');
    expect(describes()).toHaveLength(3);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(describes()).toHaveLength(3);
    // The two reads while it ran, and the one made when it turned to ended.
    expect(histories()).toHaveLength(3);
    const afterEnd = histories().length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(histories()).toHaveLength(afterEnd);
  });

  it('when the execution turns from running to ended, reads the shown history page once more, and no more after it', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(describeExecution).mockResolvedValueOnce(found(RUNNING));
    vi.mocked(describeExecution).mockResolvedValue(found(ended('SUCCEEDED')));
    // The read made while it ran has no end event; the one after it has.
    vi.mocked(getExecutionHistory)
      .mockResolvedValueOnce({ items: EVENTS })
      .mockResolvedValue({ items: [...EVENTS, { id: 3, type: 'ExecutionSucceeded', timestamp: STOP }] });
    renderPage();
    await screen.findByText('Running');
    await screen.findByText('PassStateEntered');
    expect(histories()).toHaveLength(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });
    await screen.findByText('Succeeded');
    expect(await screen.findByText('ExecutionSucceeded')).toBeInTheDocument();
    expect(describes()).toHaveLength(2);
    expect(histories()).toHaveLength(2);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });
    expect(describes()).toHaveLength(2);
    expect(histories()).toHaveLength(2);
  });

  it('offers "Stop" only while it is running', async () => {
    vi.mocked(describeExecution).mockResolvedValueOnce(found(FAILED));
    renderPage();
    await screen.findByText('Failed');
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
  });

  it('"Redrive" is available while the emulator says REDRIVABLE', async () => {
    vi.mocked(describeExecution).mockResolvedValue(found(FAILED));
    renderPage();
    await screen.findByText('Failed');
    expect(button('Redrive')).not.toHaveAttribute('aria-disabled');
  });
});

describe('S6, redrive unavailable', () => {
  it("says the emulator's redriveStatusReason when it gives one", async () => {
    vi.mocked(describeExecution).mockResolvedValue(
      found({
        ...FAILED,
        redriveStatus: 'NOT_REDRIVABLE',
        redriveStatusReason: 'Succeeded executions cannot be redriven.',
      }),
    );
    renderPage();
    await screen.findByText('Failed');
    expect(button('Redrive')).toHaveAttribute('aria-disabled', 'true');
    expect(button('Redrive')).toHaveAccessibleDescription('Succeeded executions cannot be redriven.');
  });

  it('says "The emulator does not redrive this execution." when it gives none', async () => {
    vi.mocked(describeExecution).mockResolvedValue(found({ ...FAILED, redriveStatus: 'NOT_REDRIVABLE' }));
    renderPage();
    await screen.findByText('Failed');
    expect(button('Redrive')).toHaveAttribute('aria-disabled', 'true');
    expect(button('Redrive')).toHaveAccessibleDescription('The emulator does not redrive this execution.');
  });
});

describe('S6, stop', () => {
  async function stopWith() {
    await openStop();
    const [, stop] = must(modal().findFooter()).findAllButtons();
    fireEvent.click(must(stop).getElement());
  }

  it('closes the dialog, shows "Execution run-1 stopped." and reads both again', async () => {
    vi.mocked(describeExecution).mockResolvedValueOnce(found(RUNNING));
    vi.mocked(describeExecution).mockResolvedValue(found({ ...RUNNING, status: 'ABORTED', stopDate: STOP }));
    vi.mocked(stopExecution).mockResolvedValue(undefined);
    renderPage();
    await stopWith();
    await waitFor(() => {
      expect(flashText()).toContain('Execution run-1 stopped.');
    });
    expect(ui.findModal()).toBeNull();
    expect(vi.mocked(stopExecution).mock.calls[0]?.slice(0, 3)).toEqual([ENGINE, ARN, {}]);
    expect(await screen.findByText('Aborted')).toBeInTheDocument();
    expect(describes().length).toBeGreaterThanOrEqual(2);
    expect(histories().length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
  });

  it('says "ended" and not "stopped" when the stop answers 200 and the read after it answers SUCCEEDED', async () => {
    vi.mocked(describeExecution).mockResolvedValueOnce(found(RUNNING));
    vi.mocked(describeExecution).mockResolvedValue(found(ended('SUCCEEDED')));
    vi.mocked(stopExecution).mockResolvedValue(undefined);
    renderPage();
    await stopWith();
    await waitFor(() => {
      expect(flashText()).toContain('Execution run-1 ended: Succeeded. It can no longer be stopped.');
    });
    expect(flashText()).not.toContain('Execution run-1 stopped.');
    expect(ui.findModal()).toBeNull();
    expect(screen.getByRole('button', { name: 'Refresh' })).toHaveFocus();
  });

  it('says "stopped" and focuses "Refresh" when the stop answers 200 and the read after it answers ABORTED', async () => {
    vi.mocked(describeExecution).mockResolvedValueOnce(found(RUNNING));
    vi.mocked(describeExecution).mockResolvedValue(found({ ...RUNNING, status: 'ABORTED', stopDate: STOP }));
    vi.mocked(stopExecution).mockResolvedValue(undefined);
    renderPage();
    await stopWith();
    await waitFor(() => {
      expect(flashText()).toContain('Execution run-1 stopped.');
    });
    expect(flashText()).not.toContain('ended');
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Refresh' })).toHaveFocus();
    });
  });

  const ORDERS = [
    ['the execution answers first', true],
    ['the history answers first', false],
  ] as const;

  it.each(ORDERS)(
    "(order) with %s and a 2-second read answering last, the flash stays and the status is the later read's",
    async (_, executionFirst) => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const poll = deferred<ExecutionRead>();
      const after = deferred<ExecutionRead>();
      const historyAfter = deferred<{ items: HistoryRow[] }>();
      vi.mocked(describeExecution)
        .mockResolvedValueOnce(found(RUNNING))
        .mockReturnValueOnce(poll.promise)
        .mockReturnValueOnce(after.promise);
      vi.mocked(stopExecution).mockResolvedValue(undefined);
      renderPage();
      await screen.findByText('Running');
      // The 2-second read goes out and stays out.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2_000);
      });
      await waitFor(() => {
        expect(describes()).toHaveLength(2);
      });
      vi.mocked(getExecutionHistory).mockReturnValueOnce(historyAfter.promise);
      await stopWith();
      await waitFor(() => {
        expect(describes()).toHaveLength(3);
      });
      // What the flash says waits for the read after the stop.
      expect(flashText()).toBe('');
      const stoppedRead = found({ ...RUNNING, status: 'ABORTED', stopDate: STOP });
      await act(async () => {
        if (executionFirst) {
          after.resolve(stoppedRead);
          historyAfter.resolve({ items: EVENTS });
        } else {
          historyAfter.resolve({ items: EVENTS });
          after.resolve(stoppedRead);
        }
        await Promise.resolve();
      });
      await screen.findByText('Aborted');
      await act(async () => {
        poll.resolve(found(RUNNING));
        await Promise.resolve();
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(screen.getByText('Aborted')).toBeInTheDocument();
      expect(screen.queryByText('Running')).toBeNull();
      expect(flashText()).toContain('Execution run-1 stopped.');
    },
  );

  it('closes an open stop dialog, sends nothing and focuses "Refresh" when a 2-second read finds the execution ended', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(describeExecution).mockResolvedValueOnce(found(RUNNING));
    vi.mocked(describeExecution).mockResolvedValue(found(ended('SUCCEEDED')));
    renderPage();
    await openStop();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });
    await screen.findByText('Succeeded');
    await waitFor(() => {
      expect(ui.findModal()).toBeNull();
    });
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
    expect(button('Refresh')).toHaveFocus();
    expect(vi.mocked(stopExecution)).not.toHaveBeenCalled();
    expect(flashText()).toContain('Execution run-1 ended: Succeeded. It can no longer be stopped.');
    expect(document.querySelector('[aria-live="polite"]')?.textContent).toContain(
      'Execution run-1 ended: Succeeded. It can no longer be stopped.',
    );
  });

  it('keeps the dialog while its stop is pending when a read answers ABORTED, then says "stopped" and not "ended"', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const stopping = deferred<undefined>();
    vi.mocked(describeExecution).mockResolvedValueOnce(found(RUNNING));
    vi.mocked(describeExecution).mockResolvedValue(found({ ...RUNNING, status: 'ABORTED', stopDate: STOP }));
    vi.mocked(stopExecution).mockReturnValue(stopping.promise);
    renderPage();
    await openStop();
    const [, stop] = must(modal().findFooter()).findAllButtons();
    fireEvent.click(must(stop).getElement());
    await waitFor(() => {
      expect(vi.mocked(stopExecution)).toHaveBeenCalledOnce();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });
    await screen.findByText('Aborted');
    expect(ui.findModal()).not.toBeNull();
    await act(async () => {
      stopping.resolve(undefined);
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(flashText()).toContain('Execution run-1 stopped.');
    });
    expect(ui.findModal()).toBeNull();
    expect(flashText()).not.toContain('ended');
    expect(document.querySelector('[aria-live="polite"]')?.textContent ?? '').not.toContain('ended');
  });

  it('shows no flash when the execution ends with the dialog closed', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(describeExecution).mockResolvedValueOnce(found(RUNNING));
    vi.mocked(describeExecution).mockResolvedValue(found(ended('SUCCEEDED')));
    renderPage();
    await screen.findByRole('button', { name: 'Stop' });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });
    await screen.findByText('Succeeded');
    expect(flashText()).toBe('');
  });

  it('does not bring the dialog back when a redrive runs the execution again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(describeExecution).mockResolvedValueOnce(found(RUNNING));
    vi.mocked(describeExecution).mockResolvedValueOnce(found(ended('SUCCEEDED')));
    vi.mocked(describeExecution).mockResolvedValue(found(RUNNING));
    renderPage();
    await openStop();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });
    await screen.findByText('Succeeded');
    await waitFor(() => {
      expect(ui.findModal()).toBeNull();
    });
    fireEvent.click(button('Refresh'));
    await screen.findByRole('button', { name: 'Stop' });
    expect(ui.findModal()).toBeNull();
  });

  it("a refused stop keeps the dialog open with StopExecution and the emulator's reason", async () => {
    vi.mocked(describeExecution).mockResolvedValue(found(RUNNING));
    vi.mocked(stopExecution).mockRejectedValue(
      new RequestError({ kind: 'other', operation: 'StopExecution', code: 'ExecutionDoesNotExist', message: 'Gone.' }),
    );
    renderPage();
    await stopWith();
    await waitFor(() => {
      expect(within(modal().getElement()).getByText(/StopExecution failed/)).toBeInTheDocument();
    });
    expect(modal().getElement().textContent).toContain('Gone.');
    expect(flashText()).toBe('');
  });

  it('(501) StopExecution leaves "Stop" on the page, and the dialog opened again is unavailable with the operation named', async () => {
    vi.mocked(describeExecution).mockResolvedValue(found(RUNNING));
    vi.mocked(stopExecution).mockRejectedValue(
      new RequestError({ kind: 'not-implemented', operation: 'StopExecution' }),
    );
    renderPage();
    await stopWith();
    await waitFor(() => {
      expect(modal().getElement().textContent).toContain('Not implemented by the emulator');
    });
    const [cancel] = must(modal().findFooter()).findAllButtons();
    fireEvent.click(must(cancel).getElement());
    await waitFor(() => {
      expect(ui.findModal()).toBeNull();
    });
    await openStop();
    expect(modal().getElement().textContent).toContain('StopExecution');
    const [, stop] = must(modal().findFooter()).findAllButtons();
    expect(must(stop).getElement()).toBeDisabled();
    expect(vi.mocked(stopExecution)).toHaveBeenCalledTimes(1);
  });
});

describe('S6, redrive', () => {
  it('shows "Execution run-1 redriven.", reads both again, and goes on reading every 2 seconds while it runs', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(describeExecution).mockResolvedValueOnce(found(FAILED));
    vi.mocked(describeExecution).mockResolvedValueOnce(found({ ...FAILED, status: 'RUNNING' }));
    vi.mocked(describeExecution).mockResolvedValue(found(ended('SUCCEEDED')));
    vi.mocked(redriveExecution).mockResolvedValue(undefined);
    renderPage();
    await screen.findByText('Failed');
    fireEvent.click(button('Redrive'));
    await waitFor(() => {
      expect(flashText()).toContain('Execution run-1 redriven.');
    });
    expect(vi.mocked(redriveExecution).mock.calls[0]?.slice(0, 2)).toEqual([ENGINE, ARN]);
    await screen.findByText('Running');
    expect(histories().length).toBeGreaterThanOrEqual(2);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });
    await screen.findByText('Succeeded');
    expect(describes()).toHaveLength(3);
    expect(flashText()).toContain('Execution run-1 redriven.');
  });

  it.each([
    ['the execution answers first', true],
    ['the history answers first', false],
  ] as const)(
    "(order) with %s, the flash stays and the status is the read after the redrive's",
    async (_, executionFirst) => {
      const after = deferred<ExecutionRead>();
      const historyAfter = deferred<{ items: HistoryRow[] }>();
      vi.mocked(describeExecution).mockResolvedValueOnce(found(FAILED)).mockReturnValueOnce(after.promise);
      vi.mocked(redriveExecution).mockResolvedValue(undefined);
      renderPage();
      await screen.findByText('Failed');
      vi.mocked(getExecutionHistory).mockReturnValueOnce(historyAfter.promise);
      fireEvent.click(button('Redrive'));
      await waitFor(() => {
        expect(describes()).toHaveLength(2);
      });
      await act(async () => {
        if (executionFirst) {
          after.resolve(found(ended('SUCCEEDED')));
          historyAfter.resolve({ items: EVENTS });
        } else {
          historyAfter.resolve({ items: EVENTS });
          after.resolve(found(ended('SUCCEEDED')));
        }
        await Promise.resolve();
      });
      await screen.findByText('Succeeded');
      expect(flashText()).toContain('Execution run-1 redriven.');
    },
  );

  it('a refusal (ExecutionNotRedrivable) shows its operation and reason in the flash as an error, the page still shown', async () => {
    vi.mocked(describeExecution).mockResolvedValue(found(FAILED));
    vi.mocked(redriveExecution).mockRejectedValue(
      new RequestError({
        kind: 'other',
        operation: 'RedriveExecution',
        code: 'ExecutionNotRedrivable',
        message: 'Too old.',
      }),
    );
    renderPage();
    await screen.findByText('Failed');
    fireEvent.click(button('Redrive'));
    await waitFor(() => {
      expect(flashText()).toContain('RedriveExecution failed');
    });
    expect(flashText()).toContain('ExecutionNotRedrivable');
    expect(flashText()).toContain('Too old.');
    expect(screen.getByText('Failed')).toBeInTheDocument();
    expect(button('Redrive')).not.toHaveAttribute('aria-disabled');
  });

  it('(501) RedriveExecution leaves the control on the page, unavailable, with the operation named', async () => {
    vi.mocked(describeExecution).mockResolvedValue(found(FAILED));
    vi.mocked(redriveExecution).mockRejectedValue(
      new RequestError({ kind: 'not-implemented', operation: 'RedriveExecution' }),
    );
    renderPage();
    await screen.findByText('Failed');
    fireEvent.click(button('Redrive'));
    await waitFor(() => {
      expect(button('Redrive')).toHaveAttribute('aria-disabled', 'true');
    });
    expect(button('Redrive')).toHaveAccessibleDescription(expect.stringContaining('RedriveExecution'));
    expect(flashText()).toContain('Not implemented by the emulator');
    expect(flashText()).toContain('RedriveExecution');
    expect(flashText()).not.toContain('redriven');
    fireEvent.click(button('Redrive'));
    expect(vi.mocked(redriveExecution)).toHaveBeenCalledTimes(1);
  });
});
