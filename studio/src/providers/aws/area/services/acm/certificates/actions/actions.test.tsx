import { ACMClient, RevocationReason } from '@aws-sdk/client-acm';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { preloadArea } from '../../../../../../../test/area-preload';
import { connectedTo, FakeEngine, present, renderApp } from '../../../../../../../test/home-test-kit';
import { certificatePath, CERTIFICATES_PATH } from '../../paths';
import { PASSPHRASE_WITHHELD } from './api';

await preloadArea(() => import('../../../../index'));

const ARN = 'arn:aws:acm:us-east-1:000000000000:certificate/kept/%2F one';
const ID = 'kept/%2F one';

type Request = (input: unknown, signal: AbortSignal) => Promise<unknown>;
const requests = {
  DescribeCertificate: vi.fn<Request>(),
  ListCertificateDomainValidations: vi.fn<Request>(),
  ListTagsForCertificate: vi.fn<Request>(),
  ListCertificates: vi.fn<Request>(),
  UpdateCertificateOptions: vi.fn<Request>(),
  ResendValidationEmail: vi.fn<Request>(),
  ExportCertificate: vi.fn<Request>(),
  RenewCertificate: vi.fn<Request>(),
  RevokeCertificate: vi.fn<Request>(),
  DeleteCertificate: vi.fn<Request>(),
};
const {
  DescribeCertificate: describeRequest,
  ListCertificateDomainValidations: validations,
  ListCertificates: list,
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
  for (const [operation, request] of Object.entries(requests)) {
    request.mockReset().mockRejectedValue(new Error(`Unexpected ${operation}`));
  }
  describeRequest.mockResolvedValue(described());
  validations.mockResolvedValue({ DomainValidationSummaryList: [] });
  requests.ListTagsForCertificate.mockResolvedValue({ Tags: [] });
  list.mockResolvedValue({ CertificateSummaryList: [] });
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

const PRIVATE = { Type: 'PRIVATE', Options: { Export: 'DISABLED' } };
const EXPORTABLE = { Type: 'AMAZON_ISSUED', Options: { Export: 'ENABLED' } };

function described(overrides: object = PRIVATE) {
  return {
    Certificate: { CertificateArn: ARN, DomainName: 'kept.example.test', Status: 'ISSUED', ...overrides },
  };
}

function email(DomainName: string, ValidationDomain = DomainName) {
  return { DomainName, ValidationDomain, ValidationMethod: 'EMAIL', ValidationStatus: 'PENDING_VALIDATION' };
}

function pendingEmail(...DomainValidationOptions: object[]) {
  return described({ Status: 'PENDING_VALIDATION', Type: 'AMAZON_ISSUED', DomainValidationOptions });
}

function refusal(status: number, name: string, message: string) {
  return { name, message, $fault: 'client', $metadata: { httpStatusCode: status } };
}

function hold() {
  let resolve!: (value: unknown) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<unknown>((settle, fail) => {
    resolve = settle;
    reject = fail;
  });
  return { promise, resolve, reject };
}

const bytes = (text: string) => Uint8Array.from(new TextEncoder().encode(text));
const inputs = (request: typeof list) => request.mock.calls.map(([input]) => input);
const flash = () => present(createWrapper().findFlashbar()?.findItems()[0], 'flash').getElement();
const menu = () =>
  present(
    createWrapper()
      .findAllButtonDropdowns()
      .find((each) => each.findTriggerButton()?.getElement().textContent === 'Actions'),
    'Actions menu',
  );
const trigger = () => screen.getByRole('button', { name: 'Actions' });

async function openPage() {
  const app = renderApp(certificatePath(ARN));
  await screen.findByRole('heading', { name: 'Details' });
  return app;
}

async function dialog() {
  await screen.findByRole('dialog');
  return present(createWrapper().findModal(), 'dialog');
}

/** Open an action's dialog from the page, as the pointer does. */
async function choose(id: string) {
  menu().openDropdown();
  present(menu().findItemById(id), `${id} item`).click();
  return dialog();
}

async function field(label: string) {
  const modal = await dialog();
  return waitFor(() =>
    present(
      modal
        .findContent()
        .findAllFormFields()
        .find((each) => each.findLabel()?.getElement().textContent === label),
      `${label} field`,
    ),
  );
}

async function pick(label: string, value: string) {
  const select = present((await field(label)).findControl()?.findSelect(), `${label} select`);
  select.openDropdown();
  select.selectOptionByValue(value);
}

/** The options of a select as value and description, and the value chosen. */
async function choices(label: string) {
  const select = present((await field(label)).findControl()?.findSelect(), `${label} select`);
  select.openDropdown();
  const shown = select
    .findDropdown()
    .findOptions()
    .map((option) => ({
      label: option.findLabel().getElement().textContent,
      description: option.findDescription()?.getElement().textContent,
    }));
  select.closeDropdown();
  return { shown, chosen: select.findTrigger().getElement().textContent };
}

async function type(label: string, value: string) {
  present((await field(label)).findControl()?.findInput(), `${label} input`).setInputValue(value);
}

const confirm = (word: string) => type(`To confirm, type “${word}” in the field.`, word);

async function button(name: string | RegExp) {
  return within((await dialog()).getElement()).findByRole('button', { name });
}

async function press(name: string | RegExp) {
  fireEvent.click(await button(name));
}

const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

/** Every write, each filled up to its submission. */
const writes = [
  {
    id: 'options',
    text: 'Edit certificate options',
    operation: 'UpdateCertificateOptions',
    submit: 'Save options',
    failed: 'Could not update certificate options.',
    receipt: 'Certificate options updated.',
    certificate: described({
      Type: 'PRIVATE',
      Options: { CertificateTransparencyLoggingPreference: 'ENABLED', Export: 'DISABLED' },
    }),
    answer: {},
    fill: () => pick('Certificate transparency logging', 'DISABLED'),
    kept: async () => (await choices('Certificate transparency logging')).chosen,
    value: 'DISABLED',
    input: { CertificateArn: ARN, Options: { CertificateTransparencyLoggingPreference: 'DISABLED' } },
  },
  {
    id: 'resend',
    text: 'Resend validation email',
    operation: 'ResendValidationEmail',
    submit: 'Resend email',
    failed: 'Could not request the validation email.',
    receipt: 'Validation email requested.',
    certificate: pendingEmail(email('www.example.test')),
    answer: {},
    fill: () => pick('Validation domain', 'example.test'),
    kept: async () => (await choices('Validation domain')).chosen,
    value: 'example.test',
    input: { CertificateArn: ARN, Domain: 'www.example.test', ValidationDomain: 'example.test' },
  },
  {
    id: 'export',
    text: 'Export certificate',
    operation: 'ExportCertificate',
    submit: 'Export',
    failed: 'Could not export certificate.',
    receipt: 'Certificate exported.',
    certificate: described(),
    answer: { Certificate: 'the body', CertificateChain: 'the chain', PrivateKey: 'the key' },
    fill: () => type('Passphrase', 'four'),
    kept: async () => passphrase(await field('Passphrase')).value,
    value: 'four',
    input: { CertificateArn: ARN, Passphrase: bytes('four') },
  },
  {
    id: 'renew',
    text: 'Renew certificate',
    operation: 'RenewCertificate',
    submit: 'Request renewal',
    failed: 'Could not request the renewal.',
    receipt: 'Renewal requested.',
    certificate: described(),
    answer: {},
    fill: () => screen.findByText('Export the private certificate before requesting renewal.'),
    kept: () => Promise.resolve(''),
    value: '',
    input: { CertificateArn: ARN },
  },
  {
    id: 'revoke',
    text: 'Revoke certificate',
    operation: 'RevokeCertificate',
    submit: 'Revoke',
    failed: 'Could not revoke certificate.',
    receipt: `Certificate ${ARN} revoked.`,
    certificate: described(),
    answer: { CertificateArn: ARN },
    fill: async () => {
      await pick('Revocation reason', 'KEY_COMPROMISE');
      await confirm('revoke');
    },
    kept: async () => (await choices('Revocation reason')).chosen,
    value: 'KEY_COMPROMISE',
    input: { CertificateArn: ARN, RevocationReason: 'KEY_COMPROMISE' },
  },
  {
    id: 'delete',
    text: 'Delete certificate',
    operation: 'DeleteCertificate',
    submit: 'Delete',
    failed: 'Could not delete certificate.',
    receipt: `Certificate ${ARN} deleted.`,
    certificate: described(),
    answer: {},
    fill: () => confirm('delete'),
    kept: () => Promise.resolve(''),
    value: '',
    input: { CertificateArn: ARN },
  },
] as const;
type Write = (typeof writes)[number];
const write = (id: Write['id']) =>
  present(
    writes.find((each) => each.id === id),
    id,
  );

function passphrase(control: Awaited<ReturnType<typeof field>>) {
  return present(control.findControl()?.findInput(), 'passphrase').findNativeInput().getElement() as HTMLInputElement;
}

/** The page with a write filled in, ready to be sent. */
async function prepare({ id, certificate, fill }: Write) {
  describeRequest.mockResolvedValue(certificate);
  const app = await openPage();
  await choose(id);
  await fill();
  return app;
}

const IMPORTED = 'Not for an imported certificate.';
const ISSUED_ONLY = 'Only for an issued certificate.';
const PENDING_ONLY = 'Only for a certificate pending validation.';
const PRIVATE_ONLY = 'Only for a private certificate.';
const NO_EMAIL = 'No domain of this certificate is validated by email.';
const NO_EXPORT = 'Export was not enabled when this certificate was requested, and cannot be changed later.';

it.each<[string, object, Partial<Record<Write['id'], string>>]>([
  ['issued public, export enabled', EXPORTABLE, { resend: PENDING_ONLY, renew: PRIVATE_ONLY }],
  [
    'issued public, export disabled',
    { Type: 'AMAZON_ISSUED', Options: { Export: 'DISABLED' } },
    { resend: PENDING_ONLY, renew: PRIVATE_ONLY, export: NO_EXPORT, revoke: NO_EXPORT },
  ],
  ['issued private, export disabled', PRIVATE, { resend: PENDING_ONLY }],
  [
    'imported',
    { Type: 'IMPORTED' },
    { options: IMPORTED, resend: PENDING_ONLY, export: IMPORTED, renew: IMPORTED, revoke: IMPORTED },
  ],
  [
    'pending email',
    { Status: 'PENDING_VALIDATION', DomainValidationOptions: [email('a.example.test')] },
    { options: ISSUED_ONLY, export: ISSUED_ONLY, renew: ISSUED_ONLY, revoke: ISSUED_ONLY },
  ],
  [
    'pending DNS',
    {
      Status: 'PENDING_VALIDATION',
      DomainValidationOptions: [{ DomainName: 'a.example.test', ValidationMethod: 'DNS' }],
    },
    { options: ISSUED_ONLY, resend: NO_EMAIL, export: ISSUED_ONLY, renew: ISSUED_ONLY, revoke: ISSUED_ONLY },
  ],
  ...['FAILED', 'REVOKED'].map((Status): [string, object, Partial<Record<Write['id'], string>>] => [
    Status,
    { ...PRIVATE, Status },
    { options: ISSUED_ONLY, resend: PENDING_ONLY, export: ISSUED_ONLY, renew: ISSUED_ONLY, revoke: ISSUED_ONLY },
  ]),
  ['of unknown status and type', { Status: undefined, DomainValidationOptions: [email('a.example.test')] }, {}],
])('offers the actions that apply to a certificate %s and says why others do not', async (_, overrides, reasons) => {
  describeRequest.mockResolvedValue(described(overrides));
  await openPage();
  menu().openDropdown();
  for (const { id, text } of writes) {
    const item = present(menu().findItemById(id), text).getElement();
    expect(item).toHaveTextContent(text);
    const reason = reasons[id];
    const target = within(item).getByRole('menuitem');
    if (reason === undefined) {
      expect(target).not.toHaveAttribute('aria-disabled', 'true');
    } else {
      expect(target).toHaveAttribute('aria-disabled', 'true');
      expect(target).toHaveAccessibleDescription(reason);
    }
  }
});

it('leaves an uncertain export to the emulator and shows its refusal', async () => {
  describeRequest.mockResolvedValue(described({ Type: 'AMAZON_ISSUED' }));
  requests.ExportCertificate.mockRejectedValue(refusal(400, 'ValidationException', 'Not an export enabled one'));
  await openPage();
  await choose('export');
  await type('Passphrase', 'four');
  await press('Export');
  expect(await within((await dialog()).getElement()).findByText('Could not export certificate.')).toBeInTheDocument();
  expect((await dialog()).getElement()).toHaveTextContent('ValidationException: Not an export enabled one');
});

it('judges an action by the certificate as it is when the dialog opens', async () => {
  await openPage();
  describeRequest.mockResolvedValue(described({ ...PRIVATE, Status: 'REVOKED' }));
  const modal = await choose('revoke');
  await waitFor(() => expect(modal.findContent().getElement()).toHaveTextContent(ISSUED_ONLY));
  expect(await button('Revoke')).toBeDisabled();
  expect(modal.findContent().findSelect()).toBeNull();
});

describe('certificate options', () => {
  const LOGGING = 'Certificate transparency logging';
  const METHOD = 'Stored validation method';
  const held = (Options: object) =>
    described({
      Type: 'AMAZON_ISSUED',
      Options,
      DomainValidationOptions: [
        { DomainName: 'a.example.test', ValidationMethod: 'DNS' },
        { DomainName: 'b.example.test', ValidationMethod: 'HTTP' },
      ],
    });

  it('starts from a fresh read, telling an unset method from the methods in use', async () => {
    describeRequest.mockResolvedValue(
      held({ CertificateTransparencyLoggingPreference: 'ENABLED', Export: 'DISABLED' }),
    );
    await openPage();
    describeRequest.mockResolvedValue(
      held({ CertificateTransparencyLoggingPreference: 'DISABLED', Export: 'DISABLED' }),
    );
    const modal = await choose('options');
    expect((await choices(LOGGING)).chosen).toContain('DISABLED');
    expect(await choices(METHOD)).toEqual({
      chosen: 'Not set',
      shown: [
        { label: 'Not set', description: 'Unchanged. Leaves the validation method out of the request.' },
        { label: 'EMAIL', description: 'Send EMAIL as the validation method.' },
        { label: 'DNS', description: 'Send DNS as the validation method.' },
        { label: 'HTTP', description: 'Send HTTP as the validation method.' },
      ],
    });
    const methods = await field('Methods the domains use now');
    expect(methods.getElement()).toHaveTextContent('a.example.testDNSb.example.testHTTP');
    expect(modal.findContent().getElement()).toHaveTextContent('It cannot be changed.');
  });

  it.each([
    ['logging only', { [LOGGING]: 'DISABLED' }, { CertificateTransparencyLoggingPreference: 'DISABLED' }],
    ['the method only', { [METHOD]: 'HTTP' }, { ValidationMethod: 'HTTP' }],
    [
      'both',
      { [LOGGING]: 'DISABLED', [METHOD]: 'EMAIL' },
      { CertificateTransparencyLoggingPreference: 'DISABLED', ValidationMethod: 'EMAIL' },
    ],
  ])('sends %s when only that changed, and never export', async (_, picks, Options) => {
    describeRequest.mockResolvedValue(
      held({ CertificateTransparencyLoggingPreference: 'ENABLED', ValidationMethod: 'DNS', Export: 'ENABLED' }),
    );
    requests.UpdateCertificateOptions.mockResolvedValue({});
    await openPage();
    await choose('options');
    for (const [label, value] of Object.entries(picks)) await pick(label, value);
    await press('Save options');
    await screen.findByText('Certificate options updated.');
    expect(inputs(requests.UpdateCertificateOptions)).toStrictEqual([{ CertificateArn: ARN, Options }]);
  });

  it('has nothing to save once the starting values are back', async () => {
    describeRequest.mockResolvedValue(held({ CertificateTransparencyLoggingPreference: 'ENABLED' }));
    await openPage();
    await choose('options');
    for (const [label, change, start] of [
      [LOGGING, 'DISABLED', 'ENABLED'],
      [METHOD, 'DNS', ''],
    ] as const) {
      await pick(label, change);
      expect(await button(/^Save options/)).not.toHaveAttribute('aria-disabled', 'true');
      await pick(label, start);
      expect(await button(/^Save options/)).toHaveAttribute('aria-disabled', 'true');
    }
    await press(/^Save options/);
    expect(requests.UpdateCertificateOptions).not.toHaveBeenCalled();
  });
});

describe('the validation email', () => {
  const NAME = 'Domain name';
  const DOMAIN = 'Validation domain';

  it('describes each name, preselects its parent and offers the requested name again', async () => {
    describeRequest.mockResolvedValue(
      pendingEmail(email('www.a.example.test', 'example.test'), email('*.b.example.test', 'b.example.test'), {
        DomainName: 'dns.example.test',
        ValidationMethod: 'DNS',
      }),
    );
    requests.ResendValidationEmail.mockResolvedValue({});
    await openPage();
    await choose('resend');
    expect((await choices(NAME)).shown).toEqual([
      { label: 'www.a.example.test', description: 'PENDING_VALIDATION · Validation domain example.test' },
      { label: '*.b.example.test', description: 'PENDING_VALIDATION · Validation domain b.example.test' },
    ]);
    await press('Resend email');
    expect((await field(NAME)).findError()?.getElement()).toHaveTextContent('Choose a domain name.');
    expect(requests.ResendValidationEmail).not.toHaveBeenCalled();

    await pick(NAME, 'www.a.example.test');
    expect(await choices(DOMAIN)).toEqual({
      chosen: 'example.test',
      shown: [
        { label: 'www.a.example.test', description: 'The name itself.' },
        { label: 'a.example.test', description: 'A parent domain of www.a.example.test.' },
        {
          label: 'example.test',
          description: 'A parent domain of www.a.example.test. The current validation domain.',
        },
      ],
    });
    await pick(DOMAIN, 'www.a.example.test');
    await press('Resend email');
    await screen.findByText('Validation email requested.');
    expect(inputs(requests.ResendValidationEmail)).toStrictEqual([
      { CertificateArn: ARN, Domain: 'www.a.example.test', ValidationDomain: 'www.a.example.test' },
    ]);
  });

  it('narrows the destinations with the name, keeping, clearing and restoring the choice', async () => {
    describeRequest.mockResolvedValue(
      pendingEmail(email('one.example.test'), email('two.example.test'), email('three.other.test')),
    );
    await openPage();
    await choose('resend');
    const labels = async () => (await choices(DOMAIN)).shown.map(({ label }) => label);
    await pick(NAME, 'one.example.test');
    await pick(DOMAIN, 'example.test');

    await pick(NAME, 'two.example.test');
    expect(await labels()).toEqual(['two.example.test', 'example.test']);
    expect((await choices(DOMAIN)).chosen).toBe('example.test');

    await pick(NAME, 'three.other.test');
    expect(await labels()).toEqual(['three.other.test', 'other.test']);
    expect((await choices(DOMAIN)).chosen).toBe('Choose a validation domain');
    const reason = 'Choose a validation domain for three.other.test.';
    expect((await field(DOMAIN)).findError()?.getElement()).toHaveTextContent(reason);
    await press('Resend email');
    expect(requests.ResendValidationEmail).not.toHaveBeenCalled();

    await pick(NAME, 'one.example.test');
    expect((await choices(DOMAIN)).chosen).toBe('example.test');
    expect((await field(DOMAIN)).findError()).toBeNull();
  });

  it('claims no delivery after a refusal', async () => {
    const resend = write('resend');
    requests.ResendValidationEmail.mockRejectedValue(refusal(400, 'InvalidStateException', 'Still in progress'));
    await prepare(resend);
    await press(resend.submit);
    await screen.findByText(resend.failed);
    expect(screen.queryByText(resend.receipt)).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/\bsent\b|delivered/i);
  });
});

describe('export', () => {
  it('counts the bytes of the passphrase and sends exactly them', async () => {
    requests.ExportCertificate.mockResolvedValue(write('export').answer);
    await openPage();
    await choose('export');
    const control = await field('Passphrase');
    expect(control.findConstraint()?.getElement()).toHaveTextContent('Use at least 4 bytes for the passphrase.');
    expect(passphrase(control)).toHaveAttribute('type', 'password');
    await type('Passphrase', 'é1');
    await press('Export');
    expect((await field('Passphrase')).findError()?.getElement()).toHaveTextContent('shorter than 4 bytes');
    expect(passphrase(await field('Passphrase'))).toHaveFocus();
    expect(requests.ExportCertificate).not.toHaveBeenCalled();

    await type('Passphrase', 'éé');
    await press('Export');
    await screen.findByRole('group', { name: 'Exported certificate' });
    expect(inputs(requests.ExportCertificate)).toStrictEqual([{ CertificateArn: ARN, Passphrase: bytes('éé') }]);
  });

  async function exported() {
    const target = write('export');
    requests.ExportCertificate.mockResolvedValue(target.answer);
    const app = await prepare(target);
    expect(requests.ExportCertificate).not.toHaveBeenCalled();
    await press(target.submit);
    const result = await screen.findByRole('group', { name: 'Exported certificate' });
    expect(within(result).getByRole('textbox', { name: 'Certificate body' })).toHaveValue('the body');
    expect(within(result).getByRole('textbox', { name: 'Certificate chain' })).toHaveValue('the chain');
    expect(within(result).getByRole('textbox', { name: 'Encrypted private key' })).toHaveValue('the key');
    const modal = (await dialog()).getElement();
    await waitFor(() => expect(modal).toContainElement(document.activeElement as HTMLElement));
    return app;
  }

  it('shows the bundle until it is closed, asks for a new passphrase next time and lists the new export state', async () => {
    const { router } = await exported();
    await press('Close');
    await closed();
    expect(screen.queryByDisplayValue('the key')).not.toBeInTheDocument();
    expect(screen.getByText('Certificate exported.')).toBeInTheDocument();
    await waitFor(() => expect(trigger()).toHaveFocus());
    await choose('export');
    expect(passphrase(await field('Passphrase'))).toHaveValue('');
    expect(requests.ExportCertificate).toHaveBeenCalledTimes(1);

    list.mockResolvedValue({ CertificateSummaryList: [{ CertificateArn: ARN, Exported: true }] });
    await act(() => router.navigate(CERTIFICATES_PATH));
    expect(await screen.findByRole('row', { name: new RegExp(`${ID}.* Yes`) })).toBeInTheDocument();
  });

  it('clears the bundle when the page changes', async () => {
    const { router } = await exported();
    await act(() => router.navigate(CERTIFICATES_PATH));
    await closed();
    await act(() => router.navigate(certificatePath(ARN)));
    await screen.findByRole('heading', { name: 'Details' });
    expect(screen.queryByDisplayValue('the key')).not.toBeInTheDocument();
    expect(requests.ExportCertificate).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['as written', 'pass phrase', 'pass phrase'],
    ['in Base64', 'pass phrase', btoa('pass phrase')],
  ])('withholds a refusal that gives the passphrase back %s', async (_, secret, echo) => {
    requests.ExportCertificate.mockRejectedValue(refusal(400, 'ValidationException', `Bad value ${echo}`));
    await openPage();
    await choose('export');
    await type('Passphrase', secret);
    await press('Export');
    expect(await screen.findByText(new RegExp(PASSPHRASE_WITHHELD))).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('Bad value');
  });
});

it('tells an accepted renewal and a refused one from a renewed certificate', async () => {
  const renew = write('renew');
  requests.RenewCertificate.mockRejectedValueOnce(
    refusal(400, 'ValidationException', 'Not exported'),
  ).mockResolvedValue({});
  await prepare(renew);
  await press(renew.submit);
  await screen.findByText(renew.failed);
  expect(screen.queryByText(renew.receipt)).not.toBeInTheDocument();
  await press(renew.submit);
  await screen.findByText(renew.receipt);
  expect(flash()).toHaveTextContent('Use Refresh to follow the renewal status.');
  expect(document.body).not.toHaveTextContent(/renewed/i);
});

describe('revoke and delete', () => {
  it('describes all eleven reasons, both spellings included, and asks for one', async () => {
    await openPage();
    await choose('revoke');
    const { shown } = await choices('Revocation reason');
    expect(shown.map(({ label }) => label).sort()).toEqual(Object.values(RevocationReason).sort());
    expect(shown.map(({ label }) => label)).toEqual(expect.arrayContaining(['SUPERCEDED', 'SUPERSEDED']));
    for (const { label, description } of shown) expect(description).toBe(`Send ${label} as the revocation reason.`);
    await confirm('revoke');
    await press('Revoke');
    expect((await field('Revocation reason')).findError()?.getElement()).toHaveTextContent('Choose a revocation');
    expect(requests.RevokeCertificate).not.toHaveBeenCalled();
  });

  it.each(['SUPERCEDED', 'SUPERSEDED'])('sends %s as chosen', async (reason) => {
    requests.RevokeCertificate.mockResolvedValue({ CertificateArn: ARN });
    await openPage();
    await choose('revoke');
    await pick('Revocation reason', reason);
    await confirm('revoke');
    await press('Revoke');
    await waitFor(() => expect(flash()).toHaveTextContent(`Certificate ${ARN} revoked.`));
    expect(inputs(requests.RevokeCertificate)).toStrictEqual([{ CertificateArn: ARN, RevocationReason: reason }]);
  });

  it.each([
    ['revoke', 'Revoke', `Revoke certificate ${ARN} in your local emulator? This cannot be undone.`],
    ['delete', 'Delete', `Delete certificate ${ARN} from your local emulator? This cannot be undone.`],
  ])('names the exact target and stays blocked until “%s” is typed', async (word, submit, question) => {
    await openPage();
    const modal = await choose(word);
    await waitFor(() => expect(modal.findContent().getElement()).toHaveTextContent(question));
    if (word === 'revoke') await pick('Revocation reason', 'UNSPECIFIED');
    for (const typed of ['', submit, `${word} `]) {
      await type(`To confirm, type “${word}” in the field.`, typed);
      expect(await button(submit)).toBeDisabled();
    }
    await confirm(word);
    expect(await button(submit)).toBeEnabled();
  });

  it('keeps the certificate open when the emulator refuses to delete one in use', async () => {
    const remove = write('delete');
    requests.DeleteCertificate.mockRejectedValue(refusal(400, 'ResourceInUseException', 'In use by a domain'));
    const { router } = await prepare(remove);
    await press(remove.submit);
    await screen.findByText(remove.failed);
    expect((await dialog()).getElement()).toHaveTextContent('ResourceInUseException: In use by a domain');
    await press('Cancel');
    await closed();
    expect(router.state.location.pathname).toBe(certificatePath(ARN));
    expect(screen.getByRole('heading', { name: 'Details' })).toBeInTheDocument();
    expect(list).not.toHaveBeenCalled();
  });
});

describe.each(['options', 'resend', 'export', 'renew', 'revoke'] as const)('opening %s', (id) => {
  it.each<[string, unknown, readonly string[]]>([
    ['a denial', refusal(403, 'AccessDeniedException', 'Denied'), ['Access denied', 'Denied']],
    [
      'a refusal',
      refusal(400, 'ValidationException', 'Refused'),
      ['Could not load certificate.', 'ValidationException: Refused'],
    ],
    [
      'a silent engine',
      new TypeError('network'),
      ['The EmuForge engine did not answer.', 'Reconnect to the engine and retry.'],
    ],
    [
      'a silent emulator',
      refusal(503, 'EmulatorUnavailable', 'Stopped'),
      ['The emulator did not answer.', 'Start the local emulator and retry.'],
    ],
  ])('shows %s with its way back and recovers on Retry', async (_, error, texts) => {
    const target = write(id);
    describeRequest.mockResolvedValue(target.certificate);
    await openPage();
    describeRequest.mockRejectedValueOnce(error);
    const modal = await choose(id);
    const alert = await within(modal.getElement()).findByRole('alert');
    for (const text of texts) expect(alert).toHaveTextContent(text);
    expect(await button(target.submit)).toBeDisabled();
    await press('Retry');
    await target.fill();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('names a read the emulator does not implement', async () => {
    const target = write(id);
    describeRequest.mockResolvedValue(target.certificate);
    await openPage();
    describeRequest.mockRejectedValue(refusal(501, 'NotImplemented', 'No'));
    const modal = await choose(id);
    await waitFor(() => expect(modal.getElement()).toHaveTextContent('Not implemented by the emulator'));
    expect(modal.getElement()).toHaveTextContent('501 Not Implemented for DescribeCertificate');
    expect(await button(target.submit)).toBeDisabled();
  });
});

describe.each(writes)('$text', (target) => {
  const { id, text, operation, submit, failed, receipt, answer, input, kept, value } = target;
  const request = requests[operation];

  it('is sent once while pending, keeping focus and claiming nothing', async () => {
    const held = hold();
    request.mockReturnValue(held.promise);
    await prepare(target);
    const send = await button(submit);
    send.focus();
    fireEvent.click(send);
    fireEvent.click(send);
    fireEvent.submit(present((await dialog()).getElement().querySelector('form'), 'form'));
    await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
    expect(send).toHaveFocus();
    expect(await kept()).toContain(value);
    fireEvent.click(await button('Cancel'));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(createWrapper().findFlashbar()?.findItems() ?? []).toHaveLength(0);
    await act(() => held.resolve(answer));
    await waitFor(() => expect(flash()).toHaveTextContent(receipt));
    expect(inputs(request)).toStrictEqual([input]);
  });

  it.each<[string, unknown, readonly string[]]>([
    ['a denial', refusal(403, 'AccessDeniedException', 'Not allowed'), ['Access denied', 'Not allowed']],
    ['a refusal', refusal(400, 'ValidationException', 'Not now'), ['ValidationException: Not now']],
    ['a silent engine', new TypeError('network'), ['Reconnect to the engine and retry.']],
    ['a silent emulator', refusal(503, 'EmulatorUnavailable', 'Stopped'), ['Start the local emulator and retry.']],
  ])('shows %s, keeps what was entered and sends it again', async (_, error, texts) => {
    request.mockRejectedValueOnce(error).mockResolvedValue(answer);
    await prepare(target);
    await press(submit);
    await screen.findByText(failed);
    const modal = (await dialog()).getElement();
    for (const each of [operation, ...texts]) expect(modal).toHaveTextContent(each);
    await waitFor(() => expect(within(modal).getByRole('group', { name: new RegExp(failed) })).toHaveFocus());
    expect(await kept()).toContain(value);
    await press(submit);
    await waitFor(() => expect(flash()).toHaveTextContent(receipt));
    expect(inputs(request)).toStrictEqual([input, input]);
  });

  it('stays unavailable under its operation once the emulator answers 501', async () => {
    request.mockRejectedValue(refusal(501, 'NotImplemented', 'No'));
    await prepare(target);
    await press(submit);
    await screen.findByText(`The emulator answered 501 Not Implemented for ${operation}.`);
    const reason = `${operation} is not implemented by the emulator.`;
    expect(await button(new RegExp(`^${submit}`))).toHaveAccessibleDescription(reason);
    await press(new RegExp(`^${submit}`));
    expect(request).toHaveBeenCalledTimes(1);
    await press('Cancel');
    await closed();
    menu().openDropdown();
    const item = within(present(menu().findItemById(id), text).getElement()).getByRole('menuitem');
    expect(item).toHaveAttribute('aria-disabled', 'true');
    expect(item).toHaveAccessibleDescription(reason);
  });

  it.each(['Cancel', 'Escape'])('writes nothing on %s and gives focus back', async (way) => {
    await prepare(target);
    if (way === 'Cancel') {
      await press('Cancel');
    } else {
      const inside = await button('Cancel');
      inside.focus();
      fireEvent.keyDown(inside, { key: 'Escape', code: 'Escape', keyCode: 27 });
    }
    await closed();
    await waitFor(() => expect(trigger()).toHaveFocus());
    expect(request).not.toHaveBeenCalled();
  });
});

/** After a write the page reads the certificate and its validations again, in either order. */
describe.each(['certificate', 'validations'] as const)('with the %s answering first', (first) => {
  it.each([
    [
      'options',
      described({ Options: { CertificateTransparencyLoggingPreference: 'DISABLED' } }),
      { ActiveValidationConfiguration: { ValidationMethod: 'HTTP' } },
      ['DISABLED', 'HTTP'],
    ],
    [
      'resend',
      pendingEmail(email('www.example.test', 'example.test')),
      {
        RequestedValidationConfiguration: {
          ValidationMethod: 'EMAIL',
          ValidationChallenge: {
            EmailValidationChallenge: { ValidationDomain: 'reread.test', ValidationEmails: ['admin@reread.test'] },
          },
        },
      },
      ['PENDING_VALIDATION', 'admin@reread.test'],
    ],
    [
      'export',
      described({ RenewalEligibility: 'ELIGIBLE' }),
      { DomainName: 'reread.example.test' },
      ['ELIGIBLE', 'reread.example.test'],
    ],
    [
      'renew',
      described({ RenewalSummary: { RenewalStatus: 'PENDING_AUTO_RENEWAL', DomainValidationOptions: [] } }),
      { DomainName: 'reread.example.test' },
      ['PENDING_AUTO_RENEWAL', 'reread.example.test'],
    ],
    [
      'revoke',
      described({ ...PRIVATE, Status: 'REVOKED', RevocationReason: 'KEY_COMPROMISE' }),
      { DomainName: 'reread.example.test' },
      ['REVOKED', 'reread.example.test'],
    ],
  ] as const)('%s keeps its receipt and shows what was read again', async (id, certificate, validation, texts) => {
    const target = write(id);
    requests[target.operation].mockResolvedValue(target.answer);
    await prepare(target);
    const [detailRead, validationRead] = [hold(), hold()];
    describeRequest.mockReturnValueOnce(detailRead.promise);
    validations.mockReturnValueOnce(validationRead.promise);
    await press(target.submit);
    await waitFor(() => expect(flash()).toHaveTextContent(target.receipt));
    const answers = [
      () => detailRead.resolve(certificate),
      () => validationRead.resolve({ DomainValidationSummaryList: [validation] }),
    ];
    if (first === 'validations') answers.reverse();
    for (const answer of answers) {
      await act(() => answer());
      expect(flash()).toHaveTextContent(target.receipt);
      if (id === 'export') {
        expect(screen.getByRole('textbox', { name: 'Encrypted private key' })).toHaveValue('the key');
      }
    }
    if (id === 'export') await press('Close');
    await closed();
    await waitFor(() => expect(trigger()).toHaveFocus());
    for (const text of texts) expect((await screen.findAllByText(text)).length).toBeGreaterThan(0);
    if (id === 'revoke') {
      menu().openDropdown();
      const item = within(present(menu().findItemById('revoke'), 'item').getElement()).getByRole('menuitem');
      expect(item).toHaveAttribute('aria-disabled', 'true');
    }
  });
});

it.each(['the list first', 'a missing certificate first'])('keeps the deletion receipt with %s', async (order) => {
  const [reread, removal, listing] = [hold(), hold(), hold()];
  requests.DeleteCertificate.mockReturnValue(removal.promise);
  list.mockReturnValueOnce(listing.promise);
  const { router } = await openPage();
  describeRequest.mockReturnValueOnce(reread.promise);
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  await choose('delete');
  await confirm('delete');
  await press('Delete');
  const gone = () => reread.reject(refusal(400, 'ResourceNotFoundException', 'Gone'));
  if (order === 'a missing certificate first') {
    await act(gone);
    await screen.findByText('The local emulator could not find this certificate.');
  }
  await act(() => removal.resolve({}));
  await waitFor(() => expect(router.state.location.pathname).toBe(CERTIFICATES_PATH));
  await act(() => listing.resolve({ CertificateSummaryList: [{ CertificateArn: `${ARN}-other` }] }));
  await act(gone);
  expect(await screen.findByRole('rowheader', { name: `${ID}-other` })).toBeInTheDocument();
  expect(screen.queryByRole('rowheader', { name: ID })).not.toBeInTheDocument();
  expect(flash()).toHaveTextContent(`Certificate ${ARN} deleted.`);
});
