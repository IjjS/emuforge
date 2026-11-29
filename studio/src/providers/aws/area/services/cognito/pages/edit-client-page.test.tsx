import type { UserPoolClientType } from '@aws-sdk/client-cognito-identity-provider';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useRef } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import { AreaLayout } from '../../../area-layout';
import { AreaRootContext } from '../../../area-root';
import type { AreaConnection } from '../../../components/emulator-line';
import { PageFlashContext, type PageFlash } from '../../../components/page-flash';
import { PageResourcesContext } from '../../../components/page-resources';
import { clientOf, describeUserPoolClient, type ClientRead } from '../clients-api';
import { describeUserPool, type PoolRead } from '../pool-api';
import { readClientForSave, updateUserPoolClient, type ClientSaveRead } from '../update-client-api';
import { EditClientPage } from './edit-client-page';

vi.mock('../clients-api', async (load) => ({
  ...(await load<typeof import('../clients-api')>()),
  describeUserPoolClient: vi.fn(),
}));
vi.mock('../pool-api', async (load) => ({
  ...(await load<typeof import('../pool-api')>()),
  describeUserPool: vi.fn(),
}));
vi.mock('../update-client-api', async (load) => ({
  ...(await load<typeof import('../update-client-api')>()),
  readClientForSave: vi.fn(),
  updateUserPoolClient: vi.fn(),
}));

const ENGINE = 'http://127.0.0.1:8438';
const EMULATOR = { port: 9438, endpoint: 'https://127.0.0.1:9438' };
const CONNECTED: AreaConnection['result'] = { kind: 'connected', checkedAt: 0, emulator: EMULATOR };
const POOL = 'us-east-1_abc123';
const ID = 'abc123def456';
const SECRET = 'S3cr3t-0123456789-value';
const EDIT_PATH = `/aws/cognito/user-pools/${POOL}/clients/${ID}/edit`;
const CLIENT_PATH = `/aws/cognito/user-pools/${POOL}/clients/${ID}`;
const ROTATION =
  'Refresh token rotation is on for this user pool client, and the emulator refuses ALLOW_REFRESH_TOKEN_AUTH with it. Remove that flow to save.';
const describeClient = vi.mocked(describeUserPoolClient);
const describePool = vi.mocked(describeUserPool);
const saveRead = vi.mocked(readClientForSave);
const update = vi.mocked(updateUserPoolClient);
const poolFound: PoolRead = {
  kind: 'found',
  pool: {
    id: POOL,
    name: 'Orders pool',
    passwordPolicy: {},
    usernameAttributes: [],
    aliasAttributes: [],
    autoVerifiedAttributes: [],
    tags: {},
    schema: [],
  },
};

function source(patch: Partial<UserPoolClientType> = {}): UserPoolClientType {
  return {
    UserPoolId: POOL,
    ClientId: ID,
    ClientName: 'Web app',
    ClientSecret: SECRET,
    ExplicitAuthFlows: ['ALLOW_USER_SRP_AUTH', 'ALLOW_CUSTOM_AUTH'],
    AccessTokenValidity: 10,
    RefreshTokenValidity: 30,
    TokenValidityUnits: { AccessToken: 'minutes' },
    ReadAttributes: ['email'],
    CallbackURLs: ['https://app.example/cb'],
    EnableTokenRevocation: true,
    RefreshTokenRotation: { Feature: 'DISABLED' },
    ...patch,
  };
}

const found = (patch: Partial<UserPoolClientType> = {}): ClientRead => ({
  kind: 'found',
  client: clientOf(source(patch), ID),
});
const atSave = (patch: Partial<UserPoolClientType> = {}): ClientSaveRead => ({ kind: 'found', source: source(patch) });

beforeEach(() => {
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  describePool.mockReset().mockResolvedValue(poolFound);
  describeClient.mockReset().mockResolvedValue(found());
  saveRead.mockReset().mockResolvedValue(atSave());
  update.mockReset().mockResolvedValue(undefined);
});

afterEach(() => vi.unstubAllGlobals());

function openPage(clientId = ID, result: AreaConnection['result'] = CONNECTED, poolId = POOL) {
  const resources = vi.fn();
  const handOver = vi.fn<PageFlash['handOver']>();
  const at = `/aws/cognito/user-pools/${poolId}/clients/${clientId}/edit`;
  function Area() {
    const root = useRef<HTMLDivElement>(null);
    const { pathname } = useLocation();
    return (
      <AreaRootContext.Provider value={root}>
        <div ref={root}>
          <div data-testid="path">{pathname}</div>
          <PageResourcesContext.Provider value={resources}>
            <PageFlashContext.Provider value={{ show: vi.fn(), handOver }}>
              {pathname === at && (
                <EditClientPage
                  connection={{ engineOrigin: ENGINE, result }}
                  params={{ pool_id: poolId, client_id: clientId }}
                />
              )}
            </PageFlashContext.Provider>
          </PageResourcesContext.Provider>
        </div>
      </AreaRootContext.Provider>
    );
  }
  const view = render(
    <MemoryRouter initialEntries={[at]}>
      <QueryClientProvider client={new QueryClient()}>
        <Area />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return { ...view, resources, handOver };
}

const name = () => screen.getByRole('textbox', { name: /User pool client name/ });
const access = () => screen.getByRole('textbox', { name: 'Access token validity number' });
const refresh = () => screen.getByRole('textbox', { name: 'Refresh token validity number' });
const save = () => screen.getByRole('button', { name: 'Save changes' });
const path = () => screen.getByTestId('path').textContent;
const page = createWrapper(document.body);
const heading = () => page.findHeader()?.findHeadingText().getElement().textContent;
function fieldOf(label: string) {
  const field = page.findAllFormFields().find((item) => item.findLabel()?.getElement().textContent === label);
  if (!field) throw new Error(`No form field ${label}`);
  return field;
}
const errorAt = (label: string) => fieldOf(label).findError()?.getElement().textContent;
function alertOf() {
  const alert = page.findAlert();
  if (!alert) throw new Error('No alert');
  return { header: alert.findHeader()?.getElement().textContent, content: alert.findContent().getElement() };
}
const modalOf = () => page.findModal();
const modalButton = (label: string) => {
  const button = modalOf()
    ?.findFooter()
    ?.findAllButtons()
    .find((item) => item.findTextRegion()?.getElement().textContent === label);
  if (!button) throw new Error(`No dialog button ${label}`);
  return button.getElement();
};
const opened = () => screen.findByRole('button', { name: 'Save changes' });
const flows = () => {
  const multiselect = createWrapper(document.body).findMultiselect();
  if (!multiselect) throw new Error('No flows field');
  return multiselect;
};
const toggleFlow = (value: string) => {
  flows().openDropdown();
  flows().selectOptionByValue(value);
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

describe('under the pool gate', () => {
  it('shows "Loading user pool" while the pool is read', () => {
    describePool.mockReturnValue(new Promise(() => undefined));
    openPage();
    expect(screen.getByText('Loading user pool')).toBeInTheDocument();
    expect(heading()).toBe('Edit user pool client');
  });

  it('shows "User pool not found" for a pool the emulator does not hold, and reads no client', async () => {
    describePool.mockResolvedValue({ kind: 'not-found' });
    openPage();
    expect((await screen.findAllByText('User pool not found')).length).toBeGreaterThan(0);
    expect(describeClient).not.toHaveBeenCalled();
  });

  it('shows "User pool not found" for a pool id of no form, and sends nothing', async () => {
    openPage(ID, CONNECTED, 'not-an-id');
    expect((await screen.findAllByText('User pool not found')).length).toBeGreaterThan(0);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(describePool).not.toHaveBeenCalled();
    expect(describeClient).not.toHaveBeenCalled();
  });

  it("shows the pool read's failure with Retry", async () => {
    describePool.mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation: 'DescribeUserPool' }));
    openPage();
    expect(await screen.findByText('Not implemented by the emulator')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await opened()).toBeInTheDocument();
  });

  it('shows loading while the client is read, with no form', () => {
    describeClient.mockReturnValue(new Promise(() => undefined));
    openPage();
    return screen.findByText('Loading user pool client').then((loading) => {
      expect(loading).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
    });
  });
});

it('opens titled "Edit user pool client" with the notice word, the fields from the client, the secret said and never shown, and the sentence of what a save sends', async () => {
  const { resources, container } = openPage();
  await opened();
  expect(resources).toHaveBeenCalledWith({ word: 'user pool clients' });
  expect(heading()).toBe('Edit user pool client');
  expect(
    screen.getByText('Saving sends every setting of the user pool client, the ones not on this form as they are now.'),
  ).toBeInTheDocument();
  expect(name()).toHaveValue('Web app');
  expect(access()).toHaveValue('10');
  expect(refresh()).toHaveValue('30');
  expect(screen.getByRole('textbox', { name: 'ID token validity number' })).toHaveValue('');
  const units = createWrapper(container).findAllSelects();
  expect(units.map((unit) => unit.findTrigger().getElement().textContent)).toEqual(['minutes', 'hours', 'days']);
  expect(
    flows()
      .findTokens()
      .map((token) => token.getElement().textContent),
  ).toEqual([expect.stringContaining('User SRP'), expect.stringContaining('Custom authentication')]);
  expect(screen.getByText('This client has a secret.')).toBeInTheDocument();
  expect(screen.queryByRole('checkbox', { name: /Generate a client secret/ })).not.toBeInTheDocument();
  expect(document.body.innerHTML).not.toContain(SECRET);
});

it('says "None" for a client without a secret', async () => {
  describeClient.mockResolvedValue(found({ ClientSecret: undefined }));
  openPage();
  await opened();
  expect(screen.getByText('None')).toBeInTheDocument();
});

describe("the client's read", () => {
  it('says "User pool client not found" when the emulator does not hold the client, with no form', async () => {
    describeClient.mockResolvedValue({ kind: 'not-found' });
    openPage();
    expect((await screen.findAllByText('User pool client not found')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
  });

  const unreachable = (reason: string): AreaConnection['result'] => ({
    kind: 'emulator-unreachable',
    checkedAt: 0,
    emulator: EMULATOR,
    reason,
    message: '',
  });
  const operation = 'DescribeUserPoolClient';
  const failures: [string, RequestFailure, AreaConnection['result'], string][] = [
    ['501', { kind: 'not-implemented', operation }, CONNECTED, '501 Not Implemented for DescribeUserPoolClient'],
    ['access denied', { kind: 'access-denied', operation, message: 'policy refusal' }, CONNECTED, 'policy refusal'],
    [
      'the emulator not started',
      { kind: 'emulator-did-not-answer', operation, message: '' },
      unreachable('not_started'),
      'Not started on port 9438',
    ],
    [
      'the emulator not answering',
      { kind: 'emulator-did-not-answer', operation, message: '' },
      unreachable('timeout'),
      'Not answering at https://127.0.0.1:9438',
    ],
    [
      'the engine not answering',
      { kind: 'engine-did-not-answer', operation },
      { kind: 'engine-unreachable', checkedAt: 0, lastEmulatorPort: EMULATOR.port },
      `The EmuForge engine at ${ENGINE} is not answering`,
    ],
    [
      'another refusal',
      { kind: 'other', operation, code: 'InternalErrorException', message: 'could not read' },
      CONNECTED,
      'InternalErrorException: could not read',
    ],
  ];

  it.each(failures)('shows %s in the read\'s place and "Retry" reads again', async (_, failure, connection, text) => {
    describeClient.mockRejectedValueOnce(new RequestError(failure)).mockResolvedValueOnce(found());
    const { container } = openPage(ID, connection);
    await waitFor(() => expect(container).toHaveTextContent(text));
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await opened();
    expect(describeClient).toHaveBeenCalledTimes(2);
  });
});

describe('a client with rotation on', () => {
  const on = {
    RefreshTokenRotation: { Feature: 'ENABLED' as const, RetryGracePeriodSeconds: 10 },
    ExplicitAuthFlows: ['ALLOW_REFRESH_TOKEN_AUTH' as const, 'ALLOW_USER_SRP_AUTH' as const],
  };

  it('shows the message at the flows from the start; saved so, the message stays and nothing is written', async () => {
    describeClient.mockResolvedValue(found(on));
    saveRead.mockResolvedValue(atSave(on));
    const { handOver } = openPage();
    await opened();
    expect(errorAt('Authentication flows')).toBe(ROTATION);
    fireEvent.change(name(), { target: { value: 'Renamed' } });
    fireEvent.click(save());
    await waitFor(() => expect(saveRead).toHaveBeenCalledOnce());
    await waitFor(() => expect(save()).not.toHaveAttribute('aria-disabled'));
    expect(errorAt('Authentication flows')).toBe(ROTATION);
    expect(update).not.toHaveBeenCalled();
    expect(handOver).not.toHaveBeenCalled();
    expect(name()).toHaveValue('Renamed');
  });

  it('saves with the refresh flow removed, rotation as read', async () => {
    describeClient.mockResolvedValue(found(on));
    saveRead.mockResolvedValue(atSave(on));
    openPage();
    await opened();
    toggleFlow('ALLOW_REFRESH_TOKEN_AUTH');
    expect(errorAt('Authentication flows')).toBeUndefined();
    fireEvent.click(save());
    await waitFor(() => expect(update).toHaveBeenCalledOnce());
    expect(update.mock.calls[0]?.[3]).toMatchObject({
      ExplicitAuthFlows: ['ALLOW_USER_SRP_AUTH'],
      RefreshTokenRotation: on.RefreshTokenRotation,
    });
  });
});

it('reads the client at the save, then sends UpdateUserPoolClient with what client-save gives, nothing written before the read answers', async () => {
  const read = deferred<ClientSaveRead>();
  saveRead.mockReturnValue(read.promise);
  openPage();
  await opened();
  fireEvent.change(access(), { target: { value: '20' } });
  fireEvent.click(save());
  await waitFor(() => expect(saveRead).toHaveBeenCalledExactlyOnceWith(ENGINE, POOL, ID, expect.any(AbortSignal)));
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(update).not.toHaveBeenCalled();
  read.resolve(atSave({ LogoutURLs: ['https://app.example/out'] }));
  await waitFor(() => expect(update).toHaveBeenCalledOnce());
  const [endpoint, poolId, clientId, input] = update.mock.calls[0] ?? [];
  expect([endpoint, poolId, clientId]).toEqual([ENGINE, POOL, ID]);
  expect(input).toEqual({
    ClientName: 'Web app',
    ExplicitAuthFlows: ['ALLOW_USER_SRP_AUTH', 'ALLOW_CUSTOM_AUTH'],
    AccessTokenValidity: 20,
    RefreshTokenValidity: 30,
    TokenValidityUnits: { AccessToken: 'minutes' },
    ReadAttributes: ['email'],
    CallbackURLs: ['https://app.example/cb'],
    LogoutURLs: ['https://app.example/out'],
    EnableTokenRevocation: true,
    RefreshTokenRotation: { Feature: 'DISABLED' },
  });
});

it('hands S10 over with "User pool client {name} saved.", the new name when it changed', async () => {
  const { handOver } = openPage();
  await opened();
  fireEvent.change(name(), { target: { value: 'Web renamed' } });
  fireEvent.click(save());
  await waitFor(() => expect(handOver).toHaveBeenCalledOnce());
  const [to, items] = handOver.mock.calls[0] ?? [];
  expect(to).toBe(CLIENT_PATH);
  expect(items?.[0].type).toBe('success');
  const { container } = render(<>{items?.[0].content}</>);
  expect(container).toHaveTextContent('User pool client Web renamed saved.');
  expect(container.innerHTML).not.toContain(SECRET);
});

it('shows a conflict with each field and "now {value}", keeps the entries, sends nothing, and saving again sends the developer\'s values', async () => {
  saveRead.mockResolvedValueOnce(atSave({ ClientName: 'Renamed outside', AccessTokenValidity: 15 }));
  const { handOver } = openPage();
  await opened();
  fireEvent.change(name(), { target: { value: 'Mine' } });
  fireEvent.change(access(), { target: { value: '25' } });
  fireEvent.click(save());
  await waitFor(() => expect(page.findAlert()).not.toBeNull());
  const conflict = alertOf();
  expect(conflict.header).toBe('This user pool client changed while you were editing it');
  expect([...conflict.content.querySelectorAll('li')].map((item) => item.textContent)).toEqual([
    'User pool client name (now Renamed outside)',
    'Access token validity (now 15 minutes)',
  ]);
  expect(update).not.toHaveBeenCalled();
  expect(handOver).not.toHaveBeenCalled();
  expect(name()).toHaveValue('Mine');
  expect(access()).toHaveValue('25');
  saveRead.mockResolvedValueOnce(atSave({ ClientName: 'Renamed outside', AccessTokenValidity: 15 }));
  fireEvent.click(save());
  await waitFor(() => expect(update).toHaveBeenCalledOnce());
  expect(update.mock.calls[0]?.[3]).toMatchObject({ ClientName: 'Mine', AccessTokenValidity: 25 });
});

it('shows an untouched field changed elsewhere with its new value after a conflict', async () => {
  saveRead.mockResolvedValueOnce(atSave({ ClientName: 'Renamed outside', RefreshTokenValidity: 60 }));
  openPage();
  await opened();
  fireEvent.change(name(), { target: { value: 'Mine' } });
  fireEvent.click(save());
  await waitFor(() => expect(page.findAlert()).not.toBeNull());
  expect(alertOf().header).toBe('This user pool client changed while you were editing it');
  expect(refresh()).toHaveValue('60');
});

describe("the save's read", () => {
  async function saveWith(read: () => void) {
    read();
    openPage();
    await opened();
    fireEvent.change(name(), { target: { value: 'Mine' } });
    fireEvent.click(save());
  }

  async function staysWithTheEntries() {
    expect(update).not.toHaveBeenCalled();
    expect(name()).toHaveValue('Mine');
    expect(save()).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(describePool).toHaveBeenCalledTimes(1);
    expect(describeClient).toHaveBeenCalledTimes(1);
  }

  it('finds the client gone → "User pool client not found" in the form, nothing sent', async () => {
    await saveWith(() => saveRead.mockResolvedValue({ kind: 'not-found' }));
    await waitFor(() => expect(page.findAlert()).not.toBeNull());
    expect(alertOf().header).toBe('User pool client not found');
    await staysWithTheEntries();
  });

  it('fails → the failure with DescribeUserPoolClient, nothing sent', async () => {
    await saveWith(() =>
      saveRead.mockRejectedValue(
        new RequestError({
          kind: 'other',
          operation: 'DescribeUserPoolClient',
          code: 'InternalErrorException',
          message: 'Broken.',
        }),
      ),
    );
    await waitFor(() => expect(page.findAlert()).not.toBeNull());
    const failed = alertOf();
    expect(failed.header).toBe('DescribeUserPoolClient failed');
    expect(failed.content).toHaveTextContent('InternalErrorException: Broken.');
    await staysWithTheEntries();
  });

  it('answers 501 → "Not implemented by the emulator" with DescribeUserPoolClient in the form\'s error, UpdateUserPoolClient not sent', async () => {
    await saveWith(() =>
      saveRead.mockRejectedValue(new RequestError({ kind: 'not-implemented', operation: 'DescribeUserPoolClient' })),
    );
    await waitFor(() => expect(page.findAlert()).not.toBeNull());
    const unavailable = alertOf();
    expect(unavailable.header).toBe('Not implemented by the emulator');
    expect(unavailable.content).toHaveTextContent('501 Not Implemented for DescribeUserPoolClient');
    await staysWithTheEntries();
  });
});

it.each([
  [
    'a name the rule refuses',
    () => fireEvent.change(name(), { target: { value: 'a/b' } }),
    () => name(),
    'User pool client name',
    'Use letters, digits, spaces and _ + = , . @ - only.',
  ],
  [
    'a validity out of its range',
    () => fireEvent.change(access(), { target: { value: '2' } }),
    () => access(),
    'Access token validity',
    'Enter a whole number that is from 5 minutes to 1 day.',
  ],
])(
  'shows the message of %s at its field, focuses it, and neither reads nor sends',
  async (_, fill, focused, label, message) => {
    openPage();
    await opened();
    fill();
    fireEvent.click(save());
    expect(focused()).toHaveFocus();
    expect(errorAt(label)).toBe(message);
    expect(saveRead).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  },
);

it("keeps every field and shows UpdateUserPoolClient with the emulator's reason when refused", async () => {
  update.mockRejectedValue(
    new RequestError({
      kind: 'other',
      operation: 'UpdateUserPoolClient',
      code: 'InvalidParameterException',
      message: 'Bad client.',
    }),
  );
  const { handOver } = openPage();
  await opened();
  fireEvent.change(name(), { target: { value: 'Mine' } });
  fireEvent.change(access(), { target: { value: '30' } });
  fireEvent.click(save());
  await waitFor(() => expect(page.findAlert()).not.toBeNull());
  const refused = alertOf();
  expect(refused.header).toBe('UpdateUserPoolClient failed');
  expect(refused.content).toHaveTextContent('InvalidParameterException: Bad client.');
  expect(name()).toHaveValue('Mine');
  expect(access()).toHaveValue('30');
  expect(save()).toBeEnabled();
  expect(handOver).not.toHaveBeenCalled();
});

it('answers 501 for UpdateUserPoolClient: stays with what was entered, names it, disables the action, shows no success', async () => {
  update.mockRejectedValue(new RequestError({ kind: 'not-implemented', operation: 'UpdateUserPoolClient' }));
  const { handOver } = openPage();
  await opened();
  fireEvent.change(name(), { target: { value: 'Mine' } });
  fireEvent.click(save());
  await waitFor(() => expect(page.findAlert()).not.toBeNull());
  const unavailable = alertOf();
  expect(unavailable.header).toBe('Not implemented by the emulator');
  expect(unavailable.content).toHaveTextContent('501 Not Implemented for UpdateUserPoolClient');
  expect(name()).toHaveValue('Mine');
  expect(save()).toBeDisabled();
  fireEvent.click(save());
  expect(update).toHaveBeenCalledTimes(1);
  expect(handOver).not.toHaveBeenCalled();
});

it('leaves "Cancel" at once for S10 with nothing changed', async () => {
  openPage();
  await opened();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(path()).toBe(CLIENT_PATH));
});

it('asks before "Cancel" discards a change: "Keep editing" keeps the form, "Discard" goes to S10', async () => {
  openPage();
  await opened();
  fireEvent.change(name(), { target: { value: 'Mine' } });
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(modalOf()).not.toBeNull());
  expect(modalOf()?.findHeader().getElement().textContent).toBe('Discard what you entered?');
  fireEvent.click(modalButton('Keep editing'));
  await waitFor(() => expect(modalOf()).toBeNull());
  expect(path()).toBe(EDIT_PATH);
  expect(name()).toHaveValue('Mine');
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(modalOf()).not.toBeNull());
  fireEvent.click(modalButton('Discard'));
  await waitFor(() => expect(path()).toBe(CLIENT_PATH));
});

describe('the hand-over to S10, through the area', () => {
  function Where() {
    return <output aria-label="Address">{useLocation().pathname}</output>;
  }
  const address = () => screen.getByLabelText('Address').textContent;

  function Layout() {
    // As Studio counts them: the area was opened by a route change once the address is no longer the form's.
    const { pathname } = useLocation();
    return (
      <AreaLayout
        connection={{ engineOrigin: ENGINE, result: CONNECTED }}
        headerSelector="#studio-header"
        onContentTarget={vi.fn()}
        onPageTitle={vi.fn()}
        routeChanges={pathname === EDIT_PATH ? 0 : 1}
      />
    );
  }

  function openInArea() {
    render(
      <MemoryRouter initialEntries={[EDIT_PATH]}>
        <QueryClientProvider client={new QueryClient()}>
          <Where />
          <Layout />
        </QueryClientProvider>
      </MemoryRouter>,
    );
  }

  function expectSaved() {
    const flash = page.findFlashbar()?.findItemsByType('success')[0]?.findContent();
    expect(flash?.getElement().textContent).toBe('User pool client Web renamed saved.');
    expect(flash?.getElement().innerHTML).not.toContain(SECRET);
  }

  async function saveRenamed() {
    await opened();
    fireEvent.change(name(), { target: { value: 'Web renamed' } });
    fireEvent.click(save());
  }

  it.each(['answers', 'fails'])(
    'opens S10 at its address with the flash, which stays while the pool and then the client read %s',
    async (outcome) => {
      const poolAgain = deferred<PoolRead>();
      const clientAgain = deferred<ClientRead>();
      describePool.mockResolvedValueOnce(poolFound).mockReturnValueOnce(poolAgain.promise);
      describeClient.mockResolvedValueOnce(found()).mockReturnValueOnce(clientAgain.promise);
      openInArea();
      await saveRenamed();
      await waitFor(() => expect(address()).toBe(CLIENT_PATH));
      expect(update).toHaveBeenCalledOnce();
      await waitFor(expectSaved);
      expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
      expect(screen.getByText('Loading user pool')).toBeInTheDocument();

      await act(async () => poolAgain.resolve(poolFound));
      await waitFor(() => expect(describeClient).toHaveBeenCalledTimes(2));
      expect(screen.getByText('Loading user pool client')).toBeInTheDocument();
      expectSaved();

      if (outcome === 'answers') {
        await act(async () => clientAgain.resolve(found({ ClientName: 'Web renamed' })));
        await waitFor(() => expect(screen.getByRole('link', { name: 'Edit' })).toBeInTheDocument());
      } else {
        await act(async () =>
          clientAgain.reject(new RequestError({ kind: 'not-implemented', operation: 'DescribeUserPoolClient' })),
        );
        await waitFor(() => expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument());
      }
      expectSaved();
    },
  );
});
