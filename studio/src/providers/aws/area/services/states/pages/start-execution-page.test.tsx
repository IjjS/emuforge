import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useRef } from 'react';
import { MemoryRouter, Route, Routes, useParams } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError, requestFailure, type RequestFailure } from '../../../../../../lib/aws/request';
import type { CheckResult } from '../../../../../../lib/engine/engine-client';
import { AreaRootContext } from '../../../area-root';
import type { AreaConnection } from '../../../components/emulator-line';
import { creationDateText } from '../../../components/format-date';
import { PageFlashContext, type PageFlash } from '../../../components/page-flash';
import { PageResourcesContext } from '../../../components/page-resources';
import { describeStateMachine, type MachineRead, type StateMachine } from '../machine-api';
import { SCREENS } from '../screens';
import { checkExecutionName, startExecution, startSyncExecution, type ExpressResult } from '../start-api';
import { StartExecutionPage } from './start-execution-page';

vi.mock('../machine-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../machine-api')>()),
  describeStateMachine: vi.fn(),
}));
vi.mock('../start-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../start-api')>()),
  checkExecutionName: vi.fn(),
  startExecution: vi.fn(),
  startSyncExecution: vi.fn(),
}));

const ui = createWrapper();
const ENGINE = 'http://127.0.0.1:8671';
const EMULATOR = { port: 9671, endpoint: 'https://127.0.0.1:9671' };
const ACCOUNT = 'arn:aws:states:us-east-1:000000000000';
const MACHINE = `${ACCOUNT}:stateMachine:orders`;
const ADDRESS = `/aws/states/state-machines/machine/${encodeURIComponent(MACHINE)}/start`;
const executionArn = (name: string) => `${ACCOUNT}:execution:orders:${name}`;
const START = new Date('2026-11-29T10:00:00Z');
const STOP = new Date('2026-11-29T10:00:02Z');

const STANDARD: StateMachine = { arn: MACHINE, name: 'orders', type: 'STANDARD', status: 'ACTIVE' };
const EXPRESS: StateMachine = { arn: MACHINE, name: 'orders', type: 'EXPRESS', status: 'ACTIVE' };
const found = (machine: StateMachine): MachineRead => ({ kind: 'found', machine });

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
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function Start({ connection }: { connection: AreaConnection }) {
  const { arn = '' } = useParams();
  return <StartExecutionPage connection={connection} params={{ arn }} />;
}

function renderPage(result: CheckResult = CONNECTED) {
  const connection: AreaConnection = { engineOrigin: ENGINE, result };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const resources = vi.fn();
  const handOver = vi.fn<PageFlash['handOver']>();
  function Root() {
    const root = useRef<HTMLDivElement>(null);
    return (
      <AreaRootContext.Provider value={root}>
        <div ref={root}>
          <PageResourcesContext.Provider value={resources}>
            <PageFlashContext.Provider value={{ show: vi.fn(), handOver }}>
              <Routes>
                <Route
                  path="/aws/states/state-machines/machine/:arn/start"
                  element={<Start connection={connection} />}
                />
                <Route path="/aws/states/state-machines/machine/:arn" element={<p>Machine page</p>} />
              </Routes>
            </PageFlashContext.Provider>
          </PageResourcesContext.Provider>
        </div>
      </AreaRootContext.Provider>
    );
  }
  render(
    <MemoryRouter initialEntries={[ADDRESS]}>
      <QueryClientProvider client={client}>
        <Root />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return { resources, handOver };
}

const findResult = (name: string) => screen.findByRole('heading', { level: 2, name });
const statusIndicators = () => ui.findAllStatusIndicators().map((each) => (each.getElement().textContent ?? '').trim());
const pageText = () => document.body.textContent ?? '';
const button = (name: string) => screen.getByRole('button', { name });
const nameInput = () => screen.getByRole('textbox', { name: /Name/ });
const inputBox = () => screen.getByRole('textbox', { name: /Input/ });
const inProgress = () => ui.findAllButtons().some((each) => each.findLoadingIndicator() !== null);
const alertText = () => (screen.getByRole('alert').textContent ?? '').replace(/\s+/g, ' ').trim();

async function open(machine: StateMachine = STANDARD) {
  vi.mocked(describeStateMachine).mockResolvedValue(found(machine));
  const rendered = renderPage();
  await screen.findByRole('button', { name: 'Start' });
  return rendered;
}

function type(box: HTMLElement, value: string) {
  fireEvent.change(box, { target: { value } });
}

type FailureOf = RequestFailure extends infer F ? (F extends unknown ? Omit<F, 'operation'> : never) : never;
const refused = (operation: string, failure: FailureOf): RequestError =>
  new RequestError({ ...failure, operation } as RequestFailure);

const RESULT: ExpressResult = {
  arn: executionArn('run-1'),
  name: 'run-1',
  status: 'SUCCEEDED',
  startDate: START,
  stopDate: STOP,
  output: '{"b":[1,2]}',
};

beforeEach(() => {
  vi.mocked(describeStateMachine).mockReset();
  vi.mocked(checkExecutionName).mockReset();
  vi.mocked(startExecution).mockReset();
  vi.mocked(startSyncExecution).mockReset();
  vi.mocked(checkExecutionName).mockResolvedValue('free');
  vi.mocked(startExecution).mockResolvedValue({ arn: executionArn('run-1') });
  vi.mocked(startSyncExecution).mockResolvedValue(RESULT);
});

describe('S5, Start execution', () => {
  it('opens with the title, the machine’s name and type, the input {}, the optional name and its rule, and the notice word', async () => {
    const { resources } = await open();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Start execution');
    expect(resources).toHaveBeenCalledWith({ word: 'executions' });
    expect(vi.mocked(describeStateMachine).mock.calls[0]?.slice(0, 2)).toEqual([ENGINE, MACHINE]);
    expect(screen.getByRole('link', { name: 'orders' })).toHaveAttribute(
      'href',
      `/aws/states/state-machines/machine/${encodeURIComponent(MACHINE)}`,
    );
    expect(pageText()).toContain('Standard');
    expect(inputBox()).toHaveValue('{}');
    expect(nameInput()).toHaveValue('');
    expect(pageText()).toContain('Name - optional');
    expect(pageText()).toContain(
      '1 to 80 characters. No spaces or line breaks, and none of < > { } [ ] ? * " # % \\ ^ | ~ ` $ & , ; : /',
    );
    expect(startExecution).not.toHaveBeenCalled();
  });

  it('is titled "Start execution" with the crumbs State machines > {machine} > Start execution before any read', () => {
    const screenOfS5 = SCREENS.find((each) => each.paths.includes('/aws/states/state-machines/machine/{arn}/start'));
    expect(screenOfS5?.title).toBe('Start execution');
    expect(
      typeof screenOfS5?.crumbs === 'function' && screenOfS5.crumbs({ arn: MACHINE }, new URLSearchParams()),
    ).toEqual([
      { text: 'State machines', href: '/aws/states/state-machines' },
      { text: 'orders', href: `/aws/states/state-machines/machine/${encodeURIComponent(MACHINE)}` },
      { text: 'Start execution' },
    ]);
  });

  it('a machine the emulator does not hold is "State machine not found" with its message, and nothing can be started', async () => {
    vi.mocked(describeStateMachine).mockResolvedValue({
      kind: 'not-found',
      message: "State Machine Does Not Exist: 'x'",
    });
    renderPage();
    expect(await screen.findByText('State machine not found')).toBeInTheDocument();
    expect(pageText()).toContain("State Machine Does Not Exist: 'x'");
    expect(screen.queryByRole('button', { name: 'Start' })).toBeNull();
  });

  const READ_CASES: Array<{ name: string; connection: CheckResult; failure: RequestFailure; shown: string[] }> = [
    {
      name: 'answers 501',
      connection: CONNECTED,
      failure: { kind: 'not-implemented', operation: 'DescribeStateMachine' },
      shown: ['Not implemented by the emulator', 'for DescribeStateMachine'],
    },
    {
      name: 'is refused for access',
      connection: CONNECTED,
      failure: { kind: 'access-denied', operation: 'DescribeStateMachine', message: 'Not allowed.' },
      shown: ['Access denied', 'DescribeStateMachine was refused: Not allowed.'],
    },
    {
      name: 'finds the emulator not started',
      connection: NOT_STARTED,
      failure: { kind: 'emulator-did-not-answer', operation: 'DescribeStateMachine', message: '' },
      shown: ['Not started on port 9671'],
    },
    {
      name: 'finds the emulator not answering',
      connection: NOT_ANSWERING,
      failure: { kind: 'emulator-did-not-answer', operation: 'DescribeStateMachine', message: 'Timed out.' },
      shown: ['Not answering at https://127.0.0.1:9671'],
    },
    {
      name: 'finds the engine not answering',
      connection: ENGINE_DOWN,
      failure: { kind: 'engine-did-not-answer', operation: 'DescribeStateMachine' },
      shown: ['The EmuForge engine at http://127.0.0.1:8671 is not answering'],
    },
    {
      name: 'gets another refusal',
      connection: CONNECTED,
      failure: { kind: 'other', operation: 'DescribeStateMachine', code: 'Boom', message: 'Failed.' },
      shown: ['The state machine could not be read', 'Boom: Failed.'],
    },
  ];

  it.each(READ_CASES)(
    'the machine’s read that $name shows its state, and "Retry" reads again',
    async ({ connection, failure, shown }) => {
      vi.mocked(describeStateMachine)
        .mockRejectedValueOnce(new RequestError(failure))
        .mockResolvedValue(found(STANDARD));
      renderPage(connection);
      await screen.findByText(shown[0] ?? '');
      for (const text of shown) expect(pageText()).toContain(text);
      expect(screen.queryByRole('button', { name: 'Start' })).toBeNull();
      fireEvent.click(button('Retry'));
      expect(await screen.findByRole('button', { name: 'Start' })).toBeInTheDocument();
      expect(describeStateMachine).toHaveBeenCalledTimes(2);
    },
  );

  it('a Standard start with a name checks the name, then sends StartExecution with the name and the input as entered', async () => {
    await open();
    type(nameInput(), 'run-1');
    type(inputBox(), '{ "a": 1 }');
    fireEvent.click(button('Start'));
    await waitFor(() => {
      expect(startExecution).toHaveBeenCalledOnce();
    });
    expect(vi.mocked(checkExecutionName).mock.calls[0]?.slice(0, 3)).toEqual([ENGINE, MACHINE, 'run-1']);
    expect(vi.mocked(startExecution).mock.calls[0]?.slice(0, 2)).toEqual([
      ENGINE,
      { machineArn: MACHINE, name: 'run-1', input: '{ "a": 1 }' },
    ]);
    expect(startSyncExecution).not.toHaveBeenCalled();
  });

  it('a Standard start with no name sends StartExecution without the name check and without a name', async () => {
    await open();
    fireEvent.click(button('Start'));
    await waitFor(() => {
      expect(startExecution).toHaveBeenCalledOnce();
    });
    expect(checkExecutionName).not.toHaveBeenCalled();
    expect(vi.mocked(startExecution).mock.calls[0]?.[1]).toEqual({ machineArn: MACHINE, input: '{}' });
  });

  it('(hand-over) started → S6 of the new execution’s ARN with "Execution {name} started."', async () => {
    const { handOver } = await open();
    vi.mocked(startExecution).mockResolvedValue({ arn: executionArn('run.1') });
    type(nameInput(), 'run.1');
    fireEvent.click(button('Start'));
    await waitFor(() => {
      expect(handOver).toHaveBeenCalledOnce();
    });
    const [path, items] = handOver.mock.calls[0] ?? [];
    expect(path).toBe(`/aws/states/executions/execution/${encodeURIComponent(executionArn('run.1'))}`);
    expect(items?.[0]?.type).toBe('success');
    const { container } = render(<>{items?.[0]?.content}</>);
    expect((container.textContent ?? '').replace(/\s+/g, ' ').trim()).toBe('Execution run.1 started.');
  });

  it('shows "Start" in progress until a Standard start answers, and a second press sends nothing', async () => {
    const pending = deferred<{ arn: string }>();
    vi.mocked(startExecution).mockReturnValue(pending.promise);
    await open();
    fireEvent.click(button('Start'));
    await waitFor(() => {
      expect(startExecution).toHaveBeenCalledOnce();
    });
    expect(inProgress()).toBe(true);
    fireEvent.submit(inputBox().closest('form') as HTMLFormElement);
    expect(startExecution).toHaveBeenCalledOnce();
    await act(async () => {
      pending.resolve({ arn: executionArn('x') });
    });
  });

  it('a name the machine used → the name’s field says so, nothing is started, and a changed name clears it', async () => {
    vi.mocked(checkExecutionName).mockResolvedValue('held');
    const { handOver } = await open();
    type(nameInput(), 'run-1');
    fireEvent.click(button('Start'));
    expect(
      await screen.findByText(
        'This state machine already has an execution named run-1. Starting it again would return that execution.',
      ),
    ).toBeInTheDocument();
    expect(startExecution).not.toHaveBeenCalled();
    expect(handOver).not.toHaveBeenCalled();
    expect(nameInput()).toHaveValue('run-1');
    expect(nameInput()).toHaveFocus();
    type(nameInput(), 'run-2');
    expect(pageText()).not.toContain('already has an execution');
  });

  it.each<[string, FailureOf, string[]]>([
    [
      'refused',
      { kind: 'other', code: 'ServiceFailure', message: 'broken' },
      ['DescribeExecution failed', 'ServiceFailure: broken'],
    ],
    [
      '(501 read) DescribeExecution',
      { kind: 'not-implemented' },
      ['Not implemented by the emulator', 'The emulator answered 501 Not Implemented for DescribeExecution.'],
    ],
    ['access denied', { kind: 'access-denied', message: 'no' }, ['Access denied', 'DescribeExecution was refused: no']],
  ])(
    'the name check %s → its operation and reason, what was entered kept, nothing started, "Start" again',
    async (_, failure, words) => {
      vi.mocked(checkExecutionName).mockRejectedValueOnce(refused('DescribeExecution', failure));
      await open();
      type(nameInput(), 'run-1');
      type(inputBox(), '[1,2]');
      fireEvent.click(button('Start'));
      await waitFor(() => {
        expect(screen.getByRole('alert')).toBeInTheDocument();
      });
      for (const word of words) expect(alertText()).toContain(word);
      expect(startExecution).not.toHaveBeenCalled();
      expect(nameInput()).toHaveValue('run-1');
      expect(inputBox()).toHaveValue('[1,2]');
      expect(button('Start')).toBeEnabled();
      fireEvent.click(button('Start'));
      await waitFor(() => {
        expect(startExecution).toHaveBeenCalledOnce();
      });
    },
  );

  it('an Express machine sends StartSyncExecution with no name check, in progress until the answer', async () => {
    const pending = deferred<ExpressResult>();
    vi.mocked(startSyncExecution).mockReturnValue(pending.promise);
    const { handOver } = await open(EXPRESS);
    expect(pageText()).toContain('Express');
    type(nameInput(), 'run-1');
    type(inputBox(), '{"a":1}');
    fireEvent.click(button('Start'));
    await waitFor(() => {
      expect(startSyncExecution).toHaveBeenCalledOnce();
    });
    expect(vi.mocked(startSyncExecution).mock.calls[0]?.slice(0, 2)).toEqual([
      ENGINE,
      { machineArn: MACHINE, name: 'run-1', input: '{"a":1}' },
    ]);
    expect(checkExecutionName).not.toHaveBeenCalled();
    expect(startExecution).not.toHaveBeenCalled();
    expect(inProgress()).toBe(true);
    expect(pageText()).not.toContain('This result is shown once');

    await act(async () => {
      pending.resolve(RESULT);
    });
    expect(await findResult('Execution run-1: Succeeded')).toBeInTheDocument();
    expect(handOver).not.toHaveBeenCalled();
    expect(button('Start')).toBeEnabled();
  });

  it('an Express result shows the status, the times, the output and that it is shown once; the name and input stay', async () => {
    await open(EXPRESS);
    type(nameInput(), 'run-1');
    type(inputBox(), '{"a":1}');
    fireEvent.click(button('Start'));
    await findResult('Execution run-1: Succeeded');
    const text = pageText();
    expect(text).toContain(creationDateText(START));
    expect(text).toContain(creationDateText(STOP));
    expect(text).toMatch(/"b": \[\s*1,\s*2\s*\]/);
    expect(text).toContain('This result is shown once: the emulator keeps no Express execution to read again.');
    expect(nameInput()).toHaveValue('run-1');
    expect(inputBox()).toHaveValue('{"a":1}');
    expect(describeStateMachine).toHaveBeenCalledTimes(1);
  });

  it('an Express result of a failed execution shows its error and cause', async () => {
    vi.mocked(startSyncExecution).mockResolvedValue({
      arn: executionArn('uuid-1'),
      status: 'FAILED',
      startDate: START,
      stopDate: STOP,
      error: 'Boom',
      cause: 'On purpose',
    });
    await open(EXPRESS);
    fireEvent.click(button('Start'));
    expect(await findResult('Execution uuid-1: Failed')).toBeInTheDocument();
    expect(pageText()).toContain('Boom');
    expect(pageText()).toContain('On purpose');
    // The status is drawn as the indicator S6 uses, and the error and cause stand in an error alert.
    expect(statusIndicators()).toEqual(['Failed']);
    const alert = ui.findAlert();
    expect(alert?.getElement().textContent).toContain('Boom');
    expect(alert?.findContent().getElement().textContent).toBe('On purpose');
    expect(alert?.findHeader()?.getElement().textContent).toBe('Boom');
  });

  it('an Express result that succeeded draws a success indicator and no alert', async () => {
    await open(EXPRESS);
    fireEvent.click(button('Start'));
    await findResult('Execution run-1: Succeeded');
    expect(statusIndicators()).toEqual(['Succeeded']);
    expect(ui.findStatusIndicator('[class*="success"]')).not.toBeNull();
    expect(ui.findAlert()).toBeNull();
  });

  it('a second Express start replaces the first result', async () => {
    await open(EXPRESS);
    fireEvent.click(button('Start'));
    await findResult('Execution run-1: Succeeded');
    vi.mocked(startSyncExecution).mockResolvedValue({ ...RESULT, name: 'run-2', status: 'FAILED', error: 'E' });
    fireEvent.click(button('Start'));
    expect(await findResult('Execution run-2: Failed')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Execution run-1: Succeeded' })).toBeNull();
  });

  it('an Express start answered EmulatorTimeout → the emulator not answering, then EmuForge’s sentence; "Start" is available again', async () => {
    // The engine's code is what tells the timeout apart: the shared mapping records it from the answer.
    const answer = {
      name: 'EmulatorTimeout',
      $fault: 'server',
      message: 'The emulator did not answer within 60 seconds.',
      $metadata: { httpStatusCode: 504 },
    };
    vi.mocked(startSyncExecution).mockRejectedValueOnce(new RequestError(requestFailure('StartSyncExecution', answer)));
    await open(EXPRESS);
    type(nameInput(), 'run-1');
    fireEvent.click(button('Start'));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument();
    });
    expect(alertText()).toMatch(
      /^The emulator did not answer\s*StartSyncExecution failed\. The emulator did not answer within 60 seconds\. The emulator may still be running this execution\. An Express execution is not kept, so its result cannot be read later\.$/,
    );
    expect(button('Start')).toBeEnabled();
    expect(nameInput()).toHaveValue('run-1');
  });

  it('an EmulatorUnavailable answer is the emulator not answering without EmuForge’s sentence', async () => {
    const answer = {
      name: 'EmulatorUnavailable',
      $fault: 'server',
      message: 'The emulator is not answering.',
      $metadata: { httpStatusCode: 502 },
    };
    vi.mocked(startSyncExecution).mockRejectedValueOnce(new RequestError(requestFailure('StartSyncExecution', answer)));
    await open(EXPRESS);
    fireEvent.click(button('Start'));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument();
    });
    expect(alertText()).toContain('The emulator did not answer');
    expect(alertText()).not.toContain('may still be running');
  });

  it.each([
    ['empty', '', 'Enter an input. It can be any JSON value, such as {}.'],
    ['not JSON', '{"a":', 'The input is not JSON.'],
    ['over the bound', `"${'a'.repeat(262144)}"`, 'The input is larger than 262,144 bytes.'],
  ])('an input that is %s → its error and nothing sent', async (_, input, error) => {
    await open();
    type(inputBox(), input);
    fireEvent.click(button('Start'));
    expect(await screen.findByText(error)).toBeInTheDocument();
    expect(startExecution).not.toHaveBeenCalled();
    expect(checkExecutionName).not.toHaveBeenCalled();
    expect(inputBox()).toHaveFocus();
  });

  it('a name against the rule → its error and nothing sent', async () => {
    await open();
    type(nameInput(), 'run 1');
    fireEvent.click(button('Start'));
    expect(await screen.findByText('A name cannot hold spaces, tabs or line breaks.')).toBeInTheDocument();
    expect(startExecution).not.toHaveBeenCalled();
    expect(nameInput()).toHaveFocus();
  });

  it('"Format" indents the input by two spaces, and says so when it is not JSON', async () => {
    await open();
    type(inputBox(), '{"a":[1,2]}');
    fireEvent.click(button('Format'));
    expect(inputBox()).toHaveValue('{\n  "a": [\n    1,\n    2\n  ]\n}');
    type(inputBox(), '{"a":');
    fireEvent.click(button('Format'));
    expect(await screen.findByText('The text is not JSON, so it was not formatted.')).toBeInTheDocument();
    expect(inputBox()).toHaveValue('{"a":');
  });

  it.each([
    ['Standard', STANDARD, 'StartExecution'],
    ['Express', EXPRESS, 'StartSyncExecution'],
  ])(
    'a start refused → %s’s operation and the emulator’s reason, what was entered kept',
    async (_, machine, operation) => {
      const reason = refused(operation, { kind: 'other', code: 'InvalidExecutionInput', message: 'Invalid input' });
      vi.mocked(startExecution).mockRejectedValue(reason);
      vi.mocked(startSyncExecution).mockRejectedValue(reason);
      const { handOver } = await open(machine);
      type(nameInput(), 'run-1');
      type(inputBox(), '[1]');
      fireEvent.click(button('Start'));
      await waitFor(() => {
        expect(screen.getByRole('alert')).toBeInTheDocument();
      });
      expect(alertText()).toContain(`${operation} failed`);
      expect(alertText()).toContain('InvalidExecutionInput: Invalid input');
      expect(nameInput()).toHaveValue('run-1');
      expect(inputBox()).toHaveValue('[1]');
      expect(handOver).not.toHaveBeenCalled();
      expect(button('Start')).toBeEnabled();
    },
  );

  it.each([
    ['StartExecution', STANDARD],
    ['StartSyncExecution', EXPRESS],
  ])(
    '(501) %s → the form stays with what was entered, "Not implemented", "Start" unavailable, no result',
    async (operation, machine) => {
      const reason = refused(operation, { kind: 'not-implemented' });
      vi.mocked(startExecution).mockRejectedValue(reason);
      vi.mocked(startSyncExecution).mockRejectedValue(reason);
      const { handOver } = await open(machine);
      type(nameInput(), 'run-1');
      type(inputBox(), '[1]');
      fireEvent.click(button('Start'));
      await waitFor(() => {
        expect(screen.getByRole('alert')).toBeInTheDocument();
      });
      expect(alertText()).toBe(
        `Not implemented by the emulatorThe emulator answered 501 Not Implemented for ${operation}.`,
      );
      expect(button('Start')).toBeDisabled();
      expect(nameInput()).toHaveValue('run-1');
      expect(inputBox()).toHaveValue('[1]');
      expect(handOver).not.toHaveBeenCalled();
      expect(pageText()).not.toContain('This result is shown once');
    },
  );

  it('"Cancel" returns to the machine’s page', async () => {
    await open();
    fireEvent.click(button('Cancel'));
    expect(await screen.findByText('Machine page')).toBeInTheDocument();
  });
});
