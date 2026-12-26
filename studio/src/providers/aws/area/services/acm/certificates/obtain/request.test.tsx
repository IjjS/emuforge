import { ACMClient } from '@aws-sdk/client-acm';
import { ACMPCAClient } from '@aws-sdk/client-acm-pca';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { preloadArea } from '../../../../../../../test/area-preload';
import { connectedTo, FakeEngine, present, renderApp } from '../../../../../../../test/home-test-kit';
import { certificatePath, CERTIFICATES_PATH, REQUEST_CERTIFICATE_PATH } from '../../paths';

await preloadArea(() => import('../../../../index'));

const ARN = 'arn:aws:acm:us-east-1:000000000000:certificate/requested/%2F one';
const ID = 'requested/%2F one';
const CA = 'arn:aws:acm-pca:us-east-1:000000000000:certificate-authority/first';
const OTHER_CA = 'arn:aws:acm-pca:us-east-1:000000000000:certificate-authority/second';
const TOKEN = expect.stringMatching(/^\w{1,32}$/) as unknown;
const ALGORITHMS = [
  'RSA_1024',
  'RSA_2048',
  'RSA_3072',
  'RSA_4096',
  'EC_prime256v1',
  'EC_secp384r1',
  'EC_secp521r1',
] as const;

type Request = (input: unknown, signal: AbortSignal) => Promise<unknown>;
const request = vi.fn<Request>();
const list = vi.fn<Request>();
const authorities = vi.fn<Request>();
const operations: Record<string, typeof request> = {
  RequestCertificateCommand: request,
  ListCertificatesCommand: list,
  ListCertificateAuthoritiesCommand: authorities,
};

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
  request.mockReset().mockResolvedValue({ CertificateArn: ARN });
  list.mockReset().mockResolvedValue({ CertificateSummaryList: [{ CertificateArn: ARN, DomainName: 'example.test' }] });
  authorities.mockReset().mockResolvedValue({ CertificateAuthorities: [authority(CA, 'Local root')] });
  for (const client of [ACMClient, ACMPCAClient]) {
    vi.spyOn(
      client.prototype as unknown as {
        send: (command: { input: unknown }, options: { abortSignal: AbortSignal }) => Promise<unknown>;
      },
      'send',
    ).mockImplementation((command, { abortSignal }) => {
      const answer = operations[command.constructor.name];
      return answer === undefined
        ? Promise.reject(new Error(`Unexpected ${command.constructor.name}`))
        : answer(command.input, abortSignal);
    });
  }
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function authority(Arn: string, CommonName?: string) {
  return {
    Arn,
    Type: 'ROOT',
    Status: 'ACTIVE',
    CertificateAuthorityConfiguration: { KeyAlgorithm: 'RSA_2048', Subject: { CommonName } },
  };
}

function refusal(status: number, name: string, message: string) {
  return { name, message, $fault: 'client', $metadata: { httpStatusCode: status } };
}

function hold() {
  let settle!: { resolve: (value: unknown) => void; reject: (reason: unknown) => void };
  const promise = new Promise<unknown>((resolve, reject) => {
    settle = { resolve, reject };
  });
  return { promise, ...settle };
}

const sent = () => request.mock.calls.map(([input]) => input as Record<string, unknown>);
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const submitButton = () => screen.getByRole('button', { name: /^Request/ });
const submit = () => fireEvent.click(submitButton());
const primary = () => screen.getByRole('textbox', { name: 'Domain name' });

function setText(element: HTMLElement, value: string) {
  fireEvent.change(element, { target: { value } });
}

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

async function open(domain?: string) {
  const app = renderApp(REQUEST_CERTIFICATE_PATH);
  await findTitle('Request certificate');
  if (domain !== undefined) setText(primary(), domain);
  return app;
}

function field(label: string) {
  const found = createWrapper()
    .findAllFormFields()
    .find((each) => each.findLabel()?.getElement().textContent === label);
  return present(found, label);
}

const selectOf = (label: string) => present(field(label).findControl()?.findSelect(), `${label} choice`);

function choose(select: ReturnType<typeof selectOf>, value: string) {
  select.openDropdown();
  select.selectOptionByValue(value);
}

const editor = (label: string) => present(field(label).findControl()?.findAttributeEditor(), label);
const pair = (row: number, column: 1 | 2) =>
  present(
    editor('Validation domains - optional').findRow(row)?.findField(column)?.findControl()?.findSelect(),
    `validation row ${String(row)}`,
  );
const pairError = (row: number, column: 1 | 2) =>
  editor('Validation domains - optional').findRow(row)?.findField(column)?.findError()?.getElement().textContent;

function optionValues(select: ReturnType<typeof selectOf>) {
  select.openDropdown();
  const values = select
    .findDropdown()
    .findOptions()
    .map((option) => option.getElement().getAttribute('data-value') ?? option.getElement().textContent);
  select.closeDropdown();
  return values;
}

function optionDescriptions(select: ReturnType<typeof selectOf>) {
  select.openDropdown();
  const descriptions = select
    .findDropdown()
    .findOptions()
    .map((option) => option.findDescription()?.getElement().textContent);
  select.closeDropdown();
  return descriptions;
}

function addName(text: string) {
  press('Add name');
  const names = screen.getAllByRole('textbox', { name: /^Additional name \d+$/ });
  setText(present(names.at(-1), 'additional name'), text);
}

function addTag(key: string, value: string) {
  press('Add tag');
  const [keys, values] = [
    screen.getAllByRole('textbox', { name: 'Key' }),
    screen.getAllByRole('textbox', { name: 'Value - optional' }),
  ];
  setText(present(keys.at(-1), 'tag key'), key);
  setText(present(values.at(-1), 'tag value'), value);
}

const issuers = () => present(createWrapper().findRadioGroup(), 'certificate type');
const chooseIssuer = (value: 'public' | 'private') => present(issuers().findInputByValue(value), value).click();

async function chooseAuthority(arn = CA) {
  const select = selectOf('Certificate authority');
  select.openDropdown();
  await waitFor(() => expect(select.findDropdown().findOptionByValue(arn)).not.toBeNull());
  select.selectOptionByValue(arn);
}

/** Submit and wait for the refusal that keeps the page, so the next payload can be read from the same form. */
async function payload() {
  const count = request.mock.calls.length;
  request.mockRejectedValueOnce(refusal(400, 'ValidationException', `Kept ${String(count)}`));
  submit();
  await findFlash('error', 'findContent', new RegExp(`Kept ${String(count)}$`));
  return present(sent().at(-1), 'request');
}

it('sends the primary name and a generated token alone', async () => {
  await open('www.example.test');
  submit();
  await findResult('Certificate requested.');
  expect(sent()).toStrictEqual([{ DomainName: 'www.example.test', IdempotencyToken: TOKEN }]);
});

it('sends every filled member, leaving blank rows and the nested validation method out', async () => {
  await open('*.app.example.test');
  addName('api.example.test');
  addName('  ');
  addName('*.other.test');
  press('Add validation domain');
  choose(pair(1, 1), '*.app.example.test');
  choose(pair(1, 2), 'example.test');
  press('Add validation domain');
  choose(pair(2, 1), 'api.example.test');
  choose(pair(2, 2), 'api.example.test');
  press('Add validation domain');
  choose(selectOf('Validation method - optional'), 'EMAIL');
  choose(selectOf('Key algorithm - optional'), 'EC_prime256v1');
  choose(selectOf('Managed by - optional'), 'CLOUDFRONT');
  choose(selectOf('Certificate transparency logging - optional'), 'DISABLED');
  choose(selectOf('Export - optional'), 'ENABLED');
  addTag('stage', 'local');
  addTag('', '');
  addTag('empty', '');
  expect(await payload()).toStrictEqual({
    DomainName: '*.app.example.test',
    IdempotencyToken: TOKEN,
    SubjectAlternativeNames: ['api.example.test', '*.other.test'],
    ValidationMethod: 'EMAIL',
    DomainValidationOptions: [
      { DomainName: '*.app.example.test', ValidationDomain: 'example.test' },
      { DomainName: 'api.example.test', ValidationDomain: 'api.example.test' },
    ],
    KeyAlgorithm: 'EC_prime256v1',
    Options: { CertificateTransparencyLoggingPreference: 'DISABLED', Export: 'ENABLED' },
    ManagedBy: 'CLOUDFRONT',
    Tags: [
      { Key: 'stage', Value: 'local' },
      { Key: 'empty', Value: '' },
    ],
  });
});

const fixedChoices: readonly [string, string, readonly string[], (input: Record<string, unknown>) => unknown][] = [
  [
    'Validation method - optional',
    'the validation method',
    ['EMAIL', 'DNS', 'HTTP'],
    ({ ValidationMethod }) => ValidationMethod,
  ],
  ['Key algorithm - optional', 'the key algorithm', ALGORITHMS, ({ KeyAlgorithm }) => KeyAlgorithm],
  ['Managed by - optional', 'the managing service', ['CLOUDFRONT'], ({ ManagedBy }) => ManagedBy],
  [
    'Certificate transparency logging - optional',
    'the transparency logging preference',
    ['ENABLED', 'DISABLED'],
    ({ Options }) => (Options as Record<string, unknown> | undefined)?.CertificateTransparencyLoggingPreference,
  ],
  [
    'Export - optional',
    'the export option',
    ['ENABLED', 'DISABLED'],
    ({ Options }) => (Options as Record<string, unknown> | undefined)?.Export,
  ],
];

it.each(fixedChoices)(
  'explains and sends each choice of %s, and omits it again',
  async (label, member, values, read) => {
    await open('example.test');
    const omission = `Leave ${member} out of the request.`;
    expect(field(label).findConstraint()?.getElement()).toHaveTextContent(omission);
    const select = selectOf(label);
    select.openDropdown();
    const options = select.findDropdown().findOptions();
    expect(options.map((option) => option.findDescription()?.getElement().textContent)).toEqual([
      omission,
      ...values.map((value) => `Send ${value} as ${member}.`),
    ]);
    select.closeDropdown();

    for (const value of values) {
      choose(selectOf(label), value);
      expect(field(label).findConstraint()?.getElement()).toHaveTextContent(`Send ${value} as ${member}.`);
      const input = await payload();
      expect(read(input)).toBe(value);
      expect(Object.keys(input)).toHaveLength(3);
      expect(Object.keys((input.Options as object | undefined) ?? { one: 1 })).toHaveLength(1);
    }
    choose(selectOf(label), '');
    expect(await payload()).toStrictEqual({ DomainName: 'example.test', IdempotencyToken: TOKEN });
  },
);

it('offers the current names, and their suffixes without a wildcard or single label', async () => {
  await open('*.a.example.test');
  addName('localhost');
  addName('*.a.example.test');
  addName('b.test');
  press('Add validation domain');
  expect(pair(1, 2).findTrigger().getElement()).toBeDisabled();
  expect(pair(1, 2).findTrigger().getElement()).toHaveTextContent('Choose a domain name first');
  expect(optionValues(pair(1, 1))).toEqual(['*.a.example.test', 'localhost', 'b.test']);

  choose(pair(1, 1), '*.a.example.test');
  expect(optionDescriptions(pair(1, 1))).toEqual([
    'The primary domain name',
    'An additional name',
    'An additional name',
  ]);
  expect(optionValues(pair(1, 2))).toEqual(['a.example.test', 'example.test']);
  expect(optionDescriptions(pair(1, 2))).toEqual([
    '*.a.example.test without *.',
    'A parent domain of *.a.example.test',
  ]);
  choose(pair(1, 2), 'a.example.test');
  expect(editor('Validation domains - optional').findRow(1)?.getElement()).toHaveTextContent(
    'Send a.example.test as the validation domain for *.a.example.test.',
  );

  choose(pair(1, 1), 'localhost');
  expect(optionValues(pair(1, 2))).toEqual([]);
  expect(pairError(1, 2)).toContain('localhost has no validation domain to choose.');
});

it('keeps a destination the changed name allows, clears and explains another, and restores it on return', async () => {
  await open('www.example.test');
  press('Add validation domain');
  choose(pair(1, 1), 'www.example.test');
  choose(pair(1, 2), 'example.test');

  setText(primary(), 'api.example.test');
  expect(pair(1, 1).findTrigger().getElement()).toHaveTextContent('api.example.test');
  expect(pair(1, 2).findTrigger().getElement()).toHaveTextContent('example.test');
  expect(pairError(1, 2)).toBeUndefined();

  setText(primary(), 'www.other.test');
  expect(pairError(1, 2)).toBe('Choose a validation domain for www.other.test.');
  expect(pair(1, 2).findTrigger().getElement()).toHaveTextContent('Choose a validation domain');
  submit();
  expect(request).not.toHaveBeenCalled();

  setText(primary(), '');
  expect(pairError(1, 1)).toContain('Choose a domain name.');
  setText(primary(), 'www.example.test');
  expect(pairError(1, 2)).toBeUndefined();
  expect((await payload()).DomainValidationOptions).toStrictEqual([
    { DomainName: 'www.example.test', ValidationDomain: 'example.test' },
  ]);
});

it('blocks and explains a removed name, a row without its choices and a tag without its key', async () => {
  await open('example.test');
  addName('gone.example.test');
  press('Add validation domain');
  choose(pair(1, 1), 'gone.example.test');
  submit();
  expect(pairError(1, 2)).toBe('Choose a validation domain for gone.example.test.');
  press('Remove additional name 1');
  expect(pairError(1, 1)).toContain('The one chosen before is no longer entered.');
  submit();
  press('Remove validation domain 1');
  addTag('', 'value');
  submit();
  const tags = container('Tags - optional').findAttributeEditor();
  expect(tags?.findRow(1)?.findField(1)?.findError()?.getElement()).toHaveTextContent('Enter a key.');
  expect(request).not.toHaveBeenCalled();
});

it('blocks a blank primary name and focuses it', async () => {
  await open('  ');
  expect(field('Domain name').findConstraint()?.getElement()).toHaveTextContent('Enter the primary domain name.');
  submit();
  expect(field('Domain name').findError()?.getElement()).toHaveTextContent('Enter the primary domain name.');
  expect(field('Domain name').findConstraint()).toBeNull();
  await waitFor(() => expect(primary()).toHaveFocus());
  expect(request).not.toHaveBeenCalled();
});

describe('a private certificate authority', () => {
  it('is chosen from the described pages, required, and gone again for a public request', async () => {
    authorities
      .mockResolvedValueOnce({ CertificateAuthorities: [authority(CA, 'Local root')], NextToken: ' more+/= ' })
      .mockResolvedValueOnce({ CertificateAuthorities: [authority(OTHER_CA)] });
    await open('example.test');
    choose(selectOf('Certificate transparency logging - optional'), 'DISABLED');
    choose(selectOf('Export - optional'), 'DISABLED');
    expect(
      issuers()
        .findButtons()
        .map((button) => button.findDescription()?.getElement().textContent),
    ).toEqual([
      'Leave the certificate authority out of the request.',
      'Send the ARN of a private certificate authority as the issuer.',
    ]);
    expect(authorities).not.toHaveBeenCalled();

    chooseIssuer('private');
    submit();
    expect(field('Certificate authority').findError()?.getElement()).toHaveTextContent(
      'Choose a private certificate authority.',
    );
    expect(request).not.toHaveBeenCalled();

    const select = selectOf('Certificate authority');
    select.openDropdown();
    const more = await waitFor(() =>
      present(select.findDropdownFooter()?.findButton(), 'dropdown footer action').getElement(),
    );
    expect(more).toHaveAccessibleName('Load more');
    fireEvent.click(more);
    await waitFor(() => expect(select.findDropdown().findOptions()).toHaveLength(2));
    const [first, second] = select.findDropdown().findOptions();
    expect(first?.getElement()).toHaveTextContent('Local root');
    expect(first?.findDescription()?.getElement()).toHaveTextContent(`${CA} · ROOT · ACTIVE · RSA_2048`);
    expect(second?.getElement()).toHaveTextContent(OTHER_CA);
    expect(second?.findDescription()?.getElement().textContent).toBe('ROOT · ACTIVE · RSA_2048');
    expect(authorities.mock.calls.map(([input]) => input)).toStrictEqual([
      { MaxResults: 10 },
      { MaxResults: 10, NextToken: ' more+/= ' },
    ]);
    select.selectOptionByValue(OTHER_CA);
    expect(field('Certificate authority').findConstraint()?.getElement()).toHaveTextContent(
      `Send ${OTHER_CA}. ROOT · ACTIVE · RSA_2048`,
    );

    for (const algorithm of ALGORITHMS) {
      choose(selectOf('Key algorithm - optional'), algorithm);
      expect(await payload()).toStrictEqual({
        DomainName: 'example.test',
        IdempotencyToken: TOKEN,
        KeyAlgorithm: algorithm,
        CertificateAuthorityArn: OTHER_CA,
      });
    }

    choose(selectOf('Key algorithm - optional'), '');
    chooseIssuer('public');
    expect(await payload()).toStrictEqual({
      DomainName: 'example.test',
      IdempotencyToken: TOKEN,
      Options: { CertificateTransparencyLoggingPreference: 'DISABLED', Export: 'DISABLED' },
    });
  });

  it('is described as it is now each time the list opens', async () => {
    await open('example.test');
    chooseIssuer('private');
    await chooseAuthority();
    const changed = { ...authority(OTHER_CA, 'Made outside'), Status: 'DISABLED' };
    authorities.mockResolvedValueOnce({ CertificateAuthorities: [changed] });
    const select = selectOf('Certificate authority');
    select.openDropdown();
    await waitFor(() => expect(select.findDropdown().findOptionByValue(OTHER_CA)).not.toBeNull());
    expect(select.findDropdown().findOptions()).toHaveLength(1);
    expect(select.findDropdown().findOptionByValue(OTHER_CA)?.getElement()).toHaveTextContent('DISABLED');
  });

  it('explains an empty list and keeps the names', async () => {
    authorities.mockResolvedValue({ CertificateAuthorities: [] });
    await open('kept.example.test');
    chooseIssuer('private');
    const select = selectOf('Certificate authority');
    select.openDropdown();
    await waitFor(() =>
      expect(select.findStatusIndicator()?.getElement()).toHaveTextContent(
        'No private certificate authorities to choose from. Choose Public to request without one.',
      ),
    );
    expect(primary()).toHaveValue('kept.example.test');
  });

  it.each<[string, unknown, RegExp, string | undefined]>([
    ['a refusal', refusal(400, 'InvalidArgs', 'Listing refused'), /InvalidArgs: Listing refused/, undefined],
    ['a denial', refusal(403, 'AccessDeniedException', 'Not allowed'), /Access denied.*Not allowed/, undefined],
    ['a silent engine', new TypeError('network'), /did not answer/, 'Reconnect to the engine, then retry in the list.'],
    [
      'a silent emulator',
      refusal(503, 'EmulatorUnavailable', 'Stopped'),
      /The emulator did not answer/,
      'Start the local emulator, then retry in the list.',
    ],
    [
      'an unsupported listing',
      refusal(501, 'NotImplemented', 'No'),
      /501 Not Implemented for ListCertificateAuthorities/,
      'Choose Public to request without an authority.',
    ],
  ])('says why the list failed with %s, and retries without losing the names', async (_, failure, reason, recovery) => {
    authorities.mockRejectedValueOnce(failure);
    await open('kept.example.test');
    chooseIssuer('private');
    const select = selectOf('Certificate authority');
    const guidance = () => field('Certificate authority').findConstraint()?.getElement().textContent;
    select.openDropdown();
    await waitFor(() => expect(select.findStatusIndicator()?.getElement()).toHaveTextContent(reason));
    if (recovery === undefined) expect(guidance()).toBeUndefined();
    else expect(guidance()).toContain(recovery);
    present(select.findErrorRecoveryButton(), 'Retry').click();
    await waitFor(() => expect(select.findDropdown().findOptionByValue(CA)).not.toBeNull());
    expect(field('Certificate authority').getElement()).not.toHaveTextContent(reason);
    expect(guidance()).toBeUndefined();
    expect(primary()).toHaveValue('kept.example.test');
  });
});

describe.each(['public', 'private'] as const)('a failed %s request', (issuer) => {
  async function fill() {
    await open('kept.example.test');
    if (issuer === 'private') {
      chooseIssuer('private');
      await chooseAuthority();
    }
  }

  it.each<[string, unknown, readonly string[]]>([
    ['a denial', refusal(403, 'AccessDeniedException', 'Not allowed'), ['Access denied', 'Not allowed']],
    ['a refused domain', refusal(400, 'ValidationException', 'Bad domain'), ['ValidationException', 'Bad domain']],
    ['a silent engine', new TypeError('network'), ['Reconnect to the engine and retry.']],
    [
      'a silent emulator',
      refusal(503, 'EmulatorUnavailable', 'Stopped'),
      ['Stopped', 'Start the local emulator and retry.'],
    ],
  ])('shows %s with the action, and sends the kept values again with the same token', async (_, failure, texts) => {
    await fill();
    request.mockRejectedValueOnce(failure);
    submit();
    const flash = await findFailure('Could not request certificate.');
    for (const text of ['RequestCertificate', ...texts]) expect(flash).toHaveTextContent(text);
    expect(primary()).toHaveValue('kept.example.test');

    submit();
    await findResult('Certificate requested.');
    const [first, second] = sent();
    expect(first).toMatchObject({ DomainName: 'kept.example.test' });
    expect(first?.CertificateAuthorityArn).toBe(issuer === 'private' ? CA : undefined);
    expect(second).toStrictEqual(first);
  });

  it('names an unsupported action and leaves it unavailable', async () => {
    await fill();
    request.mockRejectedValueOnce(refusal(501, 'NotImplemented', 'No'));
    submit();
    const flash = await findFlash('info', 'findHeader', 'Not implemented by the emulator');
    expect(flash).toHaveTextContent('The emulator answered 501 Not Implemented for RequestCertificate.');
    expect(submitButton()).toHaveAttribute('aria-disabled', 'true');
    submit();
    expect(request).toHaveBeenCalledTimes(1);
    expect(primary()).toHaveValue('kept.example.test');
  });
});

it('uses a fresh token for a changed request', async () => {
  await open('one.example.test');
  const first = await payload();
  const again = await payload();
  setText(primary(), 'two.example.test');
  const changed = await payload();
  expect(again.IdempotencyToken).toBe(first.IdempotencyToken);
  expect(changed.IdempotencyToken).not.toBe(first.IdempotencyToken);
});

it('submits once while pending, keeping focus and values and showing no result', async () => {
  const held = hold();
  request.mockReturnValueOnce(held.promise);
  await open('example.test');
  const input = primary();
  input.focus();
  const form = present(input.closest('form'), 'form');
  fireEvent.submit(form);
  fireEvent.submit(form);
  submit();
  await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
  setText(input, 'changed.example.test');
  expect(input).toHaveValue('example.test');
  expect(input).toHaveFocus();
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
  expect(flashes('success')).toHaveLength(0);
  await act(() => held.resolve({ CertificateArn: ARN }));
  await findResult('Certificate requested.');
  expect(request).toHaveBeenCalledTimes(1);
});

it('reports an answer without an ARN as unreadable', async () => {
  request.mockResolvedValueOnce({});
  await open('example.test');
  submit();
  await findFailure('Could not request certificate.');
  expect(flashes('success')).toHaveLength(0);
});

it.each(['at once', 'after the receipt'] as const)(
  'hands the receipt to the list whose read answers %s',
  async (order) => {
    const read = hold();
    list.mockReset().mockReturnValueOnce(read.promise);
    const listed = { CertificateSummaryList: [{ CertificateArn: ARN, DomainName: 'example.test' }] };
    if (order === 'at once') read.resolve(listed);
    const { router } = await open('example.test');
    submit();
    const result = await findResult('Certificate requested.');
    expect(result).toHaveTextContent(`ARN: ${ARN}`);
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
    const flash = await findResult('Certificate requested.');
    expect(flash).toHaveTextContent(`ARN: ${ARN}`);
    const link = within(flash).getByRole('link', { name: ID });
    expect(link).toHaveAttribute('href', certificatePath(ARN));
    expect(link).toHaveAccessibleName(ID);
    expect(link.textContent).toBe(ID);
    expect(flash).not.toHaveTextContent(/issued/i);
  },
);

describe('Cancel', () => {
  it('leaves at once when nothing differs', async () => {
    const { router } = await open('typed.example.test');
    setText(primary(), '');
    addName('reverted');
    press('Remove additional name 1');
    choose(selectOf('Export - optional'), 'ENABLED');
    choose(selectOf('Export - optional'), '');
    press('Cancel');
    await waitFor(() => expect(router.state.location.pathname).toBe(CERTIFICATES_PATH));
    expect(request).not.toHaveBeenCalled();
  });

  it('asks before discarding, keeps what was entered or leaves without writing', async () => {
    const { router } = await open('typed.example.test');
    press('Cancel');
    fireEvent.click(dialogButton(await findDialog('Discard what you entered?'), 'Keep editing'));
    await dialogClosed();
    expect(primary()).toHaveValue('typed.example.test');
    press('Cancel');
    fireEvent.click(dialogButton(await findDialog('Discard what you entered?'), 'Discard'));
    await waitFor(() => expect(router.state.location.pathname).toBe(CERTIFICATES_PATH));
    expect(request).not.toHaveBeenCalled();
  });
});
