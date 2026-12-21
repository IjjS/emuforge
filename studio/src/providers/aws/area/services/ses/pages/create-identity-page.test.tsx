import {
  AlreadyExistsException,
  BadRequestException,
  CreateEmailIdentityCommand,
  GetEmailIdentityCommand,
  ListConfigurationSetsCommand,
  ListEmailIdentitiesCommand,
  SESv2Client,
  type CreateEmailIdentityResponse,
  type ListEmailIdentitiesResponse,
} from '@aws-sdk/client-sesv2';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { preloadArea } from '../../../../../../test/area-preload';
import { connected, FakeEngine, renderApp } from '../../../../../../test/home-test-kit';
import { CREATE_IDENTITY_PATH, IDENTITIES_PATH, identityPath } from '../paths';

const { AreaLayout } = await preloadArea(() => import('../../../area-layout'));

const title = 'Create email identity';
const address = 'MiXeD+sender@Example.test';
const domain = '  München.例.test ';
const setName = 'outside-set';
const tags = [
  { Key: 'Project', Value: 'Sender' },
  { Key: 'Empty', Value: '' },
];
const create = vi.fn<(input: CreateEmailIdentityCommand['input'], signal: AbortSignal) => Promise<unknown>>();
const get = vi.fn<(input: GetEmailIdentityCommand['input']) => Promise<unknown>>();
const list = vi.fn<() => Promise<ListEmailIdentitiesResponse>>();
const listSets = vi.fn<() => Promise<unknown>>();

beforeEach(() => {
  const engine = new FakeEngine();
  engine.healthAnswers = [connected()];
  vi.stubGlobal('fetch', engine.fetch);
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  create.mockReset().mockResolvedValue({ VerifiedForSendingStatus: false });
  get.mockReset().mockResolvedValue({ VerificationStatus: 'PENDING' });
  list.mockReset().mockResolvedValue({});
  listSets.mockReset().mockResolvedValue({ ConfigurationSets: [setName] });

  type Command =
    CreateEmailIdentityCommand | GetEmailIdentityCommand | ListEmailIdentitiesCommand | ListConfigurationSetsCommand;
  vi.spyOn(
    SESv2Client.prototype as { send: (command: Command, options: { abortSignal: AbortSignal }) => Promise<unknown> },
    'send',
  ).mockImplementation((command, { abortSignal }) => {
    if (command instanceof CreateEmailIdentityCommand) return create(command.input, abortSignal);
    if (command instanceof GetEmailIdentityCommand) return get(command.input);
    if (command instanceof ListEmailIdentitiesCommand) return list();
    return listSets();
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function hold<T>() {
  let resolve!: (answer: T) => void;
  const pending = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { pending, resolve };
}

function required<T>(value: T | null | undefined): T {
  if (value == null) throw new Error('Expected a Cloudscape element.');
  return value;
}

const nameInput = () => screen.getByRole('textbox', { name: 'Email address or domain' });
const nameAs = (value: string) => fireEvent.change(nameInput(), { target: { value } });
const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => fireEvent.click(button(name));
const submit = () => press('Create');

function select(label: string) {
  const field = createWrapper()
    .findAllFormFields()
    .find((item) => item.findLabel()?.getElement().textContent === label);
  return required(field?.findControl()?.findSelect());
}

function chooseLength(value: '' | 'RSA_1024_BIT' | 'RSA_2048_BIT') {
  const dkim = select('DKIM key length');
  act(() => dkim.openDropdown());
  act(() => dkim.selectOptionByValue(value));
}

async function chooseSet() {
  const field = select('Default configuration set');
  act(() => field.openDropdown());
  await waitFor(() => expect(field.findDropdown().findOptionByValue(setName)?.getElement()).toBeInTheDocument());
  act(() => field.selectOptionByValue(setName));
}

function tagInput(row: number, column: number) {
  return required(
    createWrapper()
      .findAttributeEditor()
      ?.findRow(row)
      ?.findField(column)
      ?.findControl()
      ?.findInput()
      ?.findNativeInput()
      .getElement(),
  );
}

function changeTag(row: number, column: number, value: string) {
  fireEvent.change(tagInput(row, column), { target: { value } });
}

function addTags() {
  for (const [index, { Key, Value }] of tags.entries()) {
    press('Add tag');
    changeTag(index + 1, 1, Key);
    changeTag(index + 1, 2, Value);
  }
}

async function open() {
  const view = renderApp(CREATE_IDENTITY_PATH);
  await screen.findByRole('heading', { level: 1, name: title });
  return view;
}

it.each(['empty', 'populated'])(
  'opens the create route from a %s list with the area navigation and notice',
  async (state) => {
    if (state === 'populated') list.mockResolvedValue({ EmailIdentities: [{ IdentityName: address }] });
    const { router, container } = renderApp(IDENTITIES_PATH);
    if (state === 'populated') await screen.findByRole('link', { name: address });
    else await screen.findByText('No email identities');

    const link = screen.getByRole('link', { name: title });
    expect(link).toHaveAttribute('href', '/aws/ses/email-identities/create');
    fireEvent.click(link);

    await screen.findByRole('heading', { level: 1, name: title });
    expect(router.state.location.pathname).toBe('/aws/ses/email-identities/create');
    expect(document.title).toContain(title);
    const wrapper = createWrapper(container);
    expect(
      wrapper
        .findBreadcrumbGroup()
        ?.findBreadcrumbLinks()
        .map((crumb) => crumb.getElement().textContent),
    ).toEqual(['EmuForge', 'AWS', 'SES', 'Email identities', title]);
    expect(wrapper.findSideNavigation()?.findActiveLink()?.getElement()).toHaveAttribute('href', IDENTITIES_PATH);
    expect(screen.getByText('Local emulator, not AWS')).toBeInTheDocument();
    expect(screen.getByText('These email identities are in your local emulator')).toBeInTheDocument();

    submit();
    expect(screen.getByText('Enter an email address or domain.')).toBeInTheDocument();
    expect(nameInput()).toHaveFocus();
    expect(create).not.toHaveBeenCalled();
  },
);

it('describes the DKIM choices, retains length across domain changes and clears it for email or empty names', async () => {
  await open();
  const dkim = select('DKIM key length');
  const trigger = dkim.findTrigger().getElement();
  expect(trigger).toBeDisabled();
  expect(screen.getByText('Enter a domain first.')).toBeInTheDocument();
  expect(screen.queryByText(/signing key|signing origin/i)).not.toBeInTheDocument();
  expect(screen.getAllByRole('textbox')).toEqual([nameInput()]);

  nameAs(domain);
  expect(trigger).toBeEnabled();
  act(() => dkim.openDropdown());
  const described = [
    ['', 'Chosen by the emulator', 'Leave the signing key length out of the request.'],
    ['RSA_1024_BIT', '1024 bits', 'Request a 1024-bit DKIM key.'],
    ['RSA_2048_BIT', '2048 bits', 'Request a 2048-bit DKIM key.'],
  ] as const;
  for (const [value, label, description] of described) {
    const option = dkim.findDropdown().findOptionByValue(value);
    expect(option?.findLabel().getElement()).toHaveTextContent(label);
    expect(option?.getElement()).toHaveTextContent(description);
  }
  act(() => dkim.selectOptionByValue('RSA_2048_BIT'));
  nameAs('Other.例.test');
  expect(trigger).toHaveTextContent('2048 bits');
  nameAs(address);
  expect(trigger).toBeDisabled();
  expect(screen.getByText('DKIM key length is available for domains only.')).toBeInTheDocument();
  nameAs('Other.例.test');
  expect(trigger).toHaveTextContent('Chosen by the emulator');
  chooseLength('RSA_1024_BIT');
  nameAs('');
  expect(trigger).toBeDisabled();
  nameAs(domain);
  expect(trigger).toHaveTextContent('Chosen by the emulator');
});

const options = [
  { withTags: false, withSet: false },
  { withTags: true, withSet: false },
  { withTags: false, withSet: true },
  { withTags: true, withSet: true },
];
const variants = [
  { name: address, length: undefined },
  { name: domain, length: undefined },
  { name: domain, length: 'RSA_1024_BIT' },
  { name: domain, length: 'RSA_2048_BIT' },
] as const;

it.each(variants.flatMap((variant) => options.map((option) => ({ ...variant, ...option }))))(
  'sends the exact input for $name, DKIM $length, tags $withTags, set $withSet',
  async ({ name, length, withTags, withSet }) => {
    const { router } = await open();
    nameAs(name);
    if (withSet) await chooseSet();
    if (length !== undefined) chooseLength(length);
    if (withTags) addTags();
    submit();
    await screen.findByText('PENDING');
    expect(create.mock.calls.map(([input]) => input)).toStrictEqual([
      {
        EmailIdentity: name,
        ...(withTags ? { Tags: tags } : {}),
        ...(withSet ? { ConfigurationSetName: setName } : {}),
        ...(length === undefined ? {} : { DkimSigningAttributes: { NextSigningKeyLength: length } }),
      },
    ]);
    expect(router.state.location.pathname).toBe(identityPath(name));
    expect(get).toHaveBeenCalledExactlyOnceWith({ EmailIdentity: name });
  },
);

it('focuses invalid tag rows in order and leaves out a removed row', async () => {
  await open();
  nameAs(address);
  press('Add tag');
  changeTag(1, 2, 'value without key');
  submit();
  expect(screen.getByText('Enter a key.')).toBeInTheDocument();
  expect(tagInput(1, 1)).toHaveFocus();
  expect(create).not.toHaveBeenCalled();

  changeTag(1, 1, 'Project');
  press('Add tag');
  changeTag(2, 1, 'Project');
  submit();
  expect(screen.getByText('This key is already used.')).toBeInTheDocument();
  expect(tagInput(2, 1)).toHaveFocus();
  expect(create).not.toHaveBeenCalled();

  const row = required(createWrapper().findAttributeEditor()?.findRow(2)?.getElement());
  fireEvent.click(within(row).getByRole('button', { name: 'Remove' }));
  expect(screen.queryByText('This key is already used.')).not.toBeInTheDocument();
  submit();
  await screen.findByText('PENDING');
  expect(create.mock.lastCall?.[0]).toStrictEqual({
    EmailIdentity: address,
    Tags: [{ Key: 'Project', Value: 'value without key' }],
  });
});

it.each(['pristine', 'reverted'])('cancels a %s form and returns to the list immediately', async (state) => {
  const { router } = await open();
  if (state === 'reverted') {
    nameAs(domain);
    chooseLength('RSA_1024_BIT');
    nameAs('');
    press('Add tag');
    press('Remove');
  }

  press('Cancel');
  await screen.findByRole('heading', { level: 1, name: 'Email identities' });
  expect(router.state.location.pathname).toBe(IDENTITIES_PATH);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(create).not.toHaveBeenCalled();
});

it.each(['name', 'choice', 'row'])('asks before discarding a changed %s', async (change) => {
  await open();
  if (change === 'name') nameAs(domain);
  if (change === 'choice') await chooseSet();
  if (change === 'row') press('Add tag');
  press('Cancel');
  const dialog = await screen.findByRole('dialog', { name: 'Discard what you entered?' });
  expect(dialog).toHaveTextContent('What you entered on this page is not kept.');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Discard' }));
  await screen.findByRole('heading', { level: 1, name: 'Email identities' });
  expect(create).not.toHaveBeenCalled();
});

it.each(['Keep editing', 'Close', 'Escape'])('retains edits and restores Cancel focus after %s', async (action) => {
  await open();
  nameAs(domain);
  chooseLength('RSA_1024_BIT');
  await chooseSet();
  addTags();
  const cancel = button('Cancel');
  act(() => cancel.focus());
  fireEvent.click(cancel);
  const dialog = await screen.findByRole('dialog', { name: 'Discard what you entered?' });
  if (action === 'Escape') {
    const keepEditing = within(dialog).getByRole('button', { name: 'Keep editing' });
    act(() => keepEditing.focus());
    fireEvent.keyDown(keepEditing, { key: 'Escape', code: 'Escape', keyCode: 27 });
  } else {
    fireEvent.click(within(dialog).getByRole('button', { name: action }));
  }

  await waitFor(() => expect(cancel).toHaveFocus());
  expect(screen.queryByRole('dialog', { name: 'Discard what you entered?' })).not.toBeInTheDocument();
  expect(nameInput()).toHaveValue(domain);
  expect(select('Default configuration set').findTrigger().getElement()).toHaveTextContent(setName);
  expect(select('DKIM key length').findTrigger().getElement()).toHaveTextContent('1024 bits');
  expect(tagInput(1, 1)).toHaveValue('Project');
  expect(create).not.toHaveBeenCalled();
});

it('accepts a pending create once and preserves its result through a late list reply and a failed detail read', async () => {
  const oldList = hold<ListEmailIdentitiesResponse>();
  const write = hold<CreateEmailIdentityResponse>();
  list.mockReturnValueOnce(oldList.pending);
  create.mockReturnValueOnce(write.pending);
  get.mockRejectedValueOnce(new BadRequestException({ $metadata: { httpStatusCode: 400 }, message: 'Detail failed' }));
  renderApp(IDENTITIES_PATH);
  await waitFor(() => expect(list).toHaveBeenCalledOnce());
  fireEvent.click(screen.getByRole('link', { name: title }));
  await screen.findByRole('heading', { level: 1, name: title });
  nameAs(address);

  const primary = button('Create');
  act(() => primary.focus());
  fireEvent.click(primary);
  expect(primary).toHaveAttribute('aria-disabled', 'true');
  expect(primary).toHaveFocus();
  fireEvent.click(primary);
  fireEvent.submit(required((primary as HTMLButtonElement).form));
  expect(create).toHaveBeenCalledOnce();
  expect(get).not.toHaveBeenCalled();

  await act(() => write.resolve({ VerifiedForSendingStatus: false }));
  await screen.findByRole('heading', { level: 1, name: address });
  expect(get).toHaveBeenCalledExactlyOnceWith({ EmailIdentity: address });
  await screen.findByText('Could not load email identity');
  expect(screen.getByRole('alert', { name: '' })).toHaveTextContent('BadRequestException: Detail failed');
  await act(() => oldList.resolve({ EmailIdentities: [{ IdentityName: 'Old' }] }));
  expect(createWrapper().findFlashbar()?.getElement()).toHaveTextContent(`Email identity ${address} created.`);
  expect(screen.queryByRole('link', { name: 'Old' })).not.toBeInTheDocument();
});

it('keeps a duplicate refusal and its exact reason on the form and preserves the existing identity', async () => {
  create.mockRejectedValueOnce(
    new AlreadyExistsException({ $metadata: { httpStatusCode: 409 }, message: 'This identity is already held.' }),
  );
  list.mockResolvedValueOnce({ EmailIdentities: [{ IdentityName: address }] });
  get.mockResolvedValueOnce({ Tags: [{ Key: 'Existing', Value: 'Before create' }] });
  const { router } = await open();
  nameAs(address);
  await chooseSet();
  addTags();
  submit();
  await screen.findByText('Could not create the email identity');
  const flash = createWrapper().findFlashbar()?.getElement();
  expect(flash).toHaveTextContent('AlreadyExistsException: This identity is already held.');
  expect(flash).not.toHaveTextContent('created.');
  expect(router.state.location.pathname).toBe(CREATE_IDENTITY_PATH);
  expect(nameInput()).toHaveValue(address);
  expect(select('Default configuration set').findTrigger().getElement()).toHaveTextContent(setName);
  expect(tagInput(1, 1)).toHaveValue('Project');
  expect(button('Create')).toBeEnabled();
  expect(get).not.toHaveBeenCalled();

  press('Cancel');
  const dialog = await screen.findByRole('dialog', { name: 'Discard what you entered?' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Discard' }));
  fireEvent.click(await screen.findByRole('link', { name: address }));
  expect(await screen.findByText('Before create')).toBeInTheDocument();
  expect(create).toHaveBeenCalledOnce();
});

it.each([
  [
    { Code: 'AccessDeniedException', $metadata: { httpStatusCode: 403 }, message: 'This identity is denied' },
    'This identity is denied',
  ],
  [
    { Code: 'EmulatorTimeout', $metadata: { httpStatusCode: 502 }, message: 'The local relay timed out' },
    'The emulator did not answer',
  ],
  [new Error('Network connection lost'), 'did not answer'],
  [{ $metadata: { httpStatusCode: 422 } }, 'HTTP 422'],
])('shows the shared cause for a refused write', async (reason, cause) => {
  create.mockRejectedValueOnce(reason);
  const { router } = await open();
  nameAs(domain);
  submit();
  await screen.findByText('Could not create the email identity');
  expect(createWrapper().findFlashbar()?.getElement()).toHaveTextContent(cause);
  expect(router.state.location.pathname).toBe(CREATE_IDENTITY_PATH);
  expect(nameInput()).toHaveValue(domain);
  expect(button('Create')).toBeEnabled();
});

it('reports CreateEmailIdentity as unavailable after a 501 and disables further submits', async () => {
  create.mockRejectedValueOnce({ name: 'NotImplemented', $metadata: { httpStatusCode: 501 } });
  await open();
  nameAs(address);
  submit();
  await screen.findByText('Not implemented by the emulator');
  expect(createWrapper().findFlashbar()?.getElement()).toHaveTextContent(
    '501 Not Implemented for CreateEmailIdentity.',
  );
  expect(button('Create')).toBeDisabled();
  fireEvent.submit(required((button('Create') as HTMLButtonElement).form));
  expect(create).toHaveBeenCalledOnce();
  expect(get).not.toHaveBeenCalled();
  expect(nameInput()).toHaveValue(address);
});

it('ignores a pending creation when the emulator target is replaced', async () => {
  const oldWrite = hold<CreateEmailIdentityResponse>();
  create.mockReturnValueOnce(oldWrite.pending);
  const client = new QueryClient();
  const engineOrigin = 'http://127.0.0.1:8310';
  const emulator = { port: 9310, endpoint: 'https://127.0.0.1:9310' };
  const onPageTitle = vi.fn();
  const onContentTarget = vi.fn();
  function area(generation: number, target: string) {
    return (
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[CREATE_IDENTITY_PATH]}>
          <AreaLayout
            connection={{ engineOrigin, result: { kind: 'connected', emulator, target, checkedAt: 0 } }}
            targetGeneration={generation}
            headerSelector="header"
            onPageTitle={onPageTitle}
            onContentTarget={onContentTarget}
            routeChanges={0}
          />
        </MemoryRouter>
      </QueryClientProvider>
    );
  }

  const view = render(area(0, 'Original'));
  await screen.findByRole('heading', { level: 1, name: title });
  nameAs(domain);
  submit();
  expect(create).toHaveBeenCalledOnce();
  view.rerender(area(1, 'Replacement'));
  expect(nameInput()).toHaveValue('');
  await act(() => oldWrite.resolve({ VerifiedForSendingStatus: false }));
  expect(create.mock.lastCall?.[1].aborted).toBe(true);
  expect(screen.getByRole('heading', { level: 1, name: title })).toBeInTheDocument();
  expect(createWrapper().findFlashbar()?.getElement()).toHaveTextContent('The target is now Replacement.');
  expect(screen.queryByText(/created\./)).not.toBeInTheDocument();
  expect(get).not.toHaveBeenCalled();
});
