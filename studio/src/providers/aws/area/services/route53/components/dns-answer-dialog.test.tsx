import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { MemoryRouter } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';

import { requestFailure, RequestError } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import { testDnsAnswer, TEST_DNS_ANSWER, type DnsAnswer } from '../dns-answer-api';
import { DnsAnswerDialog } from './dns-answer-dialog';

vi.mock('../dns-answer-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../dns-answer-api')>()),
  testDnsAnswer: vi.fn(),
}));

const ask = vi.mocked(testDnsAnswer);
const endpoint = 'http://127.0.0.1:8323';
const zoneId = 'Z0123456789ABCD';
const zoneName = 'example.test.';
const answer = {
  RecordName: 'returned.example.test',
  RecordType: 'TXT',
  ResponseCode: 'NOERROR',
  RecordData: ['"one"', '<a href="https://example.test/">two</a>', 'https://example.test/three', '"one"'],
  Nameserver: 'ns-1.example.test.',
  Protocol: 'UDP',
} satisfies DnsAnswer;

beforeEach(() => {
  ask.mockReset().mockResolvedValue(answer);
});

function open() {
  function Area() {
    const root = useRef<HTMLDivElement>(null);
    const [visible, setVisible] = useState(true);
    return (
      <AreaRootContext.Provider value={root}>
        <div ref={root}>
          <button onClick={() => setVisible(true)}>Open answer dialog</button>
          {visible && (
            <DnsAnswerDialog
              endpoint={endpoint}
              zoneId={zoneId}
              zoneName={zoneName}
              onDismiss={() => setVisible(false)}
            />
          )}
        </div>
      </AreaRootContext.Provider>
    );
  }
  render(<Area />, { wrapper: MemoryRouter });
}

async function controls() {
  const modal = await screen.findByRole('dialog', { name: 'Test DNS answer' });
  const dialog = within(modal);
  const type = createWrapper(modal).findSelect();
  if (type === null) throw new Error('Expected a DNS answer type selector');
  return {
    dialog,
    name: dialog.getByRole('textbox', { name: 'Record name' }),
    submit: dialog.getByRole('button', { name: 'Test DNS answer' }),
    close: dialog.getByRole('button', { name: 'Close' }),
    type,
  };
}

function chooseType({ type }: Awaited<ReturnType<typeof controls>>, value: string) {
  act(() => type.openDropdown());
  const option = type.findDropdown().findOptionByValue(value);
  if (option === null) throw new Error(`Expected a ${value} option`);
  fireEvent.mouseUp(option.getElement());
}

function hold() {
  let resolve!: (answer: DnsAnswer) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<DnsAnswer>((settle, fail) => {
    resolve = settle;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function refusal(code: string, status: number, message: string) {
  return new RequestError(
    requestFailure(TEST_DNS_ANSWER, {
      name: code,
      message,
      $fault: 'client',
      $metadata: { httpStatusCode: status },
    }),
  );
}

function answerFields(region: HTMLElement) {
  const pairs = createWrapper(region).findKeyValuePairs();
  if (pairs === null) throw new Error('Expected DNS answer fields');
  return new Map(
    pairs.findItems().map((item) => [item.findLabel()?.getElement().textContent, item.findValue()?.getElement()]),
  );
}

it('allows only one pending submit and makes an identical submit a fresh read', async () => {
  const first = hold();
  const second = hold();
  ask.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
  open();
  const { dialog, submit } = await controls();
  fireEvent.click(submit);
  fireEvent.click(submit);
  expect(ask).toHaveBeenCalledExactlyOnceWith(endpoint, zoneId, zoneName, 'A', expect.any(AbortSignal));
  expect(dialog.getByText('Testing DNS answer…')).toBeVisible();

  await act(() => first.resolve(answer));
  expect(dialog.getByText(answer.Nameserver)).toBeVisible();
  fireEvent.click(submit);
  expect(ask).toHaveBeenNthCalledWith(2, endpoint, zoneId, zoneName, 'A', expect.any(AbortSignal));
  expect(dialog.queryByText(answer.Nameserver)).toBeNull();
  expect(dialog.getByText('Testing DNS answer…')).toBeVisible();
  await act(() => second.resolve({ ...answer, Nameserver: 'ns-2.example.test.' }));
  expect(dialog.getByText('ns-2.example.test.')).toBeVisible();
});

it('clears answers on both kinds of input change and ignores a superseded reply and failure', async () => {
  const oldName = hold();
  const oldType = hold();
  ask.mockResolvedValueOnce(answer).mockReturnValueOnce(oldName.promise).mockReturnValueOnce(oldType.promise);
  open();
  const fields = await controls();
  const { dialog, name, submit } = fields;
  fireEvent.click(submit);
  expect(await dialog.findByText('UDP')).toBeVisible();
  fireEvent.change(name, { target: { value: 'changed' } });
  expect(dialog.queryByText('UDP')).toBeNull();
  fireEvent.click(submit);
  chooseType(fields, 'TXT');
  expect(dialog.queryByText('Testing DNS answer…')).toBeNull();
  fireEvent.click(submit);
  expect(ask).toHaveBeenNthCalledWith(3, endpoint, zoneId, `changed.${zoneName}`, 'TXT', expect.any(AbortSignal));
  fireEvent.change(name, { target: { value: 'newer' } });
  ask.mockResolvedValueOnce({ ...answer, RecordName: 'newer.example.test', Protocol: 'TCP' });
  fireEvent.click(submit);
  expect(await dialog.findByText('TCP')).toBeVisible();

  await act(() => {
    oldName.resolve({ ...answer, RecordName: 'stale.example.test' });
    oldType.reject(refusal('AccessDenied', 403, 'Stale refusal'));
  });
  expect(dialog.queryByText('stale.example.test')).toBeNull();
  expect(dialog.queryByRole('alert')).toBeNull();
  expect(dialog.getByText('newer.example.test')).toBeVisible();
  chooseType(fields, 'AAAA');
  expect(dialog.queryByText('TCP')).toBeNull();
});

it.each(['answer', 'failure'])('ignores a late %s from a closed dialog after reopening it', async (late) => {
  const older = hold();
  ask.mockReturnValueOnce(older.promise);
  open();
  const first = await controls();
  fireEvent.change(first.name, { target: { value: 'old' } });
  fireEvent.click(first.submit);
  fireEvent.click(first.close);
  expect(ask.mock.calls[0]?.[4].aborted).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Open answer dialog' }));
  const next = await controls();
  expect(next.name).toHaveValue('');
  expect(next.dialog.queryByText('Response code')).toBeNull();
  fireEvent.click(next.submit);
  expect(await next.dialog.findByText('NOERROR')).toBeVisible();
  await act(() => {
    if (late === 'answer') older.resolve({ ...answer, ResponseCode: 'NXDOMAIN' });
    else older.reject(refusal('AccessDenied', 403, 'Closed dialog refusal'));
  });
  expect(next.dialog.getByText('NOERROR')).toBeVisible();
  expect(next.dialog.queryByText('NXDOMAIN')).toBeNull();
  expect(next.dialog.queryByRole('alert')).toBeNull();
});

it('leads the Answer group with the response code and values and renders all six fields as text', async () => {
  open();
  const { dialog, submit } = await controls();
  fireEvent.click(submit);
  const region = await dialog.findByRole('region', { name: 'Answer' });
  expect(within(region).getByRole('heading', { name: 'Answer' })).toBeVisible();
  const fields = answerFields(region);
  expect([...fields.keys()]).toEqual(['Response code', 'Values', 'Record name', 'Type', 'Nameserver', 'Protocol']);
  for (const [label, value] of [
    ['Record name', answer.RecordName],
    ['Type', answer.RecordType],
    ['Response code', answer.ResponseCode],
    ['Nameserver', answer.Nameserver],
    ['Protocol', answer.Protocol],
  ]) {
    expect(fields.get(label)?.textContent).toBe(value);
  }
  expect(fields.get('Response code')?.querySelector('strong')).toHaveTextContent(answer.ResponseCode);
  expect(within(region).getByText('Values', { selector: 'strong' })).toBeVisible();
  expect(Array.from(fields.get('Values')?.children ?? [], (item) => item.textContent)).toEqual(answer.RecordData);
  expect(dialog.queryByRole('link')).toBeNull();
  expect(document.querySelector('a[href="https://example.test/"]')).toBeNull();
});

it.each([
  ['NXDOMAIN', []],
  ['NOERROR', undefined],
] as const)('shows %s beside an empty answer', async (ResponseCode, data) => {
  ask.mockResolvedValueOnce({ ...answer, ResponseCode, RecordData: data === undefined ? undefined : [...data] });
  open();
  const { dialog, submit } = await controls();
  fireEvent.click(submit);
  expect(await dialog.findByText('No values returned.')).toBeVisible();
  expect(dialog.getByText(ResponseCode)).toBeVisible();
  expect(dialog.queryByRole('alert')).toBeNull();
});

const reason = '<strong>Returned reason</strong>';
const failures = [
  { code: 'NoSuchHostedZone', status: 404, heading: 'Hosted zone not found', detail: zoneId },
  { code: 'AccessDenied', status: 403, heading: 'Access denied', detail: TEST_DNS_ANSWER },
  { code: 'InvalidInput', status: 400, heading: 'Could not test the DNS answer.', detail: 'InvalidInput' },
  { code: 'EmulatorUnavailable', status: 502, heading: 'The emulator did not answer', recovery: true },
  { code: 'EngineUnavailable', heading: 'did not answer', detail: endpoint, recovery: true },
  { code: 'NotImplemented', status: 501, heading: 'Not implemented by the emulator', detail: TEST_DNS_ANSWER },
];

it.each(failures)(
  'shows $code with its recovery and retains the inputs',
  async ({ status, code, heading, detail, recovery }) => {
    ask.mockRejectedValueOnce(
      status === undefined
        ? new RequestError(requestFailure(TEST_DNS_ANSWER, new TypeError('Failed to fetch')))
        : refusal(code, status, reason),
    );
    open();
    const fields = await controls();
    const { dialog, name, submit, type } = fields;
    fireEvent.change(name, { target: { value: 'kept' } });
    chooseType(fields, 'TXT');
    fireEvent.click(submit);

    const alert = await dialog.findByRole('alert');
    expect(alert).toHaveTextContent(heading);
    if (detail !== undefined) expect(alert).toHaveTextContent(detail);
    if (status !== undefined) expect(alert).toHaveTextContent(reason);
    expect(alert.querySelector('strong')).toBeNull();
    expect(name).toHaveValue('kept');
    expect(type.findTrigger().getElement()).toHaveTextContent(/^TXT$/);
    if (recovery) expect(within(alert).getByRole('link', { name: 'Connection status' })).toBeVisible();

    if (status === 501) {
      expect(submit).toBeVisible();
      expect(submit).toBeDisabled();
      fireEvent.change(name, { target: { value: 'new input' } });
      expect(submit).toBeDisabled();
      expect(ask).toHaveBeenCalledOnce();
    } else {
      expect(submit).toBeEnabled();
      fireEvent.click(submit);
      expect(ask).toHaveBeenNthCalledWith(2, endpoint, zoneId, `kept.${zoneName}`, 'TXT', expect.any(AbortSignal));
      expect(await dialog.findByText('NOERROR')).toBeVisible();
      expect(dialog.queryByRole('alert')).toBeNull();
    }
  },
);
