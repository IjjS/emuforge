import { ACMClient } from '@aws-sdk/client-acm';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { preloadArea } from '../../../../../../../test/area-preload';
import { connectedTo, FakeEngine, present, renderApp } from '../../../../../../../test/home-test-kit';
import {
  certificatePath,
  CERTIFICATES_PATH,
  IMPORT_CERTIFICATE_PATH,
  REIMPORT_CERTIFICATE_PATH,
  reimportCertificatePath,
} from '../../paths';
import { ECHO_WITHHELD } from './import-api';

await preloadArea(() => import('../../../../index'));

const ARN = 'arn:aws:acm:us-east-1:000000000000:certificate/imported/%2F one';
const ID = 'imported/%2F one';
const CERTIFICATE = '-----BEGIN CERTIFICATE-----\nQ2VydGlmaWNhdGUgYm9keQ==\n-----END CERTIFICATE-----\n';
const KEY_BODY = 'c3ludGhldGljIHRlc3QgbWF0ZXJpYWwgb25seQ\nbm90IGEgcmVhbCBwcml2YXRlIGtleSBhdCBhbGw=';
const KEY = `-----BEGIN PRIVATE KEY-----\n${KEY_BODY}\n-----END PRIVATE KEY-----\n`;
const CHAIN = '-----BEGIN CERTIFICATE-----\nSXNzdWVyIMOp\n-----END CERTIFICATE-----';

type Request = (input: unknown, signal: AbortSignal) => Promise<unknown>;
const requests = {
  ImportCertificate: vi.fn<Request>(),
  ListCertificates: vi.fn<Request>(),
  DescribeCertificate: vi.fn<Request>(),
  ListTagsForCertificate: vi.fn<Request>(),
  ListCertificateDomainValidations: vi.fn<Request>(),
  GetCertificate: vi.fn<Request>(),
};
const {
  ImportCertificate: importRequest,
  ListCertificates: list,
  DescribeCertificate: describeRequest,
  ListTagsForCertificate: tags,
  GetCertificate: body,
} = requests;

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
  importRequest.mockReset().mockResolvedValue({ CertificateArn: ARN });
  list.mockReset().mockResolvedValue(listed);
  describeRequest.mockReset().mockResolvedValue(described());
  tags.mockReset().mockResolvedValue({ Tags: [{ Key: 'stage', Value: 'local' }] });
  body.mockReset().mockRejectedValue(new Error('Unexpected certificate body read'));
  requests.ListCertificateDomainValidations.mockReset().mockResolvedValue({ DomainValidationSummaryList: [] });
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

const listed = { CertificateSummaryList: [{ CertificateArn: ARN, DomainName: 'imported.example.test' }] };

function described(overrides: object = {}) {
  return {
    Certificate: {
      CertificateArn: ARN,
      DomainName: 'imported.example.test',
      Status: 'ISSUED',
      Type: 'IMPORTED',
      Serial: 'old-serial',
      ...overrides,
    },
  };
}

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

const bytes = (text: string) => Uint8Array.from(new TextEncoder().encode(text));
const sent = () => importRequest.mock.calls.map(([input]) => input as Record<string, unknown>);
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const box = (name: string) => screen.getByRole('textbox', { name });
const setText = (name: string, value: string) => fireEvent.change(box(name), { target: { value } });
/** Whether a mask is set around the field. The test document's CSS parser lacks the property, so the object is read. */
function masked(element: HTMLElement | null): boolean {
  if (element === null) return false;
  const { WebkitTextSecurity: mask } = element.style as CSSStyleDeclaration & { WebkitTextSecurity?: string };
  return mask === 'disc' || masked(element.parentElement);
}
const flash = () => present(createWrapper().findFlashbar()?.findItems()[0], 'flash').getElement();

const BODY = 'Certificate body';
const PRIVATE_KEY = 'Private key';
const CHAIN_FIELD = 'Certificate chain - optional';

/** The two pages, each up to the request being sent. */
const pages = [
  {
    page: 'import',
    path: IMPORT_CERTIFICATE_PATH,
    returnTo: CERTIFICATES_PATH,
    title: 'Import certificate',
    failed: 'Could not import certificate.',
    succeeded: 'Certificate imported.',
    send: () => {
      press('Import certificate');
      return Promise.resolve();
    },
  },
  {
    page: 'reimport',
    path: reimportCertificatePath(ARN),
    returnTo: certificatePath(ARN),
    title: 'Reimport certificate',
    failed: 'Could not reimport certificate.',
    succeeded: 'Certificate reimported.',
    send: async () => {
      press('Reimport certificate');
      await confirmReplacement();
    },
  },
] as const;
const [importing, reimporting] = pages;

async function open({ path, title }: { path: string; title: string }) {
  const app = renderApp(path);
  await screen.findByRole('heading', { name: title, level: 1 });
  await screen.findByRole('textbox', { name: PRIVATE_KEY });
  return app;
}

function fill(key = KEY) {
  setText(BODY, CERTIFICATE);
  setText(PRIVATE_KEY, key);
}

async function dialog() {
  await screen.findByRole('dialog');
  return present(createWrapper().findModal(), 'dialog');
}

async function confirmReplacement() {
  const modal = await dialog();
  present(modal.findContent().findInput(), 'confirmation').setInputValue('replace');
  fireEvent.click(within(modal.getElement()).getByRole('button', { name: 'Replace' }));
}

it('imports the exact bytes with the chain and tags, and without either', async () => {
  const { router } = await open(importing);
  expect(screen.getByText('Provide a PEM certificate and its matching unencrypted private key.')).toBeInTheDocument();
  fill();
  setText(CHAIN_FIELD, CHAIN);
  press('Add tag');
  setText('Key', 'stage');
  setText('Value - optional', 'local');
  press('Add tag');
  press('Import certificate');
  await screen.findByText('Certificate imported.');

  await act(() => router.navigate(IMPORT_CERTIFICATE_PATH));
  await screen.findByRole('textbox', { name: PRIVATE_KEY });
  for (const name of [BODY, PRIVATE_KEY, CHAIN_FIELD]) expect(box(name)).toHaveValue('');
  fill();
  setText(CHAIN_FIELD, ' \n');
  press('Import certificate');
  await screen.findByText('Certificate imported.');

  const bundle = { Certificate: bytes(CERTIFICATE), PrivateKey: bytes(KEY) };
  expect(sent()).toStrictEqual([
    { ...bundle, CertificateChain: bytes(CHAIN), Tags: [{ Key: 'stage', Value: 'local' }] },
    bundle,
  ]);
});

describe.each(pages)('the $page form', (target) => {
  it('asks for a certificate and a key before anything is sent', async () => {
    await open(target);
    press(target.title);
    expect(screen.getByText('Enter the PEM certificate.')).toBeInTheDocument();
    expect(screen.getByText('Enter the PEM private key.')).toBeInTheDocument();
    await waitFor(() => expect(box(BODY)).toHaveFocus());
    setText(BODY, CERTIFICATE);
    setText(PRIVATE_KEY, ' \n');
    press(target.title);
    expect(screen.queryByText('Enter the PEM certificate.')).not.toBeInTheDocument();
    await waitFor(() => expect(box(PRIVATE_KEY)).toHaveFocus());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(importRequest).not.toHaveBeenCalled();
  });

  it('masks the key, clears it and takes another with its line breaks', async () => {
    await open(target);
    expect(box(PRIVATE_KEY)).toHaveValue('');
    fill('first key\nto clear');
    expect(masked(box(PRIVATE_KEY))).toBe(true);
    expect(box(PRIVATE_KEY)).toHaveAttribute('autocomplete', 'off');
    expect(box(PRIVATE_KEY)).toHaveAttribute('spellcheck', 'false');
    press('Clear private key');
    expect(box(PRIVATE_KEY)).toHaveValue('');
    expect(box(PRIVATE_KEY)).toHaveFocus();
    setText(PRIVATE_KEY, KEY);
    expect(screen.getByText('Lines entered: 4')).toBeInTheDocument();
    await target.send();
    await screen.findByText(target.succeeded);
    expect(sent()[0]?.PrivateKey).toStrictEqual(bytes(KEY));
  });

  it.each<[string, unknown, readonly string[]]>([
    ['a denial', refusal(403, 'AccessDeniedException', 'Not allowed'), ['Access denied', 'Not allowed']],
    [
      'a mismatched key',
      refusal(400, 'ValidationException', 'The key does not match'),
      ['ValidationException', 'The key does not match'],
    ],
    ['a silent engine', new TypeError('network'), ['Reconnect to the engine and retry.']],
    [
      'a silent emulator',
      refusal(503, 'EmulatorUnavailable', 'Stopped'),
      ['Stopped', 'Start the local emulator and retry.'],
    ],
  ])('shows %s with the action, and sends the kept bundle again', async (_, failure, texts) => {
    await open(target);
    fill();
    importRequest.mockRejectedValueOnce(failure);
    await target.send();
    await screen.findByText(target.failed);
    for (const text of ['ImportCertificate', ...texts]) expect(flash()).toHaveTextContent(text);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(box(BODY)).toHaveValue(CERTIFICATE);
    expect(box(PRIVATE_KEY)).toHaveValue(KEY);
    await target.send();
    await screen.findByText(target.succeeded);
    expect(sent()[1]).toStrictEqual(sent()[0]);
  });

  it('names an unsupported action and leaves it unavailable', async () => {
    await open(target);
    fill();
    importRequest.mockRejectedValueOnce(refusal(501, 'NotImplemented', 'No'));
    await target.send();
    expect(
      await screen.findByText('The emulator answered 501 Not Implemented for ImportCertificate.'),
    ).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const submit = screen.getByRole('button', { name: new RegExp(`^${target.title}`) });
    expect(submit).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(submit);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(importRequest).toHaveBeenCalledTimes(1);
    expect(box(PRIVATE_KEY)).toHaveValue(KEY);
  });

  it.each([
    ['as written', KEY],
    ['in part', `near ${KEY_BODY.slice(9, 30)}`],
    ['with escaped line breaks', JSON.stringify(KEY)],
    ['percent-encoded', encodeURIComponent(KEY)],
    ['in Base64', btoa(KEY)],
    ['in part of its Base64', btoa(KEY).slice(41, 90)],
    ['in hexadecimal', Array.from(bytes(KEY), (byte) => byte.toString(16).padStart(2, '0')).join('')],
  ])('withholds a refusal that gives the key back %s', async (_, echo) => {
    await open(target);
    fill();
    importRequest.mockRejectedValueOnce(refusal(400, 'ValidationException', `Cannot parse ${echo}`));
    await target.send();
    await screen.findByText(target.failed);
    expect(flash()).toHaveTextContent(`ValidationException: ${ECHO_WITHHELD}`);
    expect(document.body.textContent).not.toContain('Cannot parse');
  });

  it('leaves at once while nothing differs', async () => {
    const { router } = await open(target);
    fill();
    setText(BODY, '');
    press('Clear private key');
    press('Cancel');
    await waitFor(() => expect(router.state.location.pathname).toBe(target.returnTo));
    expect(importRequest).not.toHaveBeenCalled();
  });

  it('asks before discarding, keeps what was entered or leaves without writing', async () => {
    const { router } = await open(target);
    setText(PRIVATE_KEY, KEY);
    press('Cancel');
    expect(await screen.findByText('Discard what you entered?')).toBeInTheDocument();
    press('Keep editing');
    await waitFor(() => expect(screen.queryByText('Discard what you entered?')).not.toBeInTheDocument());
    expect(box(PRIVATE_KEY)).toHaveValue(KEY);
    press('Cancel');
    fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(target.returnTo));
    expect(importRequest).not.toHaveBeenCalled();
  });
});

it('imports once while pending, keeping focus and values and showing no result', async () => {
  const held = hold();
  importRequest.mockReturnValueOnce(held.promise);
  await open(importing);
  fill();
  const submit = screen.getByRole('button', { name: 'Import certificate' });
  submit.focus();
  fireEvent.click(submit);
  fireEvent.click(submit);
  await waitFor(() => expect(importRequest).toHaveBeenCalledTimes(1));
  setText(PRIVATE_KEY, 'changed');
  expect(box(PRIVATE_KEY)).toHaveValue(KEY);
  expect(submit).toHaveFocus();
  expect(screen.queryByText('Certificate imported.')).not.toBeInTheDocument();
  await act(() => held.resolve({ CertificateArn: ARN }));
  await screen.findByText('Certificate imported.');
  expect(importRequest).toHaveBeenCalledTimes(1);
});

it.each(['at once', 'after the receipt'] as const)(
  'hands the import receipt to the list whose read answers %s',
  async (order) => {
    const read = hold();
    list.mockReset().mockReturnValueOnce(read.promise);
    if (order === 'at once') read.resolve(listed);
    const { router } = await open(importing);
    fill();
    press('Import certificate');
    const result = await screen.findByText('Certificate imported.');
    expect(router.state.location.pathname).toBe(CERTIFICATES_PATH);
    if (order === 'after the receipt') {
      expect(screen.queryByRole('rowheader', { name: ID })).not.toBeInTheDocument();
      await act(() => read.resolve(listed));
    }
    expect(await screen.findByRole('rowheader', { name: ID })).toBeInTheDocument();
    expect(result).toBeInTheDocument();
    expect(within(flash()).getByRole('link', { name: ID })).toHaveAttribute('href', certificatePath(ARN));
    expect(within(flash()).getByRole('link', { name: ID })).toHaveTextContent(`View certificate ${ID}`);
  },
);

describe('Reimport', () => {
  it('is reached from an imported certificate and shows its identity, tags and, when asked, its content', async () => {
    body.mockResolvedValue({ Certificate: 'current body', CertificateChain: 'current chain' });
    const { router } = renderApp(certificatePath(ARN));
    fireEvent.click(await screen.findByRole('link', { name: 'Reimport certificate' }));
    await screen.findByRole('textbox', { name: PRIVATE_KEY });
    expect(router.state.location.pathname).toBe(reimportCertificatePath(ARN));
    expect(describeRequest).toHaveBeenCalledTimes(2);
    expect(describeRequest.mock.lastCall?.[0]).toStrictEqual({ CertificateArn: ARN });
    expect(screen.getByText('old-serial')).toBeInTheDocument();
    expect(screen.getAllByText('imported.example.test').length).toBeGreaterThan(0);
    expect(await screen.findByRole('rowheader', { name: 'stage' })).toBeInTheDocument();
    expect(body).not.toHaveBeenCalled();

    press('View certificate');
    await waitFor(() => expect(screen.getByDisplayValue('current body')).toBeInTheDocument());
    expect(screen.getByDisplayValue('current chain')).toBeInTheDocument();
    for (const name of ['Private key', CHAIN_FIELD]) expect(box(name)).toHaveValue('');
  });

  it.each([
    ['another type', described({ Type: 'AMAZON_ISSUED' }), 'Only an imported certificate can be reimported.'],
    [
      'a missing certificate',
      refusal(400, 'ResourceNotFoundException', 'Gone'),
      'The local emulator could not find this certificate.',
    ],
  ])('offers no replacement for %s', async (_, answer, text) => {
    describeRequest.mockReset();
    if ('Certificate' in answer) describeRequest.mockResolvedValue(answer);
    else describeRequest.mockRejectedValue(answer);
    renderApp(reimportCertificatePath(ARN));
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reimport certificate' })).not.toBeInTheDocument();
  });

  it('is not offered on the page of a certificate of another type', async () => {
    describeRequest.mockResolvedValue(described({ Type: 'PRIVATE' }));
    renderApp(certificatePath(ARN));
    await screen.findByRole('heading', { name: 'Details' });
    expect(screen.queryByRole('link', { name: 'Reimport certificate' })).not.toBeInTheDocument();
  });

  it('reads the certificate again after a failed read', async () => {
    describeRequest.mockRejectedValueOnce(refusal(400, 'ValidationException', 'Read refused'));
    renderApp(reimportCertificatePath(ARN));
    expect(await screen.findByText(/Read refused/)).toBeInTheDocument();
    press('Retry');
    expect(await screen.findByRole('textbox', { name: PRIVATE_KEY })).toBeInTheDocument();
  });

  it('confirms the exact target and the loss of the chain before it can replace', async () => {
    await open(reimporting);
    fill();
    const submit = screen.getByRole('button', { name: 'Reimport certificate' });
    submit.focus();
    fireEvent.click(submit);
    let modal = await dialog();
    expect(modal.findContent().getElement()).toHaveTextContent(
      `Replace the certificate and private key for ${ARN} in your local emulator? Leaving out the chain replaces the old chain too.`,
    );
    const replace = () => within(modal.getElement()).getByRole('button', { name: 'Replace' });
    expect(replace()).toBeDisabled();
    present(modal.findContent().findInput(), 'confirmation').setInputValue('Replace');
    expect(replace()).toBeDisabled();
    fireEvent.click(within(modal.getElement()).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(submit).toHaveFocus());

    fireEvent.click(submit);
    modal = await dialog();
    await waitFor(() => expect(modal.getElement()).toContainElement(document.activeElement as HTMLElement));
    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape', code: 'Escape', keyCode: 27 });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(submit).toHaveFocus());
    expect(importRequest).not.toHaveBeenCalled();
    expect(box(PRIVATE_KEY)).toHaveValue(KEY);
  });

  it('sends the ARN and the fresh bundle alone', async () => {
    await open(reimporting);
    fill();
    setText(CHAIN_FIELD, CHAIN);
    await reimporting.send();
    await screen.findByText('Certificate reimported.');
    expect(sent()).toStrictEqual([
      {
        CertificateArn: ARN,
        Certificate: bytes(CERTIFICATE),
        PrivateKey: bytes(KEY),
        CertificateChain: bytes(CHAIN),
      },
    ]);
  });

  it('replaces once while pending, keeping the dialog and showing no result', async () => {
    const held = hold();
    importRequest.mockReturnValueOnce(held.promise);
    await open(reimporting);
    fill();
    await reimporting.send();
    const modal = await dialog();
    const input = present(modal.findContent().findInput(), 'confirmation').findNativeInput().getElement();
    fireEvent.keyDown(input, { key: 'Enter', keyCode: 13 });
    fireEvent.click(within(modal.getElement()).getByRole('button', { name: /^Replac/ }));
    await waitFor(() => expect(importRequest).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.queryByText('Certificate reimported.')).not.toBeInTheDocument();
    await act(() => held.resolve({ CertificateArn: ARN }));
    await screen.findByText('Certificate reimported.');
    expect(importRequest).toHaveBeenCalledTimes(1);
  });

  it('shows the refusal for a certificate deleted meanwhile and keeps the bundle masked and editable', async () => {
    await open(reimporting);
    fill();
    importRequest.mockRejectedValueOnce(refusal(400, 'ResourceNotFoundException', `Could not find ${ARN}`));
    await reimporting.send();
    await screen.findByText('Could not reimport certificate.');
    expect(flash()).toHaveTextContent(`ResourceNotFoundException: Could not find ${ARN}`);
    expect(masked(box(PRIVATE_KEY))).toBe(true);
    setText(PRIVATE_KEY, 'edited');
    expect(box(PRIVATE_KEY)).toHaveValue('edited');
  });

  it.each(['tags', 'detail'] as const)(
    'shows the result, material and tags when the %s answer first',
    async (first) => {
      const { router } = await open(reimporting);
      fill();
      const [detailRead, tagsRead] = [hold(), hold()];
      describeRequest.mockReturnValueOnce(detailRead.promise);
      tags.mockReturnValueOnce(tagsRead.promise);
      await reimporting.send();
      const result = await screen.findByText('Certificate reimported.');
      expect(router.state.location.pathname).toBe(certificatePath(ARN));
      const answers = {
        detail: () => detailRead.resolve(described({ Serial: 'new-serial' })),
        tags: () => tagsRead.resolve({ Tags: [{ Key: 'stage', Value: 'local' }] }),
      };
      const material = () => screen.findByText('new-serial');
      const kept = () => screen.findByRole('rowheader', { name: 'stage' });
      await act(() => answers[first]());
      await (first === 'tags' ? kept() : material());
      await act(() => answers[first === 'tags' ? 'detail' : 'tags']());
      await material();
      await kept();
      expect(screen.queryByText('old-serial')).not.toBeInTheDocument();
      expect(result).toBeInTheDocument();
    },
  );
});

it('keeps the reimport path one segment below the certificate', () => {
  expect(reimportCertificatePath(ARN)).toBe(`${certificatePath(ARN)}/reimport`);
  expect(REIMPORT_CERTIFICATE_PATH).toBe('/aws/acm/certificates/{arn}/reimport');
});
