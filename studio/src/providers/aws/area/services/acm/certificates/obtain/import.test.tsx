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
const hexOf = (text: string) => Array.from(bytes(text), (byte) => byte.toString(16).padStart(2, '0')).join('');
/** The text with a no-break space after every eighth character, so that no longer part of it stays whole. */
const spaced = (text: string) => text.replace(/.{8}/gs, '$&\u00a0');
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
const BODY = 'Certificate body';
const PRIVATE_KEY = 'Private key';
const CHAIN_FIELD = 'Certificate chain - optional';

const flashes = (type: 'success' | 'info' | 'error') => createWrapper().findFlashbar()?.findItemsByType(type) ?? [];

/** Wait for the one flash of `type` whose header or content holds `text`, and return its element. */
async function findFlash(
  type: 'success' | 'info' | 'error',
  part: 'findHeader' | 'findContent',
  text: string | RegExp,
) {
  await waitFor(() => expect(flashes(type)[0]?.[part]()?.getElement()).toHaveTextContent(text));
  return present(flashes(type)[0], `${type} flash`).getElement();
}

const findResult = (text: string) => findFlash('success', 'findContent', text);
const findFailure = (title: string) => findFlash('error', 'findHeader', title);

const pageHeader = () => createWrapper().findContentLayout()?.findHeader()?.findHeader();

async function findTitle(name: string) {
  await waitFor(() => expect(pageHeader()?.findHeadingText().getElement().textContent).toBe(name));
  expect(pageHeader()?.find('h1')?.getElement()).toHaveTextContent(name);
}

/** Wait for the open dialog of that heading. */
async function findDialog(header: string) {
  await waitFor(() => expect(createWrapper().findModal()?.findHeader().getElement()).toHaveTextContent(header));
  return present(createWrapper().findModal(), 'dialog');
}

type Dialog = Awaited<ReturnType<typeof findDialog>>;
const dialogButton = (dialog: Dialog, name: string | RegExp) =>
  within(present(dialog.findFooter(), 'dialog footer').getElement()).getByRole('button', { name });
const dialogClosed = () => waitFor(() => expect(createWrapper().findModal()).toBeNull());

function container(title: string) {
  const found = createWrapper()
    .findAllContainers()
    .find((each) => each.findHeader()?.findHeader()?.findHeadingText().getElement().textContent === title);
  return present(found, title).findContent();
}

/** The certificate's ID in the first row of the list, once its rows are read. */
async function findListedId() {
  await waitFor(() => expect(createWrapper().findTable()?.findRows()).toHaveLength(1));
  return present(createWrapper().findTable()?.findBodyCell(1, 2), 'certificate ID').getElement();
}

/** The form's own field of that label: the page's last one, after those of the current certificate. */
function field(label: string) {
  const found = createWrapper()
    .findAllFormFields()
    .filter((each) => each.findLabel()?.getElement().textContent === label)
    .at(-1);
  return present(found, label);
}

const errorOf = (label: string) => field(label).findError()?.getElement();

/** The value beside `label` in the page's key-value pairs. */
function valueOf(label: string) {
  return createWrapper()
    .findAllKeyValuePairs()
    .flatMap((pairs) => pairs.findItems())
    .find((item) => item.findLabel()?.getElement().textContent === label)
    ?.findValue()
    ?.getElement();
}

/** Wait for the tag of that key in the first row of the certificate's tags. */
async function findTag(key: string) {
  const cell = () =>
    createWrapper()
      .findAllTables()
      .find((table) => table.findHeaderSlot()?.findHeader()?.findHeadingText().getElement().textContent === 'Tags')
      ?.findBodyCell(1, 1)
      ?.getElement();
  await waitFor(() => expect(cell()?.textContent).toBe(key));
  expect(cell()).toHaveRole('rowheader');
}

const pageContent = () => createWrapper().findContentLayout()?.findContent().getElement();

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
  await findTitle(title);
  await screen.findByRole('textbox', { name: PRIVATE_KEY });
  return app;
}

function fill(key = KEY) {
  setText(BODY, CERTIFICATE);
  setText(PRIVATE_KEY, key);
}

const REPLACE = 'Replace certificate?';

async function confirmReplacement() {
  const modal = await findDialog(REPLACE);
  present(modal.findContent().findInput(), 'confirmation').setInputValue('replace');
  fireEvent.click(dialogButton(modal, 'Replace'));
}

it('imports the exact bytes with the chain and tags, and without either', async () => {
  const { router } = await open(importing);
  expect(pageHeader()?.findDescription()?.getElement()).toHaveTextContent(
    'Provide a PEM certificate and its matching unencrypted private key.',
  );
  fill();
  setText(CHAIN_FIELD, CHAIN);
  press('Add tag');
  setText('Key', 'stage');
  setText('Value - optional', 'local');
  press('Add tag');
  press('Import certificate');
  await findResult('Certificate imported.');

  await act(() => router.navigate(IMPORT_CERTIFICATE_PATH));
  await screen.findByRole('textbox', { name: PRIVATE_KEY });
  for (const name of [BODY, PRIVATE_KEY, CHAIN_FIELD]) expect(box(name)).toHaveValue('');
  fill();
  setText(CHAIN_FIELD, ' \n');
  press('Import certificate');
  await findResult('Certificate imported.');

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
    expect(errorOf(BODY)).toHaveTextContent('Enter the PEM certificate.');
    expect(errorOf(PRIVATE_KEY)).toHaveTextContent('Enter the PEM private key.');
    await waitFor(() => expect(box(BODY)).toHaveFocus());
    setText(BODY, CERTIFICATE);
    setText(PRIVATE_KEY, ' \n');
    press(target.title);
    expect(errorOf(BODY)).toBeUndefined();
    await waitFor(() => expect(box(PRIVATE_KEY)).toHaveFocus());
    expect(createWrapper().findModal()).toBeNull();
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
    expect(field(PRIVATE_KEY).findConstraint()?.getElement()).toHaveTextContent('Lines entered: 4');
    await target.send();
    await findResult(target.succeeded);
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
    const flash = await findFailure(target.failed);
    for (const text of ['ImportCertificate', ...texts]) expect(flash).toHaveTextContent(text);
    await dialogClosed();
    expect(box(BODY)).toHaveValue(CERTIFICATE);
    expect(box(PRIVATE_KEY)).toHaveValue(KEY);
    await target.send();
    await findResult(target.succeeded);
    expect(sent()[1]).toStrictEqual(sent()[0]);
  });

  it('names an unsupported action and leaves it unavailable', async () => {
    await open(target);
    fill();
    importRequest.mockRejectedValueOnce(refusal(501, 'NotImplemented', 'No'));
    await target.send();
    await findFlash('info', 'findContent', 'The emulator answered 501 Not Implemented for ImportCertificate.');
    await dialogClosed();
    const submit = screen.getByRole('button', { name: new RegExp(`^${target.title}`) });
    expect(submit).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(submit);
    expect(createWrapper().findModal()).toBeNull();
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
    ['in hexadecimal', hexOf(KEY)],
    ['with no-break spaces', spaced(KEY)],
    ['in Base64 with no-break spaces', spaced(btoa(KEY))],
    ['in hexadecimal of a copy with no-break spaces', hexOf(spaced(KEY))],
  ])('withholds a refusal that gives the key back %s', async (_, echo) => {
    await open(target);
    fill();
    importRequest.mockRejectedValueOnce(refusal(400, 'ValidationException', `Cannot parse ${echo}`));
    await target.send();
    expect(await findFailure(target.failed)).toHaveTextContent(`ValidationException: ${ECHO_WITHHELD}`);
    expect(document.body.textContent).not.toContain('Cannot parse');
  });

  it.each([
    ['its code alone', KEY, hexOf(KEY), '', `Refused: ${ECHO_WITHHELD}`],
    ['its code beside a safe reason', KEY, btoa(KEY), 'Bad bundle', 'Refused: Bad bundle'],
    ['its code and its reason', KEY, KEY, `Bad ${KEY}`, `Refused: ${ECHO_WITHHELD}`],
    ['a code of short multibyte hexadecimal', '키é', 'ed82a4c3a9', '', `Refused: ${ECHO_WITHHELD}`],
    ['a reason of short multibyte hexadecimal', '키é', 'Invalid', 'Bad ed82a4c3a9', `Invalid: ${ECHO_WITHHELD}`],
    ['a reason of short multibyte Base64', '키é', 'Invalid', 'Bad 7YKkw6k=', `Invalid: ${ECHO_WITHHELD}`],
    ['its code alone, with no-break spaces', KEY, spaced(KEY), '', `Refused: ${ECHO_WITHHELD}`],
  ])('withholds the key given back in %s', async (_, key, code, message, shown) => {
    await open(target);
    fill(key);
    importRequest.mockRejectedValueOnce(refusal(400, code, message));
    await target.send();
    await findFailure(target.failed);
    expect(flashes('error').map((item) => item.findContent()?.getElement().textContent)).toEqual([
      `ImportCertificate failed. ${shown}`,
    ]);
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
    fireEvent.click(dialogButton(await findDialog('Discard what you entered?'), 'Keep editing'));
    await dialogClosed();
    expect(box(PRIVATE_KEY)).toHaveValue(KEY);
    press('Cancel');
    fireEvent.click(dialogButton(await findDialog('Discard what you entered?'), 'Discard'));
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
  expect(flashes('success')).toHaveLength(0);
  await act(() => held.resolve({ CertificateArn: ARN }));
  await findResult('Certificate imported.');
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
    const result = await findResult('Certificate imported.');
    expect(router.state.location.pathname).toBe(CERTIFICATES_PATH);
    if (order === 'after the receipt') {
      expect(createWrapper().findTable()?.findLoadingText()?.getElement()).toHaveTextContent('Loading certificates…');
      expect(createWrapper().findTable()?.findRows()).toHaveLength(0);
      await act(() => read.resolve(listed));
    }
    const listedId = await findListedId();
    expect(listedId).toHaveRole('rowheader');
    expect(listedId.textContent).toBe(ID);
    expect(result).toBeInTheDocument();
    const link = within(await findResult('Certificate imported.')).getByRole('link', { name: ID });
    expect(link).toHaveAttribute('href', certificatePath(ARN));
    expect(link).toHaveAccessibleName(ID);
    expect(link.textContent).toBe(ID);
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
    expect(valueOf('Serial number')).toHaveTextContent('old-serial');
    expect(valueOf('Domain name')).toHaveTextContent('imported.example.test');
    await findTag('stage');
    expect(body).not.toHaveBeenCalled();

    press('View certificate');
    const current = () =>
      container('Certificate content')
        .findAllTextareas()
        .map((textarea) => textarea.getTextareaValue());
    await waitFor(() => expect(current()).toEqual(['current body', 'current chain']));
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
    await waitFor(() => expect(pageContent()).toHaveTextContent(text));
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reimport certificate' })).not.toBeInTheDocument();
  });

  it('is not offered on the page of a certificate of another type', async () => {
    describeRequest.mockResolvedValue(described({ Type: 'PRIVATE' }));
    renderApp(certificatePath(ARN));
    await waitFor(() => expect(container('Details').getElement()).toBeInTheDocument());
    expect(screen.queryByRole('link', { name: 'Reimport certificate' })).not.toBeInTheDocument();
  });

  it('reads the certificate again after a failed read', async () => {
    describeRequest.mockRejectedValueOnce(refusal(400, 'ValidationException', 'Read refused'));
    renderApp(reimportCertificatePath(ARN));
    await waitFor(() => expect(pageContent()).toHaveTextContent('Read refused'));
    press('Retry');
    expect(await screen.findByRole('textbox', { name: PRIVATE_KEY })).toBeInTheDocument();
  });

  it('confirms the exact target and the loss of the chain before it can replace', async () => {
    await open(reimporting);
    fill();
    const submit = screen.getByRole('button', { name: 'Reimport certificate' });
    submit.focus();
    fireEvent.click(submit);
    let modal = await findDialog(REPLACE);
    expect(modal.findContent().getElement()).toHaveTextContent(
      `Replace the certificate and private key for ${ARN} in your local emulator? Leaving out the chain replaces the old chain too.`,
    );
    const replace = () => dialogButton(modal, 'Replace');
    expect(replace()).toBeDisabled();
    present(modal.findContent().findInput(), 'confirmation').setInputValue('Replace');
    expect(replace()).toBeDisabled();
    fireEvent.click(dialogButton(modal, 'Cancel'));
    await dialogClosed();
    await waitFor(() => expect(submit).toHaveFocus());

    fireEvent.click(submit);
    modal = await findDialog(REPLACE);
    await waitFor(() => expect(modal.getElement()).toContainElement(document.activeElement as HTMLElement));
    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape', code: 'Escape', keyCode: 27 });
    await dialogClosed();
    await waitFor(() => expect(submit).toHaveFocus());
    expect(importRequest).not.toHaveBeenCalled();
    expect(box(PRIVATE_KEY)).toHaveValue(KEY);
  });

  it('sends the ARN and the fresh bundle alone', async () => {
    await open(reimporting);
    fill();
    setText(CHAIN_FIELD, CHAIN);
    await reimporting.send();
    await findResult('Certificate reimported.');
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
    const modal = await findDialog(REPLACE);
    const input = present(modal.findContent().findInput(), 'confirmation').findNativeInput().getElement();
    fireEvent.keyDown(input, { key: 'Enter', keyCode: 13 });
    fireEvent.click(dialogButton(modal, /^Replac/));
    await waitFor(() => expect(importRequest).toHaveBeenCalledTimes(1));
    expect(createWrapper().findModal()?.getElement()).toBe(modal.getElement());
    expect(flashes('success')).toHaveLength(0);
    await act(() => held.resolve({ CertificateArn: ARN }));
    await findResult('Certificate reimported.');
    expect(importRequest).toHaveBeenCalledTimes(1);
  });

  it('shows the refusal for a certificate deleted meanwhile and keeps the bundle masked and editable', async () => {
    await open(reimporting);
    fill();
    importRequest.mockRejectedValueOnce(refusal(400, 'ResourceNotFoundException', `Could not find ${ARN}`));
    await reimporting.send();
    expect(await findFailure('Could not reimport certificate.')).toHaveTextContent(
      `ResourceNotFoundException: Could not find ${ARN}`,
    );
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
      const result = await findResult('Certificate reimported.');
      expect(router.state.location.pathname).toBe(certificatePath(ARN));
      const answers = {
        detail: () => detailRead.resolve(described({ Serial: 'new-serial' })),
        tags: () => tagsRead.resolve({ Tags: [{ Key: 'stage', Value: 'local' }] }),
      };
      const material = () => waitFor(() => expect(valueOf('Serial number')).toHaveTextContent('new-serial'));
      const kept = () => findTag('stage');
      await act(() => answers[first]());
      await (first === 'tags' ? kept() : material());
      await act(() => answers[first === 'tags' ? 'detail' : 'tags']());
      await material();
      await kept();
      expect(document.body).not.toHaveTextContent('old-serial');
      expect(result).toBeInTheDocument();
    },
  );
});

it('keeps the reimport path one segment below the certificate', () => {
  expect(reimportCertificatePath(ARN)).toBe(`${certificatePath(ARN)}/reimport`);
  expect(REIMPORT_CERTIFICATE_PATH).toBe('/aws/acm/certificates/{arn}/reimport');
});
