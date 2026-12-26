import { ACMClient } from '@aws-sdk/client-acm';
import { Route53Client } from '@aws-sdk/client-route-53';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { preloadArea } from '../../../../../../../test/area-preload';
import { connectedTo, FakeEngine, present, renderApp } from '../../../../../../../test/home-test-kit';
import { ACME_VALIDATIONS_PATH, acmeValidationPath, CREATE_ACME_VALIDATION_PATH } from '../../paths';
import { withParentEndpoint } from '../shared/parent-endpoint';

await preloadArea(() => import('../../../../index'));

const A = 'arn:aws:acm:us-east-1:000000000000:acme-endpoint/alpha';
const B = 'arn:aws:acm:us-east-1:000000000000:acme-endpoint/beta';
const ARN = `${A}/acme-domain-validation/first`;
const TOKEN = expect.stringMatching(/^\w{1,32}$/) as unknown;
const DOMAIN = 'app.example.test';
const SCOPE = { ExactDomain: 'ENABLED', Subdomains: 'DISABLED' };
const RECORD = { Name: '_token.app.example.test.', Type: 'CNAME', Value: '_value.acm-validations.aws.' };
const SCOPES = [
  ['Exact domain', 'ExactDomain', 'the exact domain scope'],
  ['Subdomains', 'Subdomains', 'the subdomains scope'],
  ['Wildcards', 'Wildcards', 'the wildcards scope'],
] as const;
const NO_ZONE = 'Leave the hosted zone out of the request.';

type Request = (input: unknown, signal: AbortSignal) => Promise<unknown>;
const requests = {
  ListAcmeEndpoints: vi.fn<Request>(),
  ListAcmeDomainValidations: vi.fn<Request>(),
  DescribeAcmeDomainValidation: vi.fn<Request>(),
  CreateAcmeDomainValidation: vi.fn<Request>(),
  UpdateAcmeDomainValidation: vi.fn<Request>(),
  ListTagsForResource: vi.fn<Request>(),
  ListHostedZones: vi.fn<Request>(),
};
const {
  ListAcmeEndpoints: endpoints,
  ListAcmeDomainValidations: list,
  DescribeAcmeDomainValidation: describeRequest,
  CreateAcmeDomainValidation: create,
  UpdateAcmeDomainValidation: update,
  ListTagsForResource: tags,
  ListHostedZones: zones,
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
  endpoints.mockResolvedValue({
    AcmeEndpoints: [A, B].map((AcmeEndpointArn) => ({ AcmeEndpointArn, Status: 'ACTIVE' })),
  });
  list.mockResolvedValue({ AcmeDomainValidations: [{ AcmeDomainValidationArn: ARN }] });
  describeRequest.mockResolvedValue(described());
  tags.mockResolvedValue({ Tags: [] });
  zones.mockResolvedValue({ HostedZones: [zone('ZONE1', 'one.test.'), zone('ZHELD', 'held.test.')] });
  for (const Client of [ACMClient, Route53Client]) {
    vi.spyOn(
      Client.prototype as unknown as {
        send: (command: { input: unknown }, options: { abortSignal: AbortSignal }) => Promise<unknown>;
      },
      'send',
    ).mockImplementation((command, { abortSignal }) => {
      const operation = command.constructor.name.replace(/Command$/, '') as keyof typeof requests;
      return requests[operation](command.input, abortSignal);
    });
  }
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function zone(id: string, Name: string, Config?: object) {
  return { Id: `/hostedzone/${id}`, Name, CallerReference: id, Config };
}

function described(dns: object = { DomainScope: SCOPE, HostedZoneId: 'ZHELD' }, overrides: object = {}) {
  return {
    AcmeDomainValidation: {
      AcmeDomainValidationArn: ARN,
      AcmeEndpointArn: A,
      DomainName: DOMAIN,
      PrevalidationType: 'DNS',
      PrevalidationDetails: { DnsPrevalidation: { ...dns, ResourceRecord: RECORD } },
      Status: 'VALID',
      ...overrides,
    },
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

const inputs = (request: typeof list) => request.mock.calls.map(([input]) => input);
const flash = () => present(createWrapper().findFlashbar()?.findItems()[0], 'flash').getElement();
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
const dialogButton = (name: string | RegExp) => within(screen.getByRole('dialog')).getByRole('button', { name });
const domain = () => screen.getByRole('textbox', { name: 'Domain name' });
const setText = (element: HTMLElement, value: string) => fireEvent.change(element, { target: { value } });
const endpointOf = (app: ReturnType<typeof renderApp>) =>
  new URLSearchParams(app.router.state.location.search).get('endpoint');

function field(label: string) {
  return present(
    createWrapper()
      .findAllFormFields()
      .find((each) => each.findLabel()?.getElement().textContent === label),
    label,
  );
}

const selectOf = (label: string) => present(field(label).findControl()?.findSelect(), `${label} choice`);
const scopeOf = (label: string) => selectOf(`${label} - optional`);
const outcome = (label: string) => field(`${label} - optional`).findConstraint()?.getElement().textContent;
const zoneSelect = () => selectOf('Hosted zone - optional');
const zoneOptions = () => zoneSelect().findDropdown().findOptions();

function chooseScope(label: string, value: string) {
  scopeOf(label).openDropdown();
  scopeOf(label).selectOptionByValue(value);
}

async function openZones() {
  zoneSelect().openDropdown();
  await waitFor(() => expect(zoneOptions().length).toBeGreaterThan(1));
}

async function chooseZone(id: string) {
  zoneSelect().openDropdown();
  await waitFor(() => expect(zoneSelect().findDropdown().findOptionByValue(id)).not.toBeNull());
  zoneSelect().selectOptionByValue(id);
}

function chooseNoZone() {
  zoneSelect().openDropdown();
  zoneSelect().selectOptionByValue('');
}

async function chooseEndpoint(arn: string) {
  selectOf('ACME endpoint').openDropdown();
  await waitFor(() => expect(selectOf('ACME endpoint').findDropdown().findOptionByValue(arn)).not.toBeNull());
  selectOf('ACME endpoint').selectOptionByValue(arn);
  await screen.findByText(/ACTIVE/);
}

function addTag(key: string, value: string) {
  press('Add tag');
  setText(present(screen.getAllByRole('textbox', { name: 'Key' }).at(-1), 'key'), key);
  setText(present(screen.getAllByRole('textbox', { name: 'Value - optional' }).at(-1), 'value'), value);
}

/** The create page, for the first endpoint unless told otherwise, with a domain entered unless it is left out. */
async function openCreate({ endpoint = A, name = DOMAIN }: { endpoint?: string; name?: string } = {}) {
  const app = renderApp(
    endpoint === '' ? CREATE_ACME_VALIDATION_PATH : withParentEndpoint(CREATE_ACME_VALIDATION_PATH, endpoint),
  );
  await screen.findByRole('heading', { name: 'Create domain validation', level: 1 });
  if (endpoint !== '') await screen.findByText(/ACTIVE/);
  if (name !== '') setText(domain(), name);
  return app;
}

const submitButton = () => screen.getByRole('button', { name: /^Creat(e|ing) domain validation/ });
const save = () => dialogButton(/^Sav(e|ing)/);

async function openEdit() {
  const app = renderApp(acmeValidationPath(ARN));
  await screen.findByRole('heading', { name: 'Details' });
  const opener = screen.getByRole('button', { name: 'Edit domain validation' });
  opener.focus();
  fireEvent.click(opener);
  await waitFor(() => expect(scopeOf('Wildcards')).toBeTruthy());
  return app;
}

/** Submit and wait for the refusal that keeps the page, so the next payload can be read from the same form. */
async function payload(request = create, submit = submitButton) {
  const count = request.mock.calls.length;
  request.mockRejectedValueOnce(refusal(400, 'ValidationException', `Kept ${String(count)}`));
  fireEvent.click(submit());
  await screen.findByText(new RegExp(`Kept ${String(count)}`));
  return inputs(request).at(-1) as Record<string, unknown>;
}

const created = (dns: object, rest: object = {}) => ({
  AcmeEndpointArn: A,
  DomainName: DOMAIN,
  PrevalidationOptions: { DnsPrevalidation: dns },
  IdempotencyToken: TOKEN,
  ...rest,
});

const updated = (dns: object) => ({
  AcmeDomainValidationArn: ARN,
  PrevalidationOptions: { DnsPrevalidation: dns },
});

describe('creating', () => {
  it('asks for the endpoint and the domain, then sends empty DNS settings alone', async () => {
    await openCreate({ endpoint: '', name: '' });
    expect(field('Domain name').findConstraint()?.getElement()).toHaveTextContent('Enter a lowercase domain name.');
    expect(field('Prevalidation').getElement()).toHaveTextContent('Use DNS prevalidation.');
    fireEvent.click(submitButton());
    expect(field('ACME endpoint').findError()?.getElement()).toHaveTextContent('Choose an ACME endpoint.');
    expect(field('Domain name').findError()?.getElement()).toHaveTextContent('Enter a domain name.');
    await waitFor(() => expect(selectOf('ACME endpoint').findTrigger().getElement()).toHaveFocus());
    await chooseEndpoint(A);
    fireEvent.click(submitButton());
    await waitFor(() => expect(domain()).toHaveFocus());
    expect(create).not.toHaveBeenCalled();
    setText(domain(), DOMAIN);
    expect(await payload()).toStrictEqual(created({}));
  });

  it('explains every scope choice and sends each one alone, or leaves it out again', async () => {
    await openCreate();
    for (const [label, member, words] of SCOPES) {
      const left = `Leave ${words} out of the request.`;
      expect(outcome(label)).toBe(left);
      scopeOf(label).openDropdown();
      expect(
        scopeOf(label)
          .findDropdown()
          .findOptions()
          .map((option) => option.findDescription()?.getElement().textContent),
      ).toEqual([left, `Send ENABLED as ${words}.`, `Send DISABLED as ${words}.`]);
      scopeOf(label).closeDropdown();
      for (const value of ['ENABLED', 'DISABLED']) {
        chooseScope(label, value);
        expect(outcome(label)).toBe(`Send ${value} as ${words}.`);
        expect(await payload()).toStrictEqual(created({ DomainScope: { [member]: value } }));
      }
      chooseScope(label, '');
      expect(outcome(label)).toBe(left);
    }
    expect(await payload()).toStrictEqual(created({}));
  });

  it('sends the bare ID of a chosen zone alone, or explains that it sends none', async () => {
    await openCreate();
    expect(zoneSelect().findTrigger().getElement()).toHaveTextContent(NO_ZONE);
    await chooseZone('ZONE1');
    expect(outcome('Hosted zone')).toContain('Send ZONE1 as the hosted zone. one.test. · Public hosted zone');
    expect(await payload()).toStrictEqual(created({ HostedZoneId: 'ZONE1' }));
    chooseNoZone();
    expect(zoneSelect().findTrigger().getElement()).toHaveTextContent(NO_ZONE);
    expect(await payload()).toStrictEqual(created({}));
  });

  it.each(['before', 'after'])('leads to the endpoint, whose choices answer %s the list', async (order) => {
    create.mockResolvedValue({ AcmeDomainValidationArn: ARN });
    const app = await openCreate();
    chooseScope('Exact domain', 'ENABLED');
    chooseScope('Wildcards', 'DISABLED');
    await chooseZone('ZHELD');
    addTag('team', 'dns');
    addTag('', '');
    addTag('alone', '');
    const [choices, listing] = [hold(), hold()];
    list.mockReturnValueOnce(listing.promise);
    fireEvent.click(submitButton());
    await waitFor(() => expect(flash()).toHaveTextContent(`ACME domain validation ${ARN} created.`));
    expect(app.router.state.location.pathname).toBe(ACME_VALIDATIONS_PATH);
    expect(endpointOf(app)).toBe(A);
    await waitFor(() => expect(list).toHaveBeenCalled());
    endpoints.mockReturnValueOnce(choices.promise);
    selectOf('ACME endpoint').openDropdown();
    const answers = [
      () => choices.resolve({ AcmeEndpoints: [{ AcmeEndpointArn: A }, { AcmeEndpointArn: B }] }),
      () => listing.resolve({ AcmeDomainValidations: [{ AcmeDomainValidationArn: ARN }] }),
    ];
    if (order === 'after') answers.reverse();
    for (const answer of answers) await act(() => answer());
    expect(await screen.findByRole('rowheader', { name: 'first' })).toBeInTheDocument();
    expect(within(flash()).getByRole('link', { name: ARN })).toHaveAttribute('href', acmeValidationPath(ARN));
    expect(within(flash()).getByRole('link', { name: 'View domain validation' })).toHaveAttribute(
      'href',
      acmeValidationPath(ARN),
    );
    expect(inputs(list)).toStrictEqual([{ AcmeEndpointArn: A, MaxResults: 10 }]);
    expect(inputs(create)).toStrictEqual([
      created(
        { DomainScope: { ExactDomain: 'ENABLED', Wildcards: 'DISABLED' }, HostedZoneId: 'ZHELD' },
        { Tags: [{ Key: 'team', Value: 'dns' }, { Key: 'alone' }] },
      ),
    ]);
  });

  it('keeps what was entered for another endpoint, which Cancel then returns to', async () => {
    const app = await openCreate({ name: '' });
    await chooseEndpoint(B);
    setText(domain(), DOMAIN);
    chooseScope('Subdomains', 'ENABLED');
    expect(await payload()).toMatchObject({ AcmeEndpointArn: B });
    await chooseEndpoint(A);
    expect(domain()).toHaveValue(DOMAIN);
    expect(await payload()).toStrictEqual(created({ DomainScope: { Subdomains: 'ENABLED' } }));
    await chooseEndpoint(B);
    press('Cancel');
    fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(app.router.state.location.pathname).toBe(ACME_VALIDATIONS_PATH));
    expect(endpointOf(app)).toBe(B);
  });

  it('sends a domain as typed and keeps it when the emulator refuses it', async () => {
    await openCreate({ name: 'my app.example.test' });
    expect(await payload()).toStrictEqual(created({}, { DomainName: 'my app.example.test' }));
    expect(domain()).toHaveValue('my app.example.test');
  });

  it('asks for a key missing from the tags', async () => {
    await openCreate();
    addTag('', 'value');
    fireEvent.click(submitButton());
    expect(await screen.findByText('Enter a key.')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Key' })).toHaveFocus());
    expect(create).not.toHaveBeenCalled();
  });

  it('keeps the token of an unchanged retry and takes a fresh one for another intent', async () => {
    await openCreate();
    const [first, again] = [await payload(), await payload()];
    chooseScope('Wildcards', 'ENABLED');
    const changed = await payload();
    await chooseEndpoint(B);
    const elsewhere = await payload();
    expect(again).toStrictEqual(first);
    expect(new Set([first, changed, elsewhere].map((sent) => sent.IdempotencyToken)).size).toBe(3);
  });

  it('leaves at once when nothing differs', async () => {
    const app = await openCreate();
    setText(domain(), '');
    chooseScope('Wildcards', 'ENABLED');
    chooseScope('Wildcards', '');
    await chooseZone('ZONE1');
    chooseNoZone();
    addTag('gone', '');
    press('Remove tag 1');
    await chooseEndpoint(B);
    await chooseEndpoint(A);
    press('Cancel');
    await waitFor(() => expect(app.router.state.location.pathname).toBe(ACME_VALIDATIONS_PATH));
    expect(endpointOf(app)).toBe(A);
    expect(create).not.toHaveBeenCalled();
  });

  it('asks before discarding, keeps what was entered or leaves without writing', async () => {
    const app = await openCreate();
    press('Cancel');
    await screen.findByText('Discard what you entered?');
    press('Keep editing');
    await waitFor(() => expect(screen.queryByText('Discard what you entered?')).not.toBeInTheDocument());
    expect(domain()).toHaveValue(DOMAIN);
    press('Cancel');
    fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(app.router.state.location.pathname).toBe(ACME_VALIDATIONS_PATH));
    expect(create).not.toHaveBeenCalled();
  });

  it('does not submit for an endpoint the emulator does not hold', async () => {
    renderApp(withParentEndpoint(CREATE_ACME_VALIDATION_PATH, `${A}-gone`));
    expect(await screen.findByText("Not in the emulator's list. Choose another ACME endpoint.")).toBeInTheDocument();
    setText(domain(), DOMAIN);
    fireEvent.click(submitButton());
    await waitFor(() => expect(selectOf('ACME endpoint').findTrigger().getElement()).toHaveFocus());
    expect(create).not.toHaveBeenCalled();
    await chooseEndpoint(A);
    expect(await payload()).toStrictEqual(created({}));
  });
});

describe('the hosted zones', () => {
  it('are offered by ID with their name, kind and comment, a page at a time', async () => {
    zones.mockImplementation((input) =>
      Promise.resolve(
        (input as { Marker?: string }).Marker === undefined
          ? {
              HostedZones: [zone('ZONE1', 'one.test.', { PrivateZone: true, Comment: 'For <tests>' })],
              IsTruncated: true,
              NextMarker: 'ZONE2',
            }
          : { HostedZones: [zone('ZONE2', 'two.test.', { PrivateZone: false })], IsTruncated: false },
      ),
    );
    await openCreate();
    expect(zones).not.toHaveBeenCalled();
    await openZones();
    fireEvent.click(await screen.findByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(zoneOptions()).toHaveLength(3));
    expect(
      zoneOptions().map((option) => [
        option.findLabel().getElement().textContent,
        option.findDescription()?.getElement().textContent,
      ]),
    ).toEqual([
      ['Omit', NO_ZONE],
      ['ZONE1', 'one.test. · Private hosted zone · For <tests>'],
      ['ZONE2', 'two.test. · Public hosted zone'],
    ]);
    expect(inputs(zones)).toStrictEqual([{ MaxItems: 100 }, { MaxItems: 100, Marker: 'ZONE2' }]);
  });

  it('are read again on each opening, and an empty list keeps the domain', async () => {
    await openCreate();
    await openZones();
    zoneSelect().closeDropdown();
    zones.mockResolvedValue({ HostedZones: [zone('ZONE1', 'one.test.', { Comment: 'Changed outside' })] });
    await openZones();
    await waitFor(() => expect(zoneOptions()[1]?.getElement()).toHaveTextContent('Changed outside'));
    zoneSelect().closeDropdown();
    zones.mockResolvedValue({ HostedZones: [] });
    zoneSelect().openDropdown();
    expect(await screen.findByText('No hosted zones to choose from.')).toBeInTheDocument();
    expect(domain()).toHaveValue(DOMAIN);
  });

  it.each<[string, unknown, readonly RegExp[]]>([
    ['a refusal', refusal(400, 'InvalidInput', 'Listing refused'), [/InvalidInput: Listing refused/]],
    ['a denial', refusal(403, 'AccessDeniedException', 'Not allowed'), [/Access denied.*Not allowed/]],
    ['a silent engine', new TypeError('network'), [/^Reconnect to the engine, then retry/]],
    [
      'a silent emulator',
      refusal(503, 'EmulatorUnavailable', 'Stopped'),
      [/The emulator did not answer/, /^Start the local emulator, then retry/],
    ],
    [
      'an unsupported listing',
      refusal(501, 'NotImplemented', 'No'),
      [/501 Not Implemented for ListHostedZones/, /^ListHostedZones is not implemented by the emulator\.$/],
    ],
  ])('say why they failed with %s and come back on Retry', async (_, failure, texts) => {
    await openCreate();
    zones.mockRejectedValue(failure);
    zoneSelect().openDropdown();
    for (const text of texts) expect(await screen.findByText(text)).toBeInTheDocument();
    zones.mockReset().mockResolvedValue({ HostedZones: [zone('ZONE1', 'one.test.')] });
    present(zoneSelect().findErrorRecoveryButton(), 'Retry').click();
    await waitFor(() => expect(zoneOptions()).toHaveLength(2));
    for (const text of texts) expect(screen.queryByText(text)).not.toBeInTheDocument();
    expect(domain()).toHaveValue(DOMAIN);
  });
});

describe('editing', () => {
  it('starts from a fresh read, tells disabled from omitted and explains each choice', async () => {
    renderApp(acmeValidationPath(ARN));
    await screen.findByRole('heading', { name: 'Details' });
    describeRequest.mockResolvedValue(described({ DomainScope: { Wildcards: 'DISABLED' } }));
    press('Edit domain validation');
    await waitFor(() => expect(outcome('Wildcards')).toBe('Send DISABLED as the wildcards scope.'));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('Saving starts validation again.');
    expect(dialog).toHaveTextContent('Use DNS prevalidation.');
    for (const [label, , words] of SCOPES) {
      scopeOf(label).openDropdown();
      expect(
        scopeOf(label)
          .findDropdown()
          .findOptions()
          .map((option) => option.findDescription()?.getElement().textContent),
      ).toEqual([`Leave ${words} out of the request.`, `Send ENABLED as ${words}.`, `Send DISABLED as ${words}.`]);
      scopeOf(label).closeDropdown();
    }
    expect(outcome('Exact domain')).toBe('Leave the exact domain scope out of the request.');
    expect(zoneSelect().findTrigger().getElement()).toHaveTextContent(NO_ZONE);
    expect(save()).toHaveAttribute('aria-disabled', 'true');
  });

  const all = { DomainScope: SCOPE, HostedZoneId: 'ZHELD' };
  const scope = (label: string, value: string) => () => Promise.resolve(chooseScope(label, value));
  const noZone = () => Promise.resolve(chooseNoZone());
  it.each<[string, object, readonly (() => Promise<void>)[], object]>([
    [
      'one member and keeps the rest',
      all,
      [scope('Subdomains', 'ENABLED')],
      { DomainScope: { ExactDomain: 'ENABLED', Subdomains: 'ENABLED' }, HostedZoneId: 'ZHELD' },
    ],
    [
      'an omitted member as disabled',
      all,
      [scope('Wildcards', 'DISABLED')],
      { DomainScope: { ...SCOPE, Wildcards: 'DISABLED' }, HostedZoneId: 'ZHELD' },
    ],
    [
      'a disabled member as omitted',
      all,
      [scope('Subdomains', '')],
      { DomainScope: { ExactDomain: 'ENABLED' }, HostedZoneId: 'ZHELD' },
    ],
    ['the zone and keeps the scope', all, [() => chooseZone('ZONE1')], { DomainScope: SCOPE, HostedZoneId: 'ZONE1' }],
    ['no zone', all, [noZone], { DomainScope: SCOPE }],
    ['no scope', all, [scope('Exact domain', ''), scope('Subdomains', '')], { HostedZoneId: 'ZHELD' }],
    ['neither scope nor zone', all, [scope('Exact domain', ''), scope('Subdomains', ''), noZone], {}],
    [
      'another zone and keeps an empty scope',
      { DomainScope: {}, HostedZoneId: 'ZHELD' },
      [() => chooseZone('ZONE1')],
      { DomainScope: {}, HostedZoneId: 'ZONE1' },
    ],
    [
      'an empty scope kept after a choice in it was taken back',
      { DomainScope: {}, HostedZoneId: 'ZHELD' },
      [scope('Wildcards', 'ENABLED'), scope('Wildcards', ''), noZone],
      { DomainScope: {} },
    ],
    ['a first zone without a scope', {}, [() => chooseZone('ZONE1')], { HostedZoneId: 'ZONE1' }],
  ])('sends %s in one complete replacement', async (_, held, steps, sent) => {
    describeRequest.mockResolvedValue(described(held));
    update.mockResolvedValue({});
    await openEdit();
    for (const step of steps) await step();
    describeRequest.mockResolvedValue(described(sent, { Status: 'VALIDATING' }));
    fireEvent.click(save());
    await closed();
    expect(inputs(update)).toStrictEqual([updated(sent)]);
    expect(await screen.findByText('VALIDATING')).toBeInTheDocument();
    expect(flash()).toHaveTextContent(`ACME domain validation ${ARN} updated.`);
  });

  it('has nothing to save once the starting values are back', async () => {
    await openEdit();
    chooseScope('Subdomains', 'ENABLED');
    await chooseZone('ZONE1');
    expect(save()).not.toHaveAttribute('aria-disabled', 'true');
    chooseScope('Subdomains', 'DISABLED');
    await chooseZone('ZHELD');
    expect(save()).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(save());
    expect(update).not.toHaveBeenCalled();
  });

  it('keeps a stored zone the emulator no longer lists, and says so', async () => {
    zones.mockResolvedValue({ HostedZones: [zone('ZONE1', 'one.test.')] });
    await openEdit();
    expect(zoneSelect().findTrigger().getElement()).toHaveTextContent('ZHELD');
    await openZones();
    zoneSelect().closeDropdown();
    expect(zoneSelect().findTrigger().getElement()).toHaveTextContent('ZHELD');
    expect(outcome('Hosted zone')).toBe("Send ZHELD as the hosted zone. Not in the emulator's list");
    chooseScope('Subdomains', 'ENABLED');
    expect(await payload(update, save)).toStrictEqual(
      updated({ DomainScope: { ExactDomain: 'ENABLED', Subdomains: 'ENABLED' }, HostedZoneId: 'ZHELD' }),
    );
  });

  it.each([
    ['a denial', refusal(403, 'AccessDeniedException', 'Denied locally'), 'Denied locally'],
    ['a refusal', refusal(400, 'ValidationException', 'Refused'), 'ValidationException: Refused'],
    ['a silent engine', new TypeError('network'), 'Reconnect to the engine and retry.'],
    ['a silent emulator', refusal(503, 'EmulatorUnavailable', 'Stopped'), 'Start the local emulator and retry.'],
  ])('shows %s of its read and recovers on Retry', async (_, failure, text) => {
    renderApp(acmeValidationPath(ARN));
    await screen.findByRole('heading', { name: 'Details' });
    describeRequest.mockRejectedValueOnce(failure);
    press('Edit domain validation');
    expect(await within(await screen.findByRole('dialog')).findByRole('alert')).toHaveTextContent(text);
    expect(save()).toBeDisabled();
    fireEvent.click(dialogButton('Retry'));
    await waitFor(() => expect(outcome('Exact domain')).toBe('Send ENABLED as the exact domain scope.'));
  });

  it.each([
    ['is gone', refusal(400, 'ResourceNotFoundException', 'Gone'), /could not find this ACME domain validation/],
    ['cannot be read', refusal(501, 'NotImplemented', 'No'), /501 Not Implemented for DescribeAcmeDomainValidation/],
  ])('says that the validation %s', async (_, failure, text) => {
    renderApp(acmeValidationPath(ARN));
    await screen.findByRole('heading', { name: 'Details' });
    describeRequest.mockRejectedValueOnce(failure);
    press('Edit domain validation');
    expect(await within(await screen.findByRole('dialog')).findByText(text)).toBeInTheDocument();
    expect(save()).toBeDisabled();
  });

  it.each(['the tags', 'the validation'])('keeps its receipt with %s read again first', async (first) => {
    update.mockResolvedValue({});
    await openEdit();
    chooseScope('Wildcards', 'ENABLED');
    const [validationRead, tagRead] = [hold(), hold()];
    describeRequest.mockReturnValueOnce(validationRead.promise);
    tags.mockReturnValueOnce(tagRead.promise);
    fireEvent.click(save());
    await closed();
    const answers = [
      () => validationRead.resolve(described({ DomainScope: { Wildcards: 'DISABLED' }, HostedZoneId: 'ZREREAD' })),
      () => tagRead.resolve({ Tags: [{ Key: 'reread' }] }),
    ];
    if (first === 'the tags') answers.reverse();
    for (const answer of answers) {
      await act(() => answer());
      expect(flash()).toHaveTextContent(`ACME domain validation ${ARN} updated.`);
    }
    expect(await screen.findByRole('rowheader', { name: 'reread' })).toBeInTheDocument();
    expect(await screen.findByText('ZREREAD')).toBeInTheDocument();
    expect(screen.queryByText('ZHELD')).not.toBeInTheDocument();
  });

  it.each(['Cancel', 'Escape'])('writes nothing on %s and gives focus back', async (way) => {
    await openEdit();
    chooseScope('Wildcards', 'ENABLED');
    const cancel = dialogButton('Cancel');
    cancel.focus();
    if (way === 'Cancel') fireEvent.click(cancel);
    else fireEvent.keyDown(cancel, { key: 'Escape', code: 'Escape', keyCode: 27 });
    await closed();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit domain validation' })).toHaveFocus());
    expect(update).not.toHaveBeenCalled();
  });
});

describe.each([
  {
    name: 'creation',
    request: create,
    operation: 'CreateAcmeDomainValidation',
    failed: 'Could not create domain validation.',
    receipt: `ACME domain validation ${ARN} created.`,
    fill: async () => {
      await openCreate();
      chooseScope('Wildcards', 'ENABLED');
    },
    submit: submitButton,
  },
  {
    name: 'edit',
    request: update,
    operation: 'UpdateAcmeDomainValidation',
    failed: 'Could not update domain validation.',
    receipt: `ACME domain validation ${ARN} updated.`,
    fill: async () => {
      await openEdit();
      chooseScope('Wildcards', 'ENABLED');
    },
    submit: save,
  },
])('a pending or refused $name', ({ name, request, operation, failed, receipt, fill, submit }) => {
  const kept = () => {
    expect(outcome('Wildcards')).toBe('Send ENABLED as the wildcards scope.');
    if (name === 'creation') expect(domain()).toHaveValue(DOMAIN);
  };

  it('is sent once, keeping focus and values and claiming nothing', async () => {
    const answer = hold();
    request.mockReturnValue(answer.promise);
    await fill();
    const button = submit();
    button.focus();
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
    expect(button).toHaveFocus();
    chooseScope('Wildcards', 'DISABLED');
    chooseNoZone();
    if (name === 'creation') setText(domain(), 'other.test');
    kept();
    expect(createWrapper().findFlashbar()?.findItems() ?? []).toHaveLength(0);
    await act(() => answer.resolve({ AcmeDomainValidationArn: ARN }));
    await waitFor(() => expect(flash()).toHaveTextContent(receipt));
    expect(request).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a denial', refusal(403, 'AccessDeniedException', 'Not allowed'), ['Access denied', 'Not allowed']],
    ['a refusal', refusal(400, 'ValidationException', 'Not now'), ['ValidationException', 'Not now']],
    ['a silent engine', new TypeError('network'), ['Reconnect to the engine and retry.']],
    ['a silent emulator', refusal(503, 'EmulatorUnavailable', 'Stopped'), ['Start the local emulator and retry.']],
  ])('shows %s with the action, keeps what was entered and sends it again', async (_, failure, texts) => {
    request.mockRejectedValueOnce(failure).mockResolvedValue({ AcmeDomainValidationArn: ARN });
    await fill();
    fireEvent.click(submit());
    await screen.findByText(failed);
    for (const text of [operation, ...texts]) expect(document.body).toHaveTextContent(text);
    kept();
    fireEvent.click(submit());
    await waitFor(() => expect(flash()).toHaveTextContent(receipt));
    const [first, second] = inputs(request);
    expect(second).toStrictEqual(first);
  });

  it('stays unavailable under its operation once the emulator answers 501', async () => {
    request.mockRejectedValue(refusal(501, 'NotImplemented', 'No'));
    await fill();
    fireEvent.click(submit());
    await screen.findByText(`The emulator answered 501 Not Implemented for ${operation}.`);
    const reason = `${operation} is not implemented by the emulator.`;
    expect(submit()).toHaveAccessibleDescription(reason);
    kept();
    if (name === 'creation') {
      await chooseEndpoint(B);
      expect(submit()).toHaveAccessibleDescription(reason);
    } else {
      fireEvent.click(dialogButton('Cancel'));
      await closed();
      expect(screen.getByRole('button', { name: /^Edit domain validation/ })).toHaveAccessibleDescription(reason);
    }
    expect(request).toHaveBeenCalledTimes(1);
  });
});
