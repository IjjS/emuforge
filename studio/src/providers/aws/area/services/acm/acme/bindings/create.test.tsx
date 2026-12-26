import { ACMClient } from '@aws-sdk/client-acm';
import { IAMClient } from '@aws-sdk/client-iam';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { preloadArea } from '../../../../../../../test/area-preload';
import { connectedTo, FakeEngine, present, renderApp } from '../../../../../../../test/home-test-kit';
import { ACME_BINDINGS_PATH, acmeBindingPath, CREATE_ACME_BINDING_PATH } from '../../paths';
import { withParentEndpoint } from '../shared/parent-endpoint';

await preloadArea(() => import('../../../../index'));

const A = 'arn:aws:acm:us-east-1:000000000000:acme-endpoint/alpha';
const B = 'arn:aws:acm:us-east-1:000000000000:acme-endpoint/beta';
const ARN = `${A}/acme-external-account-binding/first`;
const TOKEN = expect.stringMatching(/^\w{1,32}$/) as unknown;
const TRUSTED = 'arn:aws:iam::000000000000:role/acme/issuer';
const UNTRUSTED = 'arn:aws:iam::000000000000:role/reader';
const NO_EXPIRATION = 'Leave the expiration out of the request. No duration is sent.';
const WHOLE_NUMBER = 'Enter a whole number of at least 1.';

type Request = (input: unknown, signal: AbortSignal) => Promise<unknown>;
const requests = {
  ListAcmeEndpoints: vi.fn<Request>(),
  ListAcmeExternalAccountBindings: vi.fn<Request>(),
  CreateAcmeExternalAccountBinding: vi.fn<Request>(),
  ListRoles: vi.fn<Request>(),
};
const {
  ListAcmeEndpoints: endpoints,
  ListAcmeExternalAccountBindings: list,
  CreateAcmeExternalAccountBinding: create,
  ListRoles: roles,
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
  endpoints.mockResolvedValue(heldEndpoints());
  list.mockResolvedValue({ ExternalAccountBindings: [{ AcmeExternalAccountBindingArn: ARN }] });
  roles.mockResolvedValue({
    Roles: [role(TRUSTED, { Path: '/acme/', Description: 'For <issuing>' }), role(UNTRUSTED)],
    IsTruncated: false,
  });
  for (const Client of [ACMClient, IAMClient]) {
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

const heldEndpoints = () => ({
  AcmeEndpoints: [A, B].map((AcmeEndpointArn) => ({ AcmeEndpointArn, Status: 'ACTIVE' })),
});

function role(Arn: string, more: object = {}) {
  return { RoleName: Arn.split('/').at(-1), Arn, Path: '/', AssumeRolePolicyDocument: '%7B%7D', ...more };
}

const answered = () => ({ ExternalAccountBinding: { AcmeExternalAccountBindingArn: ARN } });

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
const flashes = () => createWrapper().findFlashbar()?.findItems() ?? [];
const flashItem = () => present(flashes()[0], 'flash');
const flash = () => flashItem().getElement();
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const setText = (element: HTMLElement, value: string) => fireEvent.change(element, { target: { value } });
const duration = () => screen.getByRole('textbox', { name: 'Duration' });
const modal = () => present(createWrapper().findModal(), 'dialog');
const closed = () => waitFor(() => expect(createWrapper().findModal()).toBeNull());
const dialogButton = (name: string | RegExp) => within(modal().getElement()).getByRole('button', { name });
const endpointOf = (app: ReturnType<typeof renderApp>) =>
  new URLSearchParams(app.router.state.location.search).get('endpoint');

/** Wait for the open dialog of that heading. */
async function findDialog(header: string) {
  await waitFor(() => expect(createWrapper().findModal()?.findHeader().getElement().textContent).toBe(header));
}

/** Wait for the page of that heading, found as the header of its Cloudscape layout. */
async function findPageTitle(name: string) {
  const header = () => createWrapper().findContentLayout()?.findHeader()?.findHeader();
  await waitFor(() => expect(header()?.findHeadingText().getElement().textContent).toBe(name));
  expect(header()?.find('h1')?.getElement()).toHaveTextContent(name);
}

/** Wait for the heading of a refused creation on the page's flash, and return its content. */
async function findRefusal(title: string) {
  await waitFor(() => expect(flashItem().findHeader()?.getElement().textContent).toBe(title));
  return present(flashItem().findContent(), 'refusal').getElement();
}

/** Wait for the row that `name` heads in the list. */
async function findRow(name: string) {
  const table = () => present(createWrapper().findTable(), 'list');
  const headers = () =>
    table()
      .findRows()
      .map((_, row) =>
        table()
          .findBodyCell(row + 1, 1)
          ?.getElement(),
      );
  await waitFor(() => expect(headers().map((header) => header?.textContent)).toContain(name));
  expect(headers().find((header) => header?.textContent === name)).toHaveRole('rowheader');
}

function field(label: string) {
  return present(
    createWrapper()
      .findAllFormFields()
      .find((each) => each.findLabel()?.getElement().textContent === label),
    label,
  );
}

const errorOf = (label: string) => field(label).findError()?.getElement();
const selectOf = (label: string) => present(field(label).findControl()?.findSelect(), `${label} choice`);
const optionsOf = (label: string) => selectOf(label).findDropdown().findOptions();
const outcome = (label: string) => field(label).findConstraint()?.getElement().textContent;
const dropdown = (label: string) =>
  present(selectOf(label).findDropdown().findOpenDropdown(), `open ${label} list`).getElement();
const chosenRole = () => selectOf('Role').findTrigger().getElement();

async function choose(label: string, value: string) {
  selectOf(label).openDropdown();
  await waitFor(() => expect(selectOf(label).findDropdown().findOptionByValue(value)).not.toBeNull());
  selectOf(label).selectOptionByValue(value);
}

/** Wait until the chosen endpoint is found among the held ones, which describes it under its field. */
const endpointHeld = () =>
  waitFor(() => expect(field('ACME endpoint').findConstraint()?.getElement()).toHaveTextContent('ACTIVE'));

async function chooseEndpoint(arn: string) {
  await choose('ACME endpoint', arn);
  await endpointHeld();
}

const UNITS = { Omit: '', Minutes: 'MINUTES', Hours: 'HOURS', Days: 'DAYS' } as const;

/** The expiration choice of that name, found by its value. */
function unit(name: keyof typeof UNITS) {
  const group = field('Expiration - optional').findControl()?.findRadioGroup();
  const input = present(group?.findInputByValue(UNITS[name]), `${name} choice`).getElement();
  expect(input).toHaveAccessibleName(name);
  return input;
}

const tagEditor = () => present(createWrapper().findAttributeEditor(), 'tag editor');

/** The input of the row's key or value, by the column it is in. */
function tagInput(row: number, name: 'Key' | 'Value - optional') {
  const tagField = tagEditor()
    .findRow(row)
    ?.findField(name === 'Key' ? 1 : 2);
  const input = present(tagField?.findControl()?.findInput(), name).findNativeInput().getElement();
  expect(input).toHaveAccessibleName(name);
  return input;
}

function addTag(key: string, value: string) {
  press('Add tag');
  const last = tagEditor().findRows().length;
  setText(tagInput(last, 'Key'), key);
  setText(tagInput(last, 'Value - optional'), value);
}

/** The create page, for the first endpoint unless told otherwise, with a role chosen unless it is left out. */
async function openCreate({ endpoint = A, roleArn = TRUSTED }: { endpoint?: string; roleArn?: string } = {}) {
  const app = renderApp(
    endpoint === '' ? CREATE_ACME_BINDING_PATH : withParentEndpoint(CREATE_ACME_BINDING_PATH, endpoint),
  );
  await findPageTitle('Create external account binding');
  if (endpoint !== '') await endpointHeld();
  if (roleArn !== '') await choose('Role', roleArn);
  return app;
}

const submitButton = () => screen.getByRole('button', { name: /^Creat(e|ing) external account binding/ });

/** Submit and wait for the refusal that keeps the page, so the next payload can be read from the same form. */
async function payload() {
  const count = create.mock.calls.length;
  create.mockRejectedValueOnce(refusal(400, 'ValidationException', `Kept ${String(count)}`));
  fireEvent.click(submitButton());
  await waitFor(() => expect(flashItem().findContent()?.getElement()).toHaveTextContent(`Kept ${String(count)}`));
  return inputs(create).at(-1) as Record<string, unknown>;
}

const created = (rest: object = {}) => ({
  AcmeEndpointArn: A,
  RoleArn: TRUSTED,
  IdempotencyToken: TOKEN,
  ...rest,
});

/** What the open list says of each failure, and what stands under its field. */
const failures: readonly [string, unknown, RegExp, string | undefined][] = [
  ['a refusal', refusal(400, 'InvalidInput', 'Listing refused'), /InvalidInput: Listing refused/, undefined],
  ['a denial', refusal(403, 'AccessDeniedException', 'Not allowed'), /Access denied.*Not allowed/, undefined],
  ['a silent engine', new TypeError('network'), /did not answer/, 'Reconnect to the engine, then retry in the list.'],
  [
    'a silent emulator',
    refusal(503, 'EmulatorUnavailable', 'Stopped'),
    /The emulator did not answer/,
    'Start the local emulator, then retry in the list.',
  ],
];

describe('the form', () => {
  it('asks for the endpoint and the role, then sends them alone', async () => {
    await openCreate({ endpoint: '', roleArn: '' });
    expect(field('Role').getElement()).toHaveTextContent("The emulator checks the role's trust policy.");
    fireEvent.click(submitButton());
    expect(errorOf('ACME endpoint')).toHaveTextContent('Choose an ACME endpoint.');
    expect(errorOf('Role')).toHaveTextContent('Choose a role.');
    await waitFor(() => expect(selectOf('ACME endpoint').findTrigger().getElement()).toHaveFocus());
    await chooseEndpoint(A);
    fireEvent.click(submitButton());
    await waitFor(() => expect(chosenRole()).toHaveFocus());
    expect(create).not.toHaveBeenCalled();
    await choose('Role', TRUSTED);
    expect(await payload()).toStrictEqual(created());
  });

  it('explains each unit, sends it with the duration as a pair, or omits both again', async () => {
    await openCreate();
    expect(unit('Omit')).toBeChecked();
    expect(unit('Omit')).toHaveAccessibleDescription(NO_EXPIRATION);
    expect(screen.queryByRole('textbox', { name: 'Duration' })).not.toBeInTheDocument();
    for (const [name, Type] of [
      ['Minutes', 'MINUTES'],
      ['Hours', 'HOURS'],
      ['Days', 'DAYS'],
    ] as const) {
      expect(unit(name)).toHaveAccessibleDescription(`Send the duration with ${Type} as its unit.`);
      expect(field('Expiration - optional').findControl()?.getElement()).toHaveTextContent(
        `Send the duration with ${Type} as its unit.`,
      );
      fireEvent.click(unit(name));
      setText(duration(), '7');
      expect(await payload()).toStrictEqual(created({ Expiration: { Value: 7, Type } }));
    }
    fireEvent.click(unit('Omit'));
    expect(await payload()).toStrictEqual(created());
  });

  it.each([
    ['', WHOLE_NUMBER],
    ['0', WHOLE_NUMBER],
    ['-1', WHOLE_NUMBER],
    ['1.5', WHOLE_NUMBER],
    ['1e3', WHOLE_NUMBER],
    ['two', WHOLE_NUMBER],
    ['9007199254740993', 'Enter a smaller whole number.'],
  ])('does not send the duration "%s"', async (text, message) => {
    await openCreate();
    fireEvent.click(unit('Hours'));
    expect(field('Duration').findConstraint()?.getElement()).toHaveTextContent(WHOLE_NUMBER);
    setText(duration(), text);
    fireEvent.click(submitButton());
    expect(errorOf('Duration')).toHaveTextContent(message);
    await waitFor(() => expect(duration()).toHaveFocus());
    expect(create).not.toHaveBeenCalled();
    setText(duration(), '1');
    expect(await payload()).toStrictEqual(created({ Expiration: { Value: 1, Type: 'HOURS' } }));
  });

  it('sends tags alone, and asks for a missing key', async () => {
    await openCreate();
    addTag('', 'value');
    fireEvent.click(submitButton());
    const error = () => tagEditor().findRow(1)?.findField(1)?.findError()?.getElement();
    await waitFor(() => expect(error()).toHaveTextContent('Enter a key.'));
    expect(create).not.toHaveBeenCalled();
    setText(tagInput(1, 'Key'), 'team');
    addTag('alone', '');
    expect(await payload()).toStrictEqual(created({ Tags: [{ Key: 'team', Value: 'value' }, { Key: 'alone' }] }));
  });

  it.each(['before', 'after'])('leads to the endpoint, whose choices answer %s the list', async (order) => {
    create.mockResolvedValue(answered());
    const app = await openCreate();
    fireEvent.click(unit('Days'));
    setText(duration(), '30');
    addTag('team', 'acme');
    const [choices, listing] = [hold(), hold()];
    list.mockReturnValueOnce(listing.promise);
    fireEvent.click(submitButton());
    await waitFor(() => expect(flash()).toHaveTextContent(`ACME external account binding ${ARN} created.`));
    expect(app.router.state.location.pathname).toBe(ACME_BINDINGS_PATH);
    expect(endpointOf(app)).toBe(A);
    await waitFor(() => expect(list).toHaveBeenCalled());
    endpoints.mockReturnValueOnce(choices.promise);
    selectOf('ACME endpoint').openDropdown();
    const answers = [
      () => choices.resolve(heldEndpoints()),
      () => listing.resolve({ ExternalAccountBindings: [{ AcmeExternalAccountBindingArn: ARN }] }),
    ];
    if (order === 'after') answers.reverse();
    for (const answer of answers) await act(() => answer());
    await findRow('first');
    const links = present(flashItem().findContent(), 'receipt').findAllLinks();
    expect(links).toHaveLength(2);
    for (const [index, name] of [ARN, 'View external account binding'].entries()) {
      expect(links[index]?.getElement()).toHaveAccessibleName(name);
      expect(links[index]?.getElement()).toHaveAttribute('href', acmeBindingPath(ARN));
    }
    expect(inputs(list)).toStrictEqual([{ AcmeEndpointArn: A, MaxResults: 10 }]);
    expect(inputs(create)).toStrictEqual([
      created({ Expiration: { Value: 30, Type: 'DAYS' }, Tags: [{ Key: 'team', Value: 'acme' }] }),
    ]);
  });

  it('keeps what was entered for another endpoint', async () => {
    await openCreate();
    fireEvent.click(unit('Minutes'));
    setText(duration(), '5');
    await chooseEndpoint(B);
    expect(await payload()).toStrictEqual(created({ AcmeEndpointArn: B, Expiration: { Value: 5, Type: 'MINUTES' } }));
  });

  it('keeps the token of an unchanged retry and takes a fresh one for another intent', async () => {
    await openCreate();
    const [first, again] = [await payload(), await payload()];
    await choose('Role', UNTRUSTED);
    const changed = await payload();
    await chooseEndpoint(B);
    const elsewhere = await payload();
    expect(again).toStrictEqual(first);
    expect(new Set([first, changed, elsewhere].map((sent) => sent.IdempotencyToken)).size).toBe(3);
  });

  it('reports an answer without an ARN as unreadable', async () => {
    create.mockResolvedValue({ ExternalAccountBinding: {} });
    const app = await openCreate();
    fireEvent.click(submitButton());
    await findRefusal('Could not create external account binding.');
    expect(app.router.state.location.pathname).toBe(CREATE_ACME_BINDING_PATH);
  });

  it('leaves at once when nothing differs', async () => {
    const app = await openCreate({ roleArn: '' });
    fireEvent.click(unit('Days'));
    setText(duration(), '3');
    fireEvent.click(unit('Omit'));
    addTag('gone', '');
    press('Remove tag 1');
    await chooseEndpoint(B);
    await chooseEndpoint(A);
    press('Cancel');
    await waitFor(() => expect(app.router.state.location.pathname).toBe(ACME_BINDINGS_PATH));
    expect(endpointOf(app)).toBe(A);
    expect(create).not.toHaveBeenCalled();
  });

  it('asks before discarding, keeps what was entered or leaves without writing', async () => {
    const app = await openCreate();
    press('Cancel');
    await findDialog('Discard what you entered?');
    fireEvent.click(dialogButton('Keep editing'));
    await closed();
    expect(chosenRole()).toHaveTextContent('issuer');
    press('Cancel');
    await findDialog('Discard what you entered?');
    fireEvent.click(dialogButton('Discard'));
    await waitFor(() => expect(app.router.state.location.pathname).toBe(ACME_BINDINGS_PATH));
    expect(create).not.toHaveBeenCalled();
  });
});

describe('the roles', () => {
  it('are all offered with their ARN, path and description, a page at a time', async () => {
    roles.mockImplementation((input) =>
      Promise.resolve(
        (input as { Marker?: string }).Marker === undefined
          ? {
              Roles: [role(TRUSTED, { Path: '/acme/', Description: 'For <issuing>' })],
              IsTruncated: true,
              Marker: 'more',
            }
          : { Roles: [role(UNTRUSTED)], IsTruncated: false },
      ),
    );
    await openCreate({ roleArn: '' });
    expect(roles).not.toHaveBeenCalled();
    selectOf('Role').openDropdown();
    await waitFor(() => expect(optionsOf('Role')).toHaveLength(1));
    const footer = present(selectOf('Role').findDropdownFooter(), 'end of the list').getElement();
    const more = present(createWrapper(footer).findButton(), 'Load more').getElement();
    expect(more).toHaveAccessibleName('Load more');
    fireEvent.click(more);
    await waitFor(() => expect(optionsOf('Role')).toHaveLength(2));
    expect(
      optionsOf('Role').map((option) => [
        option.findLabel().getElement().textContent,
        option.findDescription()?.getElement().textContent,
      ]),
    ).toEqual([
      ['issuer', `${TRUSTED} · /acme/ · For <issuing>`],
      ['reader', `${UNTRUSTED} · /`],
    ]);
    expect(inputs(roles)).toStrictEqual([{ MaxItems: 50 }, { MaxItems: 50, Marker: 'more' }]);
    selectOf('Role').selectOptionByValue(TRUSTED);
    expect(field('Role').findConstraint()?.getElement()).toHaveTextContent(
      `Send ${TRUSTED}. Path /acme/. For <issuing>`,
    );
  });

  it('are read again on each opening, and an empty list keeps the form', async () => {
    await openCreate({ roleArn: '' });
    addTag('team', 'acme');
    selectOf('Role').openDropdown();
    await waitFor(() => expect(optionsOf('Role')).toHaveLength(2));
    selectOf('Role').closeDropdown();
    roles.mockResolvedValue({ Roles: [role(UNTRUSTED, { Description: 'Changed outside' })], IsTruncated: false });
    selectOf('Role').openDropdown();
    await waitFor(() => expect(optionsOf('Role')[0]?.getElement()).toHaveTextContent('Changed outside'));
    selectOf('Role').closeDropdown();
    roles.mockResolvedValue({ Roles: [], IsTruncated: false });
    selectOf('Role').openDropdown();
    await waitFor(() => expect(dropdown('Role')).toHaveTextContent('No roles to choose from.'));
    selectOf('Role').closeDropdown();
    fireEvent.click(submitButton());
    expect(errorOf('Role')).toHaveTextContent('Choose a role.');
    expect(tagInput(1, 'Key')).toHaveValue('team');
    expect(create).not.toHaveBeenCalled();
  });
});

describe.each([
  {
    label: 'Role',
    request: roles,
    operation: 'ListRoles',
    again: () => roles.mockResolvedValue({ Roles: [role(TRUSTED), role(UNTRUSTED)] }),
  },
  {
    label: 'ACME endpoint',
    request: endpoints,
    operation: 'ListAcmeEndpoints',
    again: () => endpoints.mockResolvedValue(heldEndpoints()),
  },
])('a failed read of the $label choices', ({ label, request, operation, again }) => {
  it.each<(typeof failures)[number]>([
    ...failures,
    [
      'an unsupported listing',
      refusal(501, 'NotImplemented', 'No'),
      new RegExp(`501 Not Implemented for ${operation}`),
      `${operation} is not implemented by the emulator.`,
    ],
  ])('tells %s and comes back on Retry', async (_, failure, reason, guidance) => {
    await openCreate({ endpoint: '', roleArn: '' });
    addTag('team', 'acme');
    request.mockRejectedValue(failure);
    selectOf(label).openDropdown();
    await waitFor(() => expect(selectOf(label).findStatusIndicator()?.getElement()).toHaveTextContent(reason));
    await waitFor(() => expect(outcome(label)).toBe(guidance));
    request.mockReset();
    again();
    present(selectOf(label).findErrorRecoveryButton(), 'Retry').click();
    await waitFor(() => expect(optionsOf(label)).toHaveLength(2));
    expect(dropdown(label)).not.toHaveTextContent(reason);
    expect(outcome(label)).toBeUndefined();
    expect(tagInput(1, 'Key')).toHaveValue('team');
  });
});

describe('a pending or refused creation', () => {
  async function fill(roleArn = TRUSTED) {
    await openCreate({ roleArn });
    fireEvent.click(unit('Hours'));
    setText(duration(), '12');
  }
  const kept = (name = 'issuer') => {
    expect(chosenRole()).toHaveTextContent(name);
    expect(unit('Hours')).toBeChecked();
    expect(duration()).toHaveValue('12');
  };

  it('is sent once, keeping focus and values and claiming nothing', async () => {
    const answer = hold();
    create.mockReturnValue(answer.promise);
    await fill();
    const button = submitButton();
    button.focus();
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(button).toHaveFocus();
    setText(duration(), '13');
    fireEvent.click(unit('Omit'));
    await choose('Role', UNTRUSTED);
    kept();
    expect(flashes()).toHaveLength(0);
    await act(() => answer.resolve(answered()));
    await waitFor(() => expect(flash()).toHaveTextContent(`ACME external account binding ${ARN} created.`));
    expect(create).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      'a role the emulator does not trust',
      refusal(403, 'AccessDeniedException', 'The role cannot be assumed'),
      ['Access denied', 'The role cannot be assumed'],
    ],
    ['a refusal', refusal(400, 'ValidationException', 'Not now'), ['ValidationException', 'Not now']],
    ['a silent engine', new TypeError('network'), ['Reconnect to the engine and retry.']],
    ['a silent emulator', refusal(503, 'EmulatorUnavailable', 'Stopped'), ['Start the local emulator and retry.']],
  ])('shows %s with the action, keeps what was entered and sends it again', async (_, failure, texts) => {
    create.mockRejectedValueOnce(failure).mockResolvedValue(answered());
    await fill(UNTRUSTED);
    fireEvent.click(submitButton());
    const refused = await findRefusal('Could not create external account binding.');
    for (const text of ['CreateAcmeExternalAccountBinding', ...texts]) expect(refused).toHaveTextContent(text);
    kept('reader');
    fireEvent.click(submitButton());
    await waitFor(() => expect(flash()).toHaveTextContent(`ACME external account binding ${ARN} created.`));
    const [first, second] = inputs(create);
    expect(first).toStrictEqual(created({ RoleArn: UNTRUSTED, Expiration: { Value: 12, Type: 'HOURS' } }));
    expect(second).toStrictEqual(first);
  });

  it('stays unavailable under its operation once the emulator answers 501', async () => {
    create.mockRejectedValue(refusal(501, 'NotImplemented', 'No'));
    await fill();
    fireEvent.click(submitButton());
    expect(await findRefusal('Not implemented by the emulator')).toHaveTextContent(
      'The emulator answered 501 Not Implemented for CreateAcmeExternalAccountBinding.',
    );
    const reason = 'CreateAcmeExternalAccountBinding is not implemented by the emulator.';
    expect(submitButton()).toHaveAccessibleDescription(reason);
    kept();
    await chooseEndpoint(B);
    expect(submitButton()).toHaveAccessibleDescription(reason);
    expect(create).toHaveBeenCalledTimes(1);
  });
});
