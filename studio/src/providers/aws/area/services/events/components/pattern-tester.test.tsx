import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import { TEST_EVENT_PATTERN, testEventPattern, type PatternTest } from '../pattern-test-api';
import { PatternTester } from './pattern-tester';

vi.mock('../pattern-test-api', async (original) => ({
  ...(await original<typeof import('../pattern-test-api')>()),
  testEventPattern: vi.fn(),
}));

const testPattern = vi.mocked(testEventPattern);
const endpoint = 'http://127.0.0.1:8346';
const ruleArn = 'arn:aws:events:us-east-1:123456789012:rule/route';
const pattern = '{"source":["shop"],"detail-type":["Checkout"]}';
const properties = { connection: { engineOrigin: endpoint, result: undefined }, ruleArn, pattern };
const eventId = '54cb1a58-076d-45ce-84cd-dea879fe876a';

beforeEach(() => {
  testPattern.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const textField = (name: string) => screen.getByRole('textbox', { name });
const testButton = () => screen.getByRole('button', { name: 'Test' });
const change = (name: string, value: string) => fireEvent.change(textField(name), { target: { value } });
const clickTest = () => fireEvent.click(testButton());

function announceRegion(container: HTMLElement) {
  return container.querySelector('[aria-live="polite"].aws-area-announcer');
}

function deferTest() {
  let resolve!: (answer: PatternTest) => void;
  testPattern.mockReturnValueOnce(
    new Promise((answer) => {
      resolve = answer;
    }),
  );
  return resolve;
}

it('starts with the rule pattern and a sample based on its ARN and pattern', () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-05T17:03:42.100Z'));
  vi.spyOn(crypto, 'randomUUID').mockReturnValue(eventId);
  render(<PatternTester {...properties} ownPatternField />);
  expect(screen.getByRole('heading', { name: 'Test pattern' })).toBeVisible();
  expect(textField('Event pattern')).toHaveValue(pattern);
  expect(textField('Event')).toHaveValue(
    JSON.stringify(
      {
        version: '0',
        id: eventId,
        'detail-type': 'Checkout',
        source: 'shop',
        account: '123456789012',
        time: '2026-12-05T17:03:42Z',
        region: 'us-east-1',
        resources: [],
        detail: {},
      },
      null,
      2,
    ),
  );
  expect(testButton()).toBeEnabled();
  expect(
    screen.getByText("Sends the event to the emulator's pattern test. Nothing is sent to the bus and no rule changes."),
  ).toBeVisible();
});

it.each(['', '{'])('rejects an invalid own pattern %j locally and focuses its field', (invalidPattern) => {
  render(<PatternTester {...properties} pattern={invalidPattern} ownPatternField />);
  expect(textField('Event pattern')).toHaveValue(invalidPattern);
  testButton().focus();
  clickTest();
  expect(textField('Event pattern')).toHaveAccessibleDescription('Enter the pattern as a JSON object.');
  expect(textField('Event pattern')).toHaveFocus();
  expect(testPattern).not.toHaveBeenCalled();
});

it('names the missing event members without sending a request', () => {
  render(<PatternTester {...properties} ownPatternField />);
  change('Event', '{"source":"shop"}');
  clickTest();
  expect(textField('Event')).toHaveAccessibleDescription('The event needs id, account, time, region, detail-type.');
  expect(testPattern).not.toHaveBeenCalled();
});

it.each([
  ['matches', 'The event matches the pattern.'],
  ['does-not-match', 'The event does not match the pattern.'],
] as const)('shows and announces the %s result once while preserving focus', async (kind, result) => {
  const resolve = deferTest();
  const { container } = render(<PatternTester {...properties} ownPatternField />);
  const event = (textField('Event') as HTMLTextAreaElement).value;
  testButton().focus();
  clickTest();
  expect(testButton()).toHaveAttribute('aria-disabled', 'true');
  expect(testButton()).toHaveFocus();
  clickTest();
  expect(testPattern).toHaveBeenCalledExactlyOnceWith(endpoint, pattern, event, expect.any(AbortSignal));
  await act(() => resolve({ kind }));
  expect(testButton()).toHaveFocus();
  expect(testButton()).not.toHaveAttribute('aria-disabled');
  const live = announceRegion(container);
  expect(live).toHaveTextContent(result);
  expect(live?.querySelectorAll('span')).toHaveLength(1);
  expect(screen.getAllByText(result).filter((node) => !live?.contains(node))).toHaveLength(1);
});

it.each(['Event', 'Event pattern'])('clears the result on an edit to %s', async (name) => {
  testPattern.mockResolvedValueOnce({ kind: 'matches' });
  const { container } = render(<PatternTester {...properties} ownPatternField />);
  await act(() => clickTest());
  expect(announceRegion(container)).toHaveTextContent('The event matches the pattern.');
  change(name, '{}');
  expect(screen.queryByText('The event matches the pattern.')).not.toBeInTheDocument();
});

it.each([
  ['pattern', 'Event pattern', 'InvalidEventPatternException'],
  ['event', 'Event', 'ValidationException'],
] as const)('shows the emulator refusal at its own %s field until edited', async (field, label, code) => {
  testPattern.mockResolvedValueOnce({
    kind: 'refused',
    field,
    failure: {
      kind: 'other',
      operation: TEST_EVENT_PATTERN,
      code,
      message: 'Refused by the emulator.',
    },
  });
  render(<PatternTester {...properties} ownPatternField />);
  await act(() => clickTest());
  expect(textField(label)).toHaveAccessibleDescription(`${code}: Refused by the emulator.`);
  if (field === 'pattern') {
    change('Event', '{}');
    expect(textField(label)).toHaveAccessibleDescription(`${code}: Refused by the emulator.`);
  }
  change(label, '{}');
  expect(textField(label)).not.toHaveAccessibleDescription();
});

it('keeps a shared pattern refusal through event edits and retests until the pattern changes', async () => {
  const onPatternError = vi.fn();
  testPattern.mockResolvedValueOnce({
    kind: 'refused',
    field: 'pattern',
    failure: {
      kind: 'other',
      operation: TEST_EVENT_PATTERN,
      code: 'InvalidEventPatternException',
      message: 'Invalid match.',
    },
  });
  const { rerender } = render(<PatternTester {...properties} pattern="{}" onPatternError={onPatternError} />);
  expect(screen.queryByRole('textbox', { name: 'Event pattern' })).not.toBeInTheDocument();
  await act(() => clickTest());
  expect(onPatternError).toHaveBeenCalledExactlyOnceWith('InvalidEventPatternException: Invalid match.');
  change('Event', '{');
  clickTest();
  expect(textField('Event')).toHaveAccessibleDescription('Enter the event as a JSON object.');
  expect(onPatternError).toHaveBeenCalledExactlyOnceWith('InvalidEventPatternException: Invalid match.');
  rerender(<PatternTester {...properties} pattern="" onPatternError={onPatternError} />);
  expect(onPatternError).toHaveBeenLastCalledWith(undefined);
  clickTest();
  expect(onPatternError).toHaveBeenLastCalledWith('Enter the pattern as a JSON object.');
  expect(testPattern).toHaveBeenCalledOnce();
});

it('keeps Test unavailable when the emulator responds with 501', async () => {
  testPattern.mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation: TEST_EVENT_PATTERN }));
  render(<PatternTester {...properties} ownPatternField />);
  await act(() => clickTest());
  expect(testButton()).toBeDisabled();
  expect(screen.getByText('Not implemented by the emulator (TestEventPattern).')).toBeVisible();
  change('Event', '{}');
  expect(testButton()).toBeDisabled();
});

it.each<RequestFailure>([
  { kind: 'engine-did-not-answer', operation: TEST_EVENT_PATTERN },
  { kind: 'emulator-did-not-answer', operation: TEST_EVENT_PATTERN, message: 'Cannot reach the emulator.' },
])('names TestEventPattern in the shared alert for $kind', async (failure) => {
  testPattern.mockRejectedValueOnce(new RequestError(failure));
  render(<PatternTester {...properties} ownPatternField />);
  await act(() => clickTest());
  expect(screen.getByRole('alert')).toHaveTextContent('TestEventPattern failed.');
  expect(screen.getByRole('alert')).toHaveTextContent(
    failure.kind === 'engine-did-not-answer' ? /The EmuForge engine .* did not answer/ : 'The emulator did not answer',
  );
  expect(testButton()).toBeEnabled();
});

it('keeps the sample and removes the result when a supplied pattern changes', async () => {
  testPattern.mockResolvedValueOnce({ kind: 'matches' });
  const { rerender, container } = render(<PatternTester {...properties} />);
  const event = (textField('Event') as HTMLTextAreaElement).value;
  await act(() => clickTest());
  expect(announceRegion(container)).toHaveTextContent('The event matches the pattern.');
  rerender(<PatternTester {...properties} pattern='{"source":["new"]}' />);
  expect(textField('Event')).toHaveValue(event);
  expect(screen.queryByText('The event matches the pattern.')).not.toBeInTheDocument();
});

it('aborts at unmount and ignores a later answer', async () => {
  const resolve = deferTest();
  const onPatternError = vi.fn();
  const { container, unmount } = render(<PatternTester {...properties} onPatternError={onPatternError} />);
  clickTest();
  const signal = testPattern.mock.calls[0]?.[3];
  expect(signal?.aborted).toBe(false);
  unmount();
  expect(signal?.aborted).toBe(true);
  await act(() =>
    resolve({
      kind: 'refused',
      field: 'pattern',
      failure: {
        kind: 'other',
        operation: TEST_EVENT_PATTERN,
        code: 'InvalidEventPatternException',
      },
    }),
  );
  expect(container).toBeEmptyDOMElement();
  expect(onPatternError).not.toHaveBeenCalled();
});
