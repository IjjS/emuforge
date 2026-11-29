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
import { creationDateText } from '../../../components/format-date';
import { PageFlashContext, type PageFlash } from '../../../components/page-flash';
import { PageResourcesContext } from '../../../components/page-resources';
import type { TokenPage } from '../../../components/use-token-listing';
import {
  deleteUserPoolClient,
  describeUserPoolClient,
  listUserPoolClients,
  type ClientRead,
  type ClientRow,
  type UserPoolClient,
} from '../clients-api';
import { describeUserPool, type PoolRead } from '../pool-api';
import { ClientPage } from './client-page';

vi.mock('../clients-api', async (load) => ({
  ...(await load<typeof import('../clients-api')>()),
  describeUserPoolClient: vi.fn(),
  deleteUserPoolClient: vi.fn(),
  listUserPoolClients: vi.fn(),
}));
vi.mock('../pool-api', async (load) => ({
  ...(await load<typeof import('../pool-api')>()),
  describeUserPool: vi.fn(),
}));

const ENGINE = 'http://127.0.0.1:8437';
const EMULATOR = { port: 9437, endpoint: 'https://127.0.0.1:9437' };
const CONNECTED: AreaConnection['result'] = { kind: 'connected', checkedAt: 0, emulator: EMULATOR };
const POOL = 'us-east-1_abc123';
const ID = 'abc123def456';
const SECRET = 'S3cr3t-0123456789-value';
const describeClient = vi.mocked(describeUserPoolClient);
const remove = vi.mocked(deleteUserPoolClient);
const describePool = vi.mocked(describeUserPool);
const listClients = vi.mocked(listUserPoolClients);
const ui = createWrapper();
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
const created = new Date('2026-11-29T01:02:03.000Z');
const base: UserPoolClient = {
  id: ID,
  name: 'Web app',
  created,
  lastModified: created,
  flows: ['ALLOW_REFRESH_TOKEN_AUTH', 'ALLOW_USER_SRP_AUTH', 'ALLOW_ADMIN_USER_PASSWORD_AUTH'],
  accessTokenValidity: 10,
  refreshTokenValidity: 30,
  units: { accessToken: 'minutes' },
  callbackUrls: [],
  logoutUrls: [],
  oauthFlows: [],
  oauthScopes: [],
  identityProviders: [],
};
const found = (patch: Partial<UserPoolClient> = {}): ClientRead => ({ kind: 'found', client: { ...base, ...patch } });

beforeEach(() => {
  describeClient.mockReset();
  remove.mockReset().mockResolvedValue(undefined);
  describePool.mockReset().mockResolvedValue(poolFound);
  listClients.mockReset().mockResolvedValue({ items: [] });
});

function openPage(clientId = ID, result: AreaConnection['result'] = CONNECTED, poolId = POOL) {
  const resources = vi.fn();
  const handOver = vi.fn<PageFlash['handOver']>();
  function Area() {
    const root = useRef<HTMLDivElement>(null);
    return (
      <AreaRootContext.Provider value={root}>
        <div ref={root}>
          <PageResourcesContext.Provider value={resources}>
            <PageFlashContext.Provider value={{ show: vi.fn(), handOver }}>
              <ClientPage
                connection={{ engineOrigin: ENGINE, result }}
                params={{ pool_id: poolId, client_id: clientId }}
              />
            </PageFlashContext.Provider>
          </PageResourcesContext.Provider>
        </div>
      </AreaRootContext.Provider>
    );
  }
  const view = render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <Area />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return { ...view, resources, handOver };
}

const headerOf = () => ui.findContentLayout()?.findHeader()?.findHeader();
const heading = () =>
  waitFor(() => {
    const text = headerOf()?.findHeadingText().getElement();
    if (text?.textContent !== 'Web app') throw new Error('The client is not shown');
    return text;
  });
const button = (name: string) => screen.getByRole('button', { name });

function headerButton(label: string) {
  const found = headerOf()
    ?.findActions()
    ?.findAllButtons()
    .find(
      (candidate) =>
        (candidate.getElement().getAttribute('aria-label') ?? candidate.getElement().textContent) === label,
    );
  if (!found) throw new Error(`The header has no ${label}`);
  return found.getElement();
}

describe('the client', () => {
  it('shows loading, then the client titled by its name, with the notice word "user pool clients"', async () => {
    describeClient.mockResolvedValue(found());
    const { resources } = openPage();
    expect(resources).toHaveBeenCalledWith({ word: 'user pool clients' });
    expect(screen.getByText('Loading user pool')).toBeInTheDocument();
    expect(await heading()).toBeInTheDocument();
    expect(describeClient).toHaveBeenCalledExactlyOnceWith(ENGINE, POOL, ID, expect.any(AbortSignal));
  });

  it("shows the id with a copy control, the dates, each flow's word and the three validities with their units", async () => {
    describeClient.mockResolvedValue(found({ idTokenValidity: 1, units: { accessToken: 'minutes', idToken: 'days' } }));
    const { container } = openPage();
    await heading();
    expect(container).toHaveTextContent(ID);
    expect(screen.getByRole('button', { name: 'Copy Client ID' })).toBeInTheDocument();
    expect(container).toHaveTextContent(creationDateText(created));
    expect(container).toHaveTextContent('Refresh token');
    expect(container).toHaveTextContent('User SRP');
    expect(container).toHaveTextContent('Admin user password');
    expect(container).toHaveTextContent('Access token validity10 minutes');
    expect(container).toHaveTextContent('ID token validity1 day');
    expect(container).toHaveTextContent('Refresh token validity30 days');
  });

  it('shows each flow as the forms do, its word with its ALLOW_ value', async () => {
    describeClient.mockResolvedValue(found());
    const { container } = openPage();
    await heading();
    expect(container).toHaveTextContent('User SRPALLOW_USER_SRP_AUTH');
    expect(container).toHaveTextContent('Admin user passwordALLOW_ADMIN_USER_PASSWORD_AUTH');
  });

  it("shows an unset validity as the emulator's default, the access token's with its 1 hour and no value for the others", async () => {
    const lacking: UserPoolClient = { ...base };
    delete lacking.accessTokenValidity;
    delete lacking.refreshTokenValidity;
    describeClient.mockResolvedValue({ kind: 'found', client: lacking });
    const { container } = openPage();
    await heading();
    expect(container).toHaveTextContent(
      "Access token validityNot set: the emulator's default (tokens then expire in 1 hour)",
    );
    expect(container).toHaveTextContent("ID token validityNot set: the emulator's default");
    expect(container).toHaveTextContent("Refresh token validityNot set: the emulator's default");
    expect(container.textContent?.match(/expire in/g)).toHaveLength(1);
  });

  it('shows, when set, the URLs, OAuth flows and scopes, identity providers, session validity, revocation and rotation with its grace period', async () => {
    describeClient.mockResolvedValue(
      found({
        callbackUrls: ['https://example.com/cb'],
        logoutUrls: ['https://example.com/out'],
        defaultRedirectUri: 'https://example.com/cb',
        oauthFlows: ['code'],
        oauthScopes: ['openid', 'email'],
        identityProviders: ['COGNITO'],
        authSessionValidity: 5,
        tokenRevocation: true,
        rotation: 'ENABLED',
        rotationGraceSeconds: 20,
      }),
    );
    const { container } = openPage();
    await heading();
    for (const text of [
      'https://example.com/cb',
      'https://example.com/out',
      'code',
      'openid, email',
      'COGNITO',
      'Session validity5 minutes',
      'Token revocationOn',
      'Refresh token rotationOn (retry grace period 20 seconds)',
    ]) {
      expect(container).toHaveTextContent(text);
    }
  });

  it('shows none of those settings when the client has none of them', async () => {
    describeClient.mockResolvedValue(found());
    const { container } = openPage();
    await heading();
    for (const text of [
      'Callback URLs',
      'Logout URLs',
      'OAuth scopes',
      'Identity providers',
      'Refresh token rotation',
    ]) {
      expect(container).not.toHaveTextContent(text);
    }
  });

  it('links "Edit" to S11 and "Refresh" reads the client again', async () => {
    describeClient.mockResolvedValue(found());
    openPage();
    await heading();
    expect(screen.getByRole('link', { name: 'Edit' })).toHaveAttribute(
      'href',
      `/aws/cognito/user-pools/${POOL}/clients/${ID}/edit`,
    );
    fireEvent.click(button('Refresh'));
    await waitFor(() => expect(describeClient).toHaveBeenCalledTimes(2));
  });
});

describe('the secret', () => {
  it('is drawn by the secret part: "Show" shows it, nothing else on the page holds it', async () => {
    describeClient.mockResolvedValue(found({ secret: SECRET }));
    const { container, handOver } = openPage();
    await heading();
    expect(container).toHaveTextContent('Client secretHidden');
    expect(container).not.toHaveTextContent(SECRET);
    fireEvent.click(button('Show'));
    expect(container).toHaveTextContent(SECRET);
    fireEvent.click(button('Hide'));
    expect(container).not.toHaveTextContent(SECRET);
    expect(handOver).not.toHaveBeenCalled();
  });

  it('says "None" with no "Show" when the client has no secret', async () => {
    describeClient.mockResolvedValue(found());
    const { container } = openPage();
    await heading();
    expect(container).toHaveTextContent('Client secretNone');
    expect(screen.queryByRole('button', { name: 'Show' })).not.toBeInTheDocument();
  });

  it('is hidden again after the page is left and opened again', async () => {
    describeClient.mockResolvedValue(found({ secret: SECRET }));
    const first = openPage();
    await heading();
    fireEvent.click(button('Show'));
    expect(first.container).toHaveTextContent(SECRET);
    first.unmount();
    const second = openPage();
    await heading();
    expect(second.container).not.toHaveTextContent(SECRET);
  });
});

describe('what is not a client', () => {
  it('says "User pool client not found" when the emulator does not hold the client', async () => {
    describeClient.mockResolvedValue({ kind: 'not-found' });
    openPage();
    expect((await screen.findAllByText('User pool client not found')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('link', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'User pool clients' })).toHaveAttribute(
      'href',
      `/aws/cognito/user-pools/${POOL}/clients`,
    );
  });

  it('says "User pool client not found" with nothing sent for an id that is not of a client id\'s form', async () => {
    openPage('a b');
    expect((await screen.findAllByText('User pool client not found')).length).toBeGreaterThan(0);
    expect(describeClient).not.toHaveBeenCalled();
  });

  it('says "User pool not found" when the emulator does not hold the pool, and reads no client', async () => {
    describePool.mockResolvedValue({ kind: 'not-found' });
    openPage();
    expect((await screen.findAllByText('User pool not found')).length).toBeGreaterThan(0);
    expect(describeClient).not.toHaveBeenCalled();
  });

  it('says "User pool not found" for a pool id of no form, with nothing read', async () => {
    openPage(ID, CONNECTED, 'create');
    expect((await screen.findAllByText('User pool not found')).length).toBeGreaterThan(0);
    expect(describePool).not.toHaveBeenCalled();
    expect(describeClient).not.toHaveBeenCalled();
  });

  it('shows "Loading user pool" while the pool is read and the pool read\'s failure with "Retry"', async () => {
    describePool.mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation: 'DescribeUserPool' }));
    describeClient.mockResolvedValue(found());
    openPage();
    expect(screen.getByText('Loading user pool')).toBeInTheDocument();
    expect(await screen.findByText('Not implemented by the emulator')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await heading();
  });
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
    'Not started on port 9437',
  ],
  [
    'the emulator not answering',
    { kind: 'emulator-did-not-answer', operation, message: '' },
    unreachable('timeout'),
    'Not answering at https://127.0.0.1:9437',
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
  await heading();
  expect(describeClient).toHaveBeenCalledTimes(2);
});

describe('"Delete"', () => {
  async function openDelete() {
    await heading();
    fireEvent.click(headerButton('Delete'));
    return waitFor(() => {
      const modal = ui.findModal();
      if (!modal?.isVisible()) throw new Error('Delete confirmation is missing');
      return modal;
    });
  }

  type DeleteModal = Awaited<ReturnType<typeof openDelete>>;

  function modalButton(modal: DeleteModal, label: string) {
    const found = modal
      .findFooter()
      ?.findAllButtons()
      .find((candidate) => candidate.findTextRegion()?.getElement().textContent === label);
    if (!found) throw new Error(`Delete confirmation has no ${label}`);
    return found.getElement();
  }

  function confirm(modal: DeleteModal) {
    const field = modal.findContent().findInput()?.findNativeInput().getElement();
    if (!field) throw new Error('Delete confirmation field is missing');
    fireEvent.change(field, { target: { value: 'delete' } });
    fireEvent.click(modalButton(modal, 'Delete'));
  }

  it('names the client and its id, and "Cancel" closes the dialog', async () => {
    describeClient.mockResolvedValue(found());
    openPage();
    const modal = await openDelete();
    expect(modal.getElement()).toHaveAccessibleName('Delete user pool client Web app?');
    expect(modal.findContent().getElement()).toHaveTextContent(`Client ID ${ID}`);
    expect(modal.findContent().getElement()).toHaveTextContent('To confirm, type delete.');
    fireEvent.click(modalButton(modal, 'Cancel'));
    await waitFor(() => expect(ui.findModal()).toBeNull());
  });

  it('deleted, hands S8 of the pool over with "User pool client {name} deleted." and asks for no read of the client after it', async () => {
    describeClient.mockResolvedValue(found());
    const { handOver } = openPage();
    confirm(await openDelete());
    await waitFor(() => expect(handOver).toHaveBeenCalledOnce());
    expect(remove).toHaveBeenCalledExactlyOnceWith(ENGINE, POOL, ID, expect.any(AbortSignal));
    const [path, items] = handOver.mock.calls[0] ?? [];
    expect(path).toBe(`/aws/cognito/user-pools/${POOL}/clients`);
    expect(items?.[0].type).toBe('success');
    const { container } = render(<>{items?.[0].content}</>);
    expect(container).toHaveTextContent('User pool client Web app deleted.');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(describeClient).toHaveBeenCalledTimes(1);
  });

  it('refused, keeps the dialog with the reason and the page unchanged', async () => {
    describeClient.mockResolvedValue(found());
    remove.mockRejectedValue(
      new RequestError({
        kind: 'other',
        operation: 'DeleteUserPoolClient',
        code: 'InternalErrorException',
        message: 'Could not delete.',
      }),
    );
    const { handOver } = openPage();
    const modal = await openDelete();
    confirm(modal);
    await waitFor(() => expect(modal.findContent().findAlert()?.getElement()).toHaveTextContent('Could not delete.'));
    expect(modal.findContent().findAlert()?.getElement()).toHaveTextContent('DeleteUserPoolClient failed');
    expect(handOver).not.toHaveBeenCalled();
    expect(headerOf()?.findHeadingText().getElement()).toHaveTextContent('Web app');
  });

  it('(501) keeps the dialog with "Not implemented by the emulator" and DeleteUserPoolClient, the action disabled, "Delete" still on the page, and disabled when opened again', async () => {
    describeClient.mockResolvedValue(found());
    remove.mockRejectedValue(new RequestError({ kind: 'not-implemented', operation: 'DeleteUserPoolClient' }));
    const { handOver } = openPage();
    const first = await openDelete();
    confirm(first);
    await waitFor(() =>
      expect(first.findContent().findAlert()?.findHeader()?.getElement()).toHaveTextContent(
        'Not implemented by the emulator',
      ),
    );
    expect(first.findContent().findAlert()?.getElement()).toHaveTextContent('DeleteUserPoolClient');
    expect(modalButton(first, 'Delete')).toBeDisabled();
    expect(handOver).not.toHaveBeenCalled();
    fireEvent.click(modalButton(first, 'Cancel'));
    await waitFor(() => expect(ui.findModal()).toBeNull());
    expect(headerButton('Delete')).toBeEnabled();
    fireEvent.click(headerButton('Delete'));
    const again = await waitFor(() => {
      const modal = ui.findModal();
      if (!modal?.isVisible()) throw new Error('Delete confirmation is missing');
      return modal;
    });
    expect(again.findContent().findAlert()?.getElement()).toHaveTextContent(
      'The emulator answered 501 Not Implemented for DeleteUserPoolClient.',
    );
    expect(modalButton(again, 'Delete')).toBeDisabled();
    confirm(again);
    expect(remove).toHaveBeenCalledTimes(1);
    expect(handOver).not.toHaveBeenCalled();
  });
});

describe('in the area: the hand-over of a deleted client and the secret', () => {
  const NEXT = { items: [{ id: 'zzz999', name: 'Other app' }] satisfies ClientRow[] };

  beforeEach(() => {
    vi.stubGlobal('matchMedia', (media: string) => ({
      media,
      matches: false,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
  });

  afterEach(() => vi.unstubAllGlobals());

  function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (error: Error) => void;
    const promise = new Promise<T>((done, fail) => {
      resolve = done;
      reject = fail;
    });
    return { promise, resolve, reject };
  }

  function openArea() {
    const titles = vi.fn<(title: string) => void>();
    const start = `/aws/cognito/user-pools/${POOL}/clients/${ID}`;
    function Area() {
      const { pathname } = useLocation();
      return (
        <AreaLayout
          connection={{ engineOrigin: ENGINE, result: CONNECTED }}
          headerSelector="#studio-header"
          onContentTarget={vi.fn()}
          onPageTitle={titles}
          routeChanges={pathname === start ? 0 : 1}
        />
      );
    }
    render(
      <MemoryRouter initialEntries={[start]}>
        <QueryClientProvider client={new QueryClient()}>
          <Area />
        </QueryClientProvider>
      </MemoryRouter>,
    );
    return titles;
  }

  const flash = () => ui.findFlashbar()?.findItemsByType('success')[0]?.findContent()?.getElement();
  const crumbs = () => ui.findBreadcrumbGroup()?.getElement().textContent;
  const lastCrumb = () => ui.findBreadcrumbGroup()?.findBreadcrumbLinks().at(-1)?.getElement().textContent;

  async function deleteIt() {
    await heading();
    fireEvent.click(headerButton('Delete'));
    const modal = await waitFor(() => {
      const open = ui.findModal();
      if (!open?.isVisible()) throw new Error('Delete confirmation is missing');
      return open;
    });
    const field = modal.findContent().findInput()?.findNativeInput().getElement();
    const action = modal
      .findFooter()
      ?.findAllButtons()
      .find((candidate) => candidate.findTextRegion()?.getElement().textContent === 'Delete');
    if (!field || !action) throw new Error('Delete confirmation controls are missing');
    fireEvent.change(field, { target: { value: 'delete' } });
    fireEvent.click(action.getElement());
  }

  it('deleted: S8 opens with the flash, which stays while the pool answers and then the list', async () => {
    describeClient.mockResolvedValue(found());
    const pool = deferred<PoolRead>();
    const list = deferred<TokenPage<ClientRow>>();
    describePool.mockResolvedValueOnce(poolFound).mockReturnValueOnce(pool.promise);
    listClients.mockReturnValueOnce(list.promise);
    openArea();
    await deleteIt();
    await waitFor(() => expect(lastCrumb()).toBe('User pool clients'));
    await waitFor(() => expect(describePool).toHaveBeenCalledTimes(2));
    expect(remove).toHaveBeenCalledExactlyOnceWith(ENGINE, POOL, ID, expect.any(AbortSignal));
    expect(flash()).toHaveTextContent('User pool client Web app deleted.');
    expect(ui.findModal()).toBeNull();
    expect(listClients).not.toHaveBeenCalled();
    await act(async () => pool.resolve(poolFound));
    await waitFor(() => expect(listClients).toHaveBeenCalledOnce());
    expect(flash()).toHaveTextContent('User pool client Web app deleted.');
    await act(async () => list.resolve(NEXT));
    await waitFor(() => expect(ui.findTable()?.findRows()).toHaveLength(1));
    expect(flash()).toHaveTextContent('User pool client Web app deleted.');
  });

  it('deleted while the list read refuses: the flash stays with the failure shown', async () => {
    describeClient.mockResolvedValue(found());
    listClients.mockRejectedValueOnce(
      new RequestError({ kind: 'access-denied', operation: 'ListUserPoolClients', message: 'Read refused' }),
    );
    openArea();
    await deleteIt();
    await waitFor(() => expect(ui.findTable()?.findEmptySlot()?.getElement()).toHaveTextContent('Read refused'));
    expect(flash()).toHaveTextContent('User pool client Web app deleted.');
  });

  it('holds the secret in no title, no crumb and no flash, shown or hidden, before and after the delete', async () => {
    describeClient.mockResolvedValue(found({ secret: SECRET }));
    const titles = openArea();
    await heading();
    expect(titles).toHaveBeenCalled();
    expect(crumbs()).toContain(ID);
    fireEvent.click(button('Show'));
    expect(document.body).toHaveTextContent(SECRET);
    for (const title of titles.mock.calls.map(([text]) => text)) expect(title).not.toContain(SECRET);
    expect(crumbs()).not.toContain(SECRET);
    expect(ui.findFlashbar()).toBeNull();
    await deleteIt();
    await waitFor(() => expect(flash()).toHaveTextContent('User pool client Web app deleted.'));
    expect(flash()?.textContent).not.toContain(SECRET);
    expect(crumbs()).not.toContain(SECRET);
    for (const title of titles.mock.calls.map(([text]) => text)) expect(title).not.toContain(SECRET);
    expect(document.body).not.toHaveTextContent(SECRET);
  });
});
