import { ACMClient } from '@aws-sdk/client-acm';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { preloadArea } from '../../../../../../../test/area-preload';
import { connectedTo, FakeEngine, present, renderApp } from '../../../../../../../test/home-test-kit';
import { CERTIFICATES_PATH } from '../../paths';

await preloadArea(() => import('../../../../index'));

type Request = (input: unknown, signal: AbortSignal) => Promise<unknown>;
const requests = {
  ListCertificates: vi.fn<Request>(),
  GetAccountConfiguration: vi.fn<Request>(),
  PutAccountConfiguration: vi.fn<Request>(),
};
const { ListCertificates: list, GetAccountConfiguration: read, PutAccountConfiguration: save } = requests;

beforeEach(() => {
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  const engine = new FakeEngine();
  engine.healthAnswers = [connectedTo('local')];
  vi.stubGlobal('fetch', engine.fetch);
  for (const [operation, request] of Object.entries(requests)) {
    request.mockReset().mockRejectedValue(new Error(`Unexpected ${operation}`));
  }
  list.mockResolvedValue(listed('before'));
  read.mockResolvedValue(setting(30));
  vi.spyOn(
    ACMClient.prototype as unknown as {
      send: (command: { input: unknown }, options: { abortSignal: AbortSignal }) => Promise<unknown>;
    },
    'send',
  ).mockImplementation((command, { abortSignal }) => {
    const operation = command.constructor.name.replace(/Command$/, '') as keyof typeof requests;
    return requests[operation](command.input, abortSignal);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const setting = (DaysBeforeExpiry: number) => ({ ExpiryEvents: { DaysBeforeExpiry } });
const listed = (id: string) => ({
  CertificateSummaryList: [{ CertificateArn: `arn:aws:acm:us-east-1:000000000000:certificate/${id}` }],
});

function refusal(status: number, name: string, message: string) {
  return { name, message, $fault: 'client', $metadata: { httpStatusCode: status } };
}

function hold() {
  let resolve!: (value: unknown) => void;
  const promise = new Promise<unknown>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

const inputs = (request: ReturnType<typeof vi.fn<Request>>) => request.mock.calls.map(([input]) => input);
const flash = () => present(createWrapper().findFlashbar()?.findItems()[0], 'flash').getElement();
const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

async function button(name: string | RegExp) {
  return within(await screen.findByRole('dialog')).findByRole('button', { name });
}

async function press(name: string | RegExp) {
  fireEvent.click(await button(name));
}

async function escape() {
  const inside = await button('Cancel');
  inside.focus();
  fireEvent.keyDown(inside, { key: 'Escape', code: 'Escape', keyCode: 27 });
}

const failures: readonly [string, unknown, readonly string[], readonly string[]][] = [
  [
    'a denial',
    refusal(403, 'AccessDeniedException', 'Denied locally'),
    ['Access denied', 'Denied locally'],
    ['Access denied', 'Denied locally'],
  ],
  [
    'a refusal',
    refusal(400, 'ValidationException', 'Input refused'),
    ['Could not load', 'ValidationException: Input refused'],
    ['ValidationException: Input refused'],
  ],
  [
    'a silent engine',
    new TypeError('network'),
    ['The EmuForge engine did not answer.', 'Reconnect to the engine and retry.'],
    ['Reconnect to the engine and retry.'],
  ],
  [
    'a silent emulator',
    refusal(503, 'EmulatorUnavailable', 'Stopped'),
    ['The emulator did not answer.', 'Start the local emulator and retry.'],
    ['Start the local emulator and retry.'],
  ],
];

const UPDATED = 'Expiry settings updated.';
const opener = () => screen.getByRole('button', { name: 'Expiry events' });
const days = () => screen.findByRole('textbox', { name: 'Days before expiry' });
const setDays = async (value: string) => fireEvent.change(await days(), { target: { value } });
const sent = () => inputs(save) as { ExpiryEvents: object; IdempotencyToken: string }[];
const updated = () => within(screen.getByRole('dialog')).findByText(UPDATED);

async function openPage() {
  renderApp(CERTIFICATES_PATH);
  await screen.findByRole('rowheader', { name: 'before' });
}

async function openDialog() {
  opener().focus();
  fireEvent.click(opener());
  await screen.findByRole('dialog');
}

it('reads the setting only when opened and takes whole days from 1 to 45', async () => {
  await openPage();
  expect(read).not.toHaveBeenCalled();
  await openDialog();
  expect(await days()).toHaveValue('30');
  expect(screen.getByText('Enter 1 to 45 days before expiry.')).toBeInTheDocument();
  expect(inputs(read)).toStrictEqual([{}]);
  for (const value of ['', ' ', '1.5', '0', '46', '-1', '1e1', 'ten']) {
    await setDays(value);
    await press('Save');
    expect(await screen.findByText('Enter a whole number from 1 to 45.')).toBeInTheDocument();
    expect(await days()).toHaveFocus();
  }
  expect(save).not.toHaveBeenCalled();
});

it.each([1, 45])('sends %i days with a token alone, then shows the setting read back', async (value) => {
  save.mockResolvedValue({});
  await openPage();
  await openDialog();
  await setDays(String(value));
  read.mockResolvedValue(setting(value));
  await press('Save');
  await updated();
  expect(await screen.findByText(`Current setting: ${String(value)}`)).toBeInTheDocument();
  expect(await days()).toHaveValue(String(value));
  expect(read).toHaveBeenCalledTimes(2);
  expect(sent()).toStrictEqual([
    { ExpiryEvents: { DaysBeforeExpiry: value }, IdempotencyToken: expect.stringMatching(/^\w{1,32}$/) as string },
  ]);
  await press('Close');
  await closed();
  expect(flash()).toHaveTextContent(UPDATED);
});

it('starts from the setting changed outside, with nothing to save until it differs', async () => {
  await openPage();
  await openDialog();
  await days();
  await press('Cancel');
  await closed();
  read.mockResolvedValue(setting(12));
  await openDialog();
  expect(await days()).toHaveValue('12');
  for (const value of ['13', '12', '012']) await setDays(value);
  expect(await button(/^Save/)).toHaveAttribute('aria-disabled', 'true');
  await press(/^Save/);
  expect(save).not.toHaveBeenCalled();
});

describe('reading the setting', () => {
  it.each(failures)('shows %s, lets nothing be saved and recovers on Retry', async (_, error, texts) => {
    read.mockRejectedValueOnce(error);
    await openPage();
    await openDialog();
    const alert = await screen.findByRole('alert');
    for (const text of texts) expect(alert).toHaveTextContent(text);
    expect(await button(/^Save/)).toHaveAttribute('aria-disabled', 'true');
    await press('Retry');
    expect(await days()).toHaveValue('30');
  });

  it('names a read the emulator does not implement', async () => {
    read.mockRejectedValue(refusal(501, 'NotImplemented', 'No'));
    await openPage();
    await openDialog();
    await waitFor(() =>
      expect(screen.getByRole('dialog')).toHaveTextContent('501 Not Implemented for GetAccountConfiguration'),
    );
    expect(await button(/^Save/)).toHaveAttribute('aria-disabled', 'true');
  });
});

it('saves once while pending, keeping focus and the setting shown', async () => {
  const answer = hold();
  save.mockReturnValue(answer.promise);
  await openPage();
  await openDialog();
  await setDays('10');
  const send = await button('Save');
  send.focus();
  fireEvent.click(send);
  fireEvent.click(send);
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  expect(send).toHaveFocus();
  expect(await days()).toHaveValue('10');
  expect(screen.getByText('Current setting: 30')).toBeInTheDocument();
  expect(screen.queryByText(UPDATED)).not.toBeInTheDocument();
  await act(() => answer.resolve({}));
  await updated();
  expect(send).toHaveFocus();
  expect(save).toHaveBeenCalledTimes(1);
});

it.each(failures)('shows %s and sends the kept days again under the same token', async (_, error, _read, texts) => {
  save.mockRejectedValueOnce(error).mockResolvedValue({});
  await openPage();
  await openDialog();
  await setDays('10');
  await press('Save');
  await screen.findByText('Could not update expiry settings.');
  for (const text of ['PutAccountConfiguration', ...texts]) {
    expect(screen.getByRole('dialog')).toHaveTextContent(text);
  }
  expect(await days()).toHaveValue('10');
  await press('Save');
  await updated();
  expect(sent()[1]).toStrictEqual(sent()[0]);
});

it('takes a fresh token for other days and for the same days saved anew', async () => {
  save.mockRejectedValueOnce(refusal(400, 'ValidationException', 'No')).mockResolvedValue({});
  await openPage();
  await openDialog();
  await setDays('10');
  await press('Save');
  await screen.findByText('Could not update expiry settings.');
  await setDays('11');
  await press('Save');
  await updated();
  // The setting was put back outside, so the same days are another change.
  await setDays('11');
  await press('Save');
  await waitFor(() => expect(save).toHaveBeenCalledTimes(3));
  expect(sent().map(({ ExpiryEvents }) => ExpiryEvents)).toEqual([10, 11, 11].map((d) => ({ DaysBeforeExpiry: d })));
  expect(new Set(sent().map(({ IdempotencyToken }) => IdempotencyToken)).size).toBe(3);
});

it('keeps saving unavailable under its operation once the emulator answers 501', async () => {
  save.mockRejectedValue(refusal(501, 'NotImplemented', 'No'));
  await openPage();
  await openDialog();
  await setDays('10');
  await press('Save');
  await screen.findByText('The emulator answered 501 Not Implemented for PutAccountConfiguration.');
  await press('Cancel');
  await closed();
  await openDialog();
  await setDays('10');
  expect(await button(/^Save/)).toHaveAccessibleDescription(
    'PutAccountConfiguration is not implemented by the emulator.',
  );
  await press(/^Save/);
  expect(save).toHaveBeenCalledTimes(1);
});

it.each(['the setting first', 'the inventory first'])('keeps the result and fresh days with %s', async (order) => {
  const [reread, inventory] = [hold(), hold()];
  save.mockResolvedValue({});
  await openPage();
  list.mockReturnValueOnce(inventory.promise);
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  await openDialog();
  await setDays('10');
  read.mockReturnValueOnce(reread.promise);
  await press('Save');
  await updated();
  const answers = [() => reread.resolve(setting(9)), () => inventory.resolve(listed('after'))];
  if (order === 'the inventory first') answers.reverse();
  for (const answer of answers) await act(() => answer());
  expect(await days()).toHaveValue('9');
  expect(await updated()).toBeInTheDocument();
  await press('Close');
  await closed();
  expect(await screen.findByRole('rowheader', { name: 'after' })).toBeInTheDocument();
  expect(flash()).toHaveTextContent(UPDATED);
});

it.each(['Cancel', 'Escape'])('changes nothing on %s and gives focus back', async (way) => {
  await openPage();
  await openDialog();
  await setDays('10');
  await (way === 'Cancel' ? press('Cancel') : escape());
  await closed();
  await waitFor(() => expect(opener()).toHaveFocus());
  expect(save).not.toHaveBeenCalled();
});
