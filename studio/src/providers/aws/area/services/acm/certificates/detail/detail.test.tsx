import { ACMClient } from '@aws-sdk/client-acm';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { preloadArea } from '../../../../../../../test/area-preload';
import { connectedTo, FakeEngine, present, renderApp } from '../../../../../../../test/home-test-kit';
import { creationDateText } from '../../../../components/format-date';
import { certificatePath, CERTIFICATES_PATH } from '../../paths';

await preloadArea(() => import('../../../../index'));

const ARN = 'arn:aws:acm:us-east-1:000000000000:certificate/first/%2F';
const OTHER = 'arn:aws:acm:us-east-1:000000000000:certificate/other';
const DATE = new Date('2026-12-23T12:14:00Z');
const LATER = new Date('2027-12-23T12:14:00Z');
const MARKUP = '<img src=x onerror=alert(1)>';

type Request = (input: unknown, signal: AbortSignal) => Promise<unknown>;
const requests = {
  DescribeCertificate: vi.fn<Request>(),
  ListCertificateDomainValidations: vi.fn<Request>(),
  ListTagsForCertificate: vi.fn<Request>(),
  GetCertificate: vi.fn<Request>(),
};
const {
  DescribeCertificate: describeRequest,
  ListCertificateDomainValidations: validations,
  ListTagsForCertificate: tags,
  GetCertificate: body,
} = requests;
let writeText: ReturnType<typeof vi.fn<(text: string) => Promise<void>>>;
let engine: FakeEngine;

beforeEach(() => {
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  engine = new FakeEngine();
  engine.healthAnswers = [connectedTo('local')];
  vi.stubGlobal('fetch', engine.fetch);
  describeRequest.mockReset().mockResolvedValue(described());
  validations.mockReset().mockResolvedValue({ DomainValidationSummaryList: [] });
  tags.mockReset().mockResolvedValue({ Tags: [] });
  body.mockReset().mockRejectedValue(new Error('Unexpected certificate body read'));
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
  Reflect.deleteProperty(navigator, 'clipboard');
});

const EXPORT_NOTE = 'A private certificate can be exported regardless of this setting.';

function described(overrides: object = {}, arn = ARN) {
  return { Certificate: { CertificateArn: arn, DomainName: 'first.example.test', Status: 'ISSUED', ...overrides } };
}

function hold() {
  let resolve!: (value: unknown) => void;
  const promise = new Promise<unknown>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

const inputs = (request: typeof body) => request.mock.calls.map(([input]) => input);

const layout = () => present(createWrapper().findContentLayout(), 'certificate page');
const page = () => createWrapper(layout().getElement());

/** The Cloudscape container whose header reads `name`; absent while the page does not show it. */
function containerOf(name: string) {
  return page()
    .findAllContainers()
    .find((candidate) => candidate.findHeader()?.findHeader()?.findHeadingText().getElement().textContent === name);
}

function tagsTable() {
  const found = page()
    .findAllTables()
    .find((table) => table.findHeaderSlot()?.findHeader()?.findHeadingText().getElement().textContent === 'Tags');
  return present(found, 'tags table');
}

/** Wait for the Cloudscape container under the second-level heading `name`. */
async function section(name: string) {
  const found = await waitFor(() => present(containerOf(name), `${name} section`));
  expect(found.findHeader()?.findHeader()?.find('h2')).not.toBeNull();
  return found.getElement();
}

/** The part of the page that holds the certificate's own read until it is there: its first container, unnamed. */
const certificateArea = () => present(layout().findContent().findContainer(), 'certificate area').getElement();
const contentOf = (name: string) =>
  present(containerOf(name), `${name} section`).findContent().getElement().textContent;
const waitForValidations = (text: string) => waitFor(() => expect(contentOf('Domain validations')).toBe(text));

/** The key and value cells of each tag shown. */
function tagRows() {
  const table = tagsTable();
  return table
    .findRows()
    .map((_, row) => [1, 2].map((column) => table.findBodyCell(row + 1, column)?.getElement().textContent));
}

async function turnPage(to: 'Next' | 'Previous') {
  const validations = createWrapper(await section('Domain validations'));
  const pagination = present(validations.findPagination(), 'pagination');
  const button = to === 'Next' ? pagination.findNextPageButton() : pagination.findPreviousPageButton();
  expect(button.getElement()).toHaveAccessibleName(`${to} page`);
  button.click();
}

function pairs(element: HTMLElement) {
  return Object.fromEntries(
    createWrapper(element)
      .findAllKeyValuePairs()
      .flatMap((list) => list.findItems())
      .map((item) => [item.findLabel()?.getElement().textContent, item.findValue()?.getElement().textContent]),
  );
}

function open(arn = ARN) {
  return renderApp(certificatePath(arn));
}

async function view() {
  fireEvent.click(await screen.findByRole('button', { name: 'View certificate' }));
}

async function copied(name: string) {
  fireEvent.click(screen.getByRole('button', { name: `Copy ${name}` }));
  await waitFor(() => expect(writeText).toHaveBeenCalled());
  const text = writeText.mock.lastCall?.[0];
  writeText.mockClear();
  return text;
}

const dnsConfiguration = (domain: string, status = 'PENDING_VALIDATION') => ({
  ValidationMethod: 'DNS',
  ValidationStatus: status,
  ValidationChallenge: {
    DnsValidationChallenge: {
      ResourceRecord: { Name: `_token.${domain}.`, Type: 'CNAME', Value: `_value.${domain}.acm-validations.aws.` },
    },
  },
});
const emailConfiguration = (ValidationDomain: string, ValidationEmails: string[]) => ({
  ValidationMethod: 'EMAIL',
  ValidationStatus: 'SUCCESS',
  ValidationChallenge: { EmailValidationChallenge: { ValidationDomain, ValidationEmails } },
});

it('reads the certificate, its validations and its tags by the exact ARN, and no body', async () => {
  const { router } = open();
  await section('Details');
  await waitFor(() => expect(tags).toHaveBeenCalled());
  expect(inputs(describeRequest)).toStrictEqual([{ CertificateArn: ARN }]);
  expect(inputs(validations)).toStrictEqual([{ CertificateArn: ARN, MaxItems: 10 }]);
  expect(inputs(tags)).toStrictEqual([{ CertificateArn: ARN }]);

  describeRequest.mockResolvedValue(described({ DomainName: 'other.example.test' }, OTHER));
  await act(() => router.navigate(certificatePath(OTHER)));
  const title = () => layout().findHeader()?.findHeader();
  await waitFor(() => expect(title()?.findHeadingText().getElement().textContent).toBe('other'));
  expect(title()?.find('h1')).not.toBeNull();
  await waitFor(() => expect(pairsOf('Details')).resolves.toMatchObject({ 'Domain name': 'other.example.test' }));
  expect(inputs(describeRequest).at(-1)).toStrictEqual({ CertificateArn: OTHER });
  expect(inputs(validations).at(-1)).toStrictEqual({ CertificateArn: OTHER, MaxItems: 10 });
  expect(inputs(tags).at(-1)).toStrictEqual({ CertificateArn: OTHER });
  expect(body).not.toHaveBeenCalled();
});

async function pairsOf(name: string) {
  return pairs(await section(name));
}

it('shows every returned group of a certificate as the emulator gave it', async () => {
  const authority = 'arn:aws:acm-pca:us-east-1:000000000000:certificate-authority/ca';
  const user = 'arn:aws:apigateway:us-east-1::/domainnames/api.example.test';
  describeRequest.mockResolvedValue(
    described({
      SubjectAlternativeNames: ['first.example.test', '*.example.test'],
      Status: 'REVOKED',
      FailureReason: 'OTHER',
      RevocationReason: 'SUPERCEDED',
      RevokedAt: LATER,
      Type: 'PRIVATE',
      ManagedBy: 'CLOUDFRONT',
      CertificateKeyPairOrigin: 'AWS_MANAGED',
      CertificateAuthorityArn: authority,
      AcmeEndpointArn: 'arn:aws:acm:us-east-1:000000000000:acme-endpoint/e',
      AcmeAccountId: 'account-1',
      CreatedAt: DATE,
      IssuedAt: DATE,
      ImportedAt: DATE,
      NotBefore: DATE,
      NotAfter: LATER,
      Serial: '0a:1b',
      Subject: 'CN=first.example.test',
      Issuer: MARKUP,
      KeyAlgorithm: 'RSA-2048',
      SignatureAlgorithm: 'SHA256WITHRSA',
      KeyUsages: [{ Name: 'DIGITAL_SIGNATURE' }],
      ExtendedKeyUsages: [{ Name: 'TLS_WEB_SERVER_AUTHENTICATION', OID: '1.3.6.1' }, { OID: '1.2.3' }],
      InUseBy: [user],
      Options: {
        CertificateTransparencyLoggingPreference: 'DISABLED',
        Export: 'ENABLED',
        ValidationMethod: 'EMAIL',
      },
      RenewalEligibility: 'ELIGIBLE',
      RenewalSummary: {
        RenewalStatus: 'FAILED',
        RenewalStatusReason: 'CAA_ERROR',
        UpdatedAt: DATE,
        DomainValidationOptions: [
          { DomainName: 'renewed.example.test', ValidationMethod: 'DNS', ValidationStatus: 'FAILED' },
        ],
      },
      UpdateSummary: {
        Status: 'SUCCESS',
        Type: 'DOMAIN_VALIDATION_METHOD',
        DomainValidationMethodUpdateSummary: { From: 'EMAIL', To: 'DNS' },
        RequestedAt: DATE,
        UpdatedAt: LATER,
      },
    }),
  );
  validations.mockResolvedValue({
    DomainValidationSummaryList: [
      { DomainName: 'first.example.test', ActiveValidationConfiguration: dnsConfiguration('first.example.test') },
    ],
  });
  tags.mockResolvedValue({ Tags: [{ Key: 'team', Value: MARKUP }, { Key: 'empty', Value: '' }, { Key: 'none' }] });
  open();

  const date = creationDateText(DATE);
  const later = creationDateText(LATER);
  expect(await pairsOf('Details')).toEqual({
    Status: 'REVOKED',
    'Failure reason': 'OTHER',
    'Revocation reason': 'SUPERCEDED',
    Revoked: later,
    ARN,
    'Domain name': 'first.example.test',
    'Alternative names': 'first.example.test*.example.test',
    Type: 'PRIVATE',
    'Key pair origin': 'AWS_MANAGED',
    'Managed by': 'CLOUDFRONT',
    'Certificate authority ARN': authority,
    'ACME endpoint ARN': 'arn:aws:acm:us-east-1:000000000000:acme-endpoint/e',
    'ACME account ID': 'account-1',
    Created: date,
    Issued: date,
    Imported: date,
    'Valid from': date,
    Expires: later,
  });
  expect(await section('Used by')).toHaveTextContent(user);
  expect(await pairsOf('Subject and key')).toEqual({
    Subject: 'CN=first.example.test',
    Issuer: MARKUP,
    'Serial number': '0a:1b',
    'Key algorithm': 'RSA-2048',
    'Signature algorithm': 'SHA256WITHRSA',
    'Key usages': 'DIGITAL_SIGNATURE',
    'Extended key usages': 'TLS_WEB_SERVER_AUTHENTICATION (1.3.6.1)(1.2.3)',
  });
  // The stored option differs from the method the domain uses, and both stay as returned.
  expect(await pairsOf('Options')).toEqual({
    'Certificate transparency logging': 'DISABLED',
    Export: `ENABLED${EXPORT_NOTE}`,
    'Stored validation method': 'EMAIL',
  });
  const effective = within(await section('Domain validations'));
  expect(
    await effective.findByRole('row', { name: /first\.example\.test Active PENDING_VALIDATION DNS/ }),
  ).toBeVisible();
  expect(await pairsOf('Renewal and updates')).toEqual({
    'Renewal eligibility': 'ELIGIBLE',
    'Renewal status': 'FAILED',
    'Renewal status reason': 'CAA_ERROR',
    'Renewal updated': date,
    'Update status': 'SUCCESS',
    'Update type': 'DOMAIN_VALIDATION_METHOD',
    'Previous validation method': 'EMAIL',
    'Requested validation method': 'DNS',
    'Update requested': date,
    'Update last changed': later,
  });
  const renewal = screen.getByRole('table', { name: 'Renewal validations' });
  expect(within(renewal).getByRole('row', { name: /renewed\.example\.test FAILED DNS/ })).toBeInTheDocument();
  await waitFor(() =>
    expect(tagRows()).toEqual([
      ['team', MARKUP],
      ['empty', ''],
      ['none', '-'],
    ]),
  );
  expect(document.querySelector('img')).toBeNull();
});

it.each([
  ['PRIVATE', `DISABLED${EXPORT_NOTE}`],
  ['AMAZON_ISSUED', 'DISABLED'],
])('explains the export option of a private certificate only: %s', async (Type, shown) => {
  describeRequest.mockResolvedValue(described({ Type, Options: { Export: 'DISABLED' } }));
  open();
  expect(await pairsOf('Options')).toMatchObject({ Export: shown });
});

it('omits what a certificate does not have, without a copy control for an absent value', async () => {
  describeRequest.mockResolvedValue({ Certificate: { CertificateArn: ARN, Status: 'PENDING_VALIDATION' } });
  open();
  const details = await pairsOf('Details');
  expect(details).toMatchObject({ 'Domain name': '-', 'Alternative names': '-', Type: '-', Expires: '-' });
  for (const label of ['Failure reason', 'Revocation reason', 'Revoked', 'Managed by', 'Issued', 'Imported']) {
    expect(details).not.toHaveProperty(label);
  }
  expect(await section('Used by')).toHaveTextContent('No uses reported.');
  expect(await pairsOf('Options')).toMatchObject({ 'Stored validation method': 'Not set' });
  expect(await pairsOf('Renewal and updates')).toEqual({ 'Renewal eligibility': '-' });
  await waitForValidations('No domain validations returned.');
  await waitFor(() =>
    expect(tagsTable().findEmptySlot()?.getElement().textContent).toBe('No tags for this certificate.'),
  );
  expect(containerOf('HTTP redirects')).toBeUndefined();
  expect(screen.queryByRole('button', { name: 'Copy domain name' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Copy serial number' })).not.toBeInTheDocument();
});

it('shows DNS records and email destinations of each configuration and copies exact values', async () => {
  const active = dnsConfiguration('dns.example.test', 'SUCCESS');
  validations.mockResolvedValue({
    DomainValidationSummaryList: [
      {
        DomainName: 'dns.example.test',
        ActiveValidationConfiguration: active,
        RequestedValidationConfiguration: structuredClone(active),
      },
      {
        DomainName: 'mail.example.test',
        ActiveValidationConfiguration: emailConfiguration('example.test', ['admin@example.test', 'web@example.test']),
        RequestedValidationConfiguration: dnsConfiguration('mail.example.test'),
      },
      { DomainName: 'quiet.example.test', RequestedValidationConfiguration: emailConfiguration('example.test', []) },
      { DomainName: 'bare.example.test' },
    ],
  });
  open();
  const table = within(await section('Domain validations'));
  expect(await table.findAllByRole('rowheader')).toHaveLength(5);
  expect(table.getByRole('row', { name: /dns\.example\.test Active and requested SUCCESS DNS/ })).toBeInTheDocument();
  const mail = table.getByRole('row', { name: /mail\.example\.test Active SUCCESS EMAIL/ });
  expect(mail).toHaveTextContent('Validation domainexample.test');
  expect(mail).toHaveTextContent('admin@example.testweb@example.test');
  expect(table.getByRole('row', { name: /mail\.example\.test Requested PENDING_VALIDATION DNS/ })).toHaveTextContent(
    'CNAME',
  );
  expect(table.getByRole('row', { name: /quiet\.example\.test/ })).toHaveTextContent('No addresses returned.');
  expect(table.getByRole('row', { name: 'bare.example.test - - - -' })).toBeInTheDocument();

  await section('Details');
  expect(await copied('ARN')).toBe(ARN);
  expect(await copied('record name for dns.example.test')).toBe('_token.dns.example.test.');
  expect(await copied('record value for dns.example.test')).toBe('_value.dns.example.test.acm-validations.aws.');
  expect(await copied('record name for mail.example.test (requested)')).toBe('_token.mail.example.test.');
});

it('pages the validations by their own token while every HTTP redirect stays shown and inert', async () => {
  const redirect = (domain: string) => ({
    DomainName: domain,
    ValidationMethod: 'HTTP',
    HttpRedirect: { RedirectFrom: `http://${domain}/from.txt`, RedirectTo: `http://validate.test/${domain}.txt` },
  });
  describeRequest.mockResolvedValue(
    described({
      DomainValidationOptions: [
        redirect('one.example.test'),
        redirect('two.example.test'),
        { DomainName: 'dns.example.test' },
      ],
    }),
  );
  const pending = hold();
  validations
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValueOnce({ DomainValidationSummaryList: [] })
    .mockRejectedValueOnce(refusal(400, 'ValidationException', 'Token refused'));
  open();

  async function expectRedirects() {
    const shown = await section('HTTP redirects');
    const values = createWrapper(shown)
      .findAllKeyValuePairs()
      .map((list) => list.findItems().map((item) => item.findValue()?.getElement().textContent));
    expect(values).toEqual(
      ['one.example.test', 'two.example.test'].map((domain) => [
        domain,
        `http://${domain}/from.txt`,
        `http://validate.test/${domain}.txt`,
      ]),
    );
    expect(within(shown).queryByRole('link')).not.toBeInTheDocument();
  }

  await expectRedirects();
  const validationState = () => containerOf('Domain validations')?.findContent().findStatusIndicator()?.getElement();
  expect(validationState()).toHaveTextContent('Loading domain validations…');
  await act(() =>
    pending.resolve({
      DomainValidationSummaryList: [
        { DomainName: 'one.example.test', RequestedValidationConfiguration: { ValidationMethod: 'HTTP' } },
      ],
      NextToken: 'next/+=',
    }),
  );
  const validated = within(await section('Domain validations'));
  expect(await validated.findByRole('rowheader', { name: 'one.example.test' })).toBeInTheDocument();
  await expectRedirects();

  await turnPage('Next');
  await waitForValidations('No domain validations on this page.');
  await expectRedirects();

  await turnPage('Previous');
  await waitFor(() => expect(validationState()).toHaveTextContent('Could not load domain validations.'));
  await expectRedirects();
  expect(inputs(validations)).toStrictEqual([
    { CertificateArn: ARN, MaxItems: 10 },
    { CertificateArn: ARN, MaxItems: 10, NextToken: 'next/+=' },
    { CertificateArn: ARN, MaxItems: 10 },
  ]);
  expect(await copied('redirect to for two.example.test')).toBe('http://validate.test/two.example.test.txt');
  expect(engine.requests.some(({ url }) => url.includes('.example.test'))).toBe(false);
});

it('reads the body and chain only on View certificate, and drops them on Hide and Refresh', async () => {
  const certificate = '-----BEGIN CERTIFICATE-----\nbody\n-----END CERTIFICATE-----\n';
  const chain = '-----BEGIN CERTIFICATE-----\nchain\n-----END CERTIFICATE-----\n';
  body.mockResolvedValue({ Certificate: certificate, CertificateChain: chain });
  open();
  await section('Details');
  expect(body).not.toHaveBeenCalled();
  await view();
  expect(await screen.findByRole('textbox', { name: 'Certificate body' })).toHaveValue(certificate);
  expect(screen.getByRole('textbox', { name: 'Certificate chain' })).toHaveValue(chain);
  expect(inputs(body)).toStrictEqual([{ CertificateArn: ARN }]);
  expect(await copied('certificate chain')).toBe(chain);

  fireEvent.click(screen.getByRole('button', { name: 'Hide certificate' }));
  expect(screen.queryByRole('textbox', { name: 'Certificate body' })).not.toBeInTheDocument();
  await view();
  await screen.findByRole('textbox', { name: 'Certificate body' });
  expect(body).toHaveBeenCalledTimes(2);

  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  await waitFor(() => expect(describeRequest).toHaveBeenCalledTimes(2));
  await section('Details');
  expect(screen.queryByRole('textbox', { name: 'Certificate body' })).not.toBeInTheDocument();
  expect(body).toHaveBeenCalledTimes(2);
});

it('leaves the other sections usable when the body is refused and the tags fail', async () => {
  body.mockRejectedValue(refusal(400, 'RequestInProgressException', 'Not yet issued'));
  tags.mockRejectedValue(refusal(400, 'ValidationException', 'Tags refused'));
  open();
  await view();
  expect(await within(await section('Certificate content')).findByRole('alert')).toHaveTextContent(
    'RequestInProgressException: Not yet issued',
  );
  const tagsFailure = await waitFor(() =>
    within(present(tagsTable().findEmptySlot(), 'empty tags').getElement()).getByRole('alert'),
  );
  expect(tagsFailure).toHaveTextContent('Tags refused');
  expect(await pairsOf('Details')).toMatchObject({ ARN });
  await waitForValidations('No domain validations returned.');
});

it('keeps every late answer of one certificate out of the next', async () => {
  const late = [describeRequest, validations, tags, body].map((request) => {
    const answer = hold();
    request.mockReturnValueOnce(answer.promise);
    return answer;
  });
  const { router } = open();
  await view();
  await waitFor(() => expect(body).toHaveBeenCalledTimes(1));
  describeRequest.mockResolvedValue(described({ DomainName: 'other.example.test' }, OTHER));
  await act(() => router.navigate(certificatePath(OTHER)));
  await waitFor(async () => expect(await pairsOf('Details')).toMatchObject({ ARN: OTHER }));
  const answers = [
    described({ DomainName: 'late.example.test' }),
    { DomainValidationSummaryList: [{ DomainName: 'late.example.test' }] },
    { Tags: [{ Key: 'late.example.test' }] },
    { Certificate: 'late.example.test' },
  ];
  await act(() => late.forEach(({ resolve }, index) => resolve(answers[index])));
  for (const request of [describeRequest, validations, tags, body]) {
    expect(request.mock.calls[0]?.[1].aborted).toBe(true);
  }
  expect(page().getElement()).not.toHaveTextContent('late.example.test');
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  expect(body).toHaveBeenCalledTimes(1);
});

it('says a missing certificate was not found and leads back to the list', async () => {
  describeRequest.mockRejectedValue(refusal(400, 'ResourceNotFoundException', 'Gone'));
  tags.mockRejectedValue(refusal(400, 'ResourceNotFoundException', 'Gone'));
  open();
  await waitFor(() =>
    expect(certificateArea()).toHaveTextContent('The local emulator could not find this certificate.'),
  );
  expect(screen.getByRole('link', { name: 'Go to Certificates' })).toHaveAttribute('href', CERTIFICATES_PATH);
  expect(screen.queryByRole('button', { name: 'View certificate' })).not.toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

function refusal(status: number, name: string, message: string) {
  return { name, message, $fault: 'client', $metadata: { httpStatusCode: status } };
}

/** Each read with the part of the page that shows its state, and what that part shows once the read recovers. */
const reads = [
  {
    operation: 'DescribeCertificate',
    request: describeRequest,
    resource: 'certificate',
    area: certificateArea,
    recovered: described({ DomainName: 'recovered.example.test' }),
    expectRecovered: async () => {
      expect(await pairsOf('Details')).toMatchObject({ 'Domain name': 'recovered.example.test' });
    },
  },
  {
    operation: 'ListCertificateDomainValidations',
    request: validations,
    resource: 'domain validations',
    area: () => present(containerOf('Domain validations'), 'domain validations').getElement(),
    recovered: { DomainValidationSummaryList: [{ DomainName: 'recovered.example.test' }] },
    expectRecovered: async () => {
      const validated = within(await section('Domain validations'));
      expect(await validated.findByRole('rowheader', { name: 'recovered.example.test' })).toBeInTheDocument();
    },
  },
  {
    operation: 'ListTagsForCertificate',
    request: tags,
    resource: 'tags',
    area: () => present(tagsTable().findEmptySlot(), 'empty tags').getElement(),
    recovered: { Tags: [{ Key: 'recovered' }] },
    expectRecovered: () => waitFor(() => expect(tagRows()).toEqual([['recovered', '-']])),
  },
  {
    operation: 'GetCertificate',
    request: body,
    resource: 'certificate content',
    area: () => present(containerOf('Certificate content'), 'certificate content').getElement(),
    recovered: { Certificate: 'recovered' },
    expectRecovered: async () => {
      expect(await screen.findByRole('textbox', { name: 'Certificate body' })).toHaveValue('recovered');
    },
  },
];

describe.each(reads)('$operation', ({ operation, request, resource, area, recovered, expectRecovered }) => {
  async function openRead() {
    open();
    if (request === body) await view();
  }

  it.each<[string, unknown, readonly [string, ...string[]]]>([
    ['access denied', refusal(403, 'AccessDeniedException', 'Denied locally'), ['Access denied', 'Denied locally']],
    [
      'refused',
      refusal(400, 'ValidationException', 'Input refused'),
      [`Could not load ${resource}.`, 'ValidationException: Input refused'],
    ],
    [
      'engine unavailable',
      new TypeError('network error'),
      ['The EmuForge engine did not answer.', 'Reconnect to the engine and retry.'],
    ],
    [
      'emulator unavailable',
      refusal(503, 'EmulatorUnavailable', 'No emulator'),
      ['The emulator did not answer.', 'Start the local emulator and retry.'],
    ],
  ])('shows %s in its section and reads only that section again on Retry', async (_kind, error, texts) => {
    request.mockRejectedValueOnce(error);
    await openRead();
    const alert = await waitFor(() => within(area()).getByRole('alert'));
    expect(createWrapper(alert).findStatusIndicator()?.getElement()).toHaveTextContent(texts[0]);
    for (const text of texts) expect(alert).toHaveTextContent(text);
    const others = reads.map((read) => read.request).filter((other) => other !== request && other !== body);
    await waitFor(() => others.forEach((other) => expect(other).toHaveBeenCalledTimes(1)));

    request.mockResolvedValueOnce(recovered);
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    await expectRecovered();
    expect(request).toHaveBeenCalledTimes(2);
    for (const other of others) expect(other).toHaveBeenCalledTimes(1);
  });

  it('names the operation the emulator does not implement', async () => {
    request.mockRejectedValue(refusal(501, 'NotImplemented', 'Unavailable'));
    await openRead();
    await waitFor(() =>
      expect(createWrapper(area()).findStatusIndicator()?.getElement().textContent).toBe(
        'Not implemented by the emulator',
      ),
    );
    expect(area()).toHaveTextContent(`501 Not Implemented for ${operation}`);
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    if (request === body) {
      const button = screen.getByRole('button', { name: 'View certificate' });
      expect(button).toHaveAccessibleDescription('GetCertificate is not implemented by the emulator.');
    }
  });
});
