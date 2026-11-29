import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useRef } from 'react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import type { AreaConnection } from '../../../components/emulator-line';
import { creationDateText } from '../../../components/format-date';
import { PageFlashContext, type PageFlash } from '../../../components/page-flash';
import { PageResourcesContext } from '../../../components/page-resources';
import { deleteUserPoolClient, describeUserPoolClient, type ClientRead, type UserPoolClient } from '../clients-api';
import { describeUserPool, type PoolRead } from '../pool-api';
import { ClientPage } from './client-page';

vi.mock('../clients-api', async (load) => ({
  ...(await load<typeof import('../clients-api')>()),
  describeUserPoolClient: vi.fn(),
  deleteUserPoolClient: vi.fn(),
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
});

function openPage(clientId = ID, result: AreaConnection['result'] = CONNECTED) {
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
                params={{ pool_id: POOL, client_id: clientId }}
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

const heading = () => screen.findByRole('heading', { level: 1, name: 'Web app' });
const button = (name: string) => screen.getByRole('button', { name });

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
    expect(document.title).not.toContain(SECRET);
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

  it('says "User pool not found" when the pool is gone, and reads no client', async () => {
    describePool.mockResolvedValue({ kind: 'not-found' });
    openPage();
    expect((await screen.findAllByText('User pool not found')).length).toBeGreaterThan(0);
    expect(describeClient).not.toHaveBeenCalled();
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
  async function confirmDelete() {
    await heading();
    fireEvent.click(button('Delete'));
    const input = await screen.findByPlaceholderText('delete');
    fireEvent.change(input, { target: { value: 'delete' } });
    const dialogDelete = screen.getAllByRole('button', { name: 'Delete' }).at(-1);
    if (dialogDelete === undefined) throw new Error('No delete button');
    fireEvent.click(dialogDelete);
  }

  it('names the client and its id, and "Cancel" closes the dialog', async () => {
    describeClient.mockResolvedValue(found());
    openPage();
    await heading();
    fireEvent.click(button('Delete'));
    expect(await screen.findByText(/To confirm, type delete\./)).toBeInTheDocument();
    expect(document.body).toHaveTextContent(`Client ID ${ID}`);
    expect(document.body).toHaveTextContent('Delete user pool client Web app?');
    fireEvent.click(button('Cancel'));
    await waitFor(() => expect(screen.queryByPlaceholderText('delete')).not.toBeInTheDocument());
  });

  it('deleted, hands S8 of the pool over with "User pool client {name} deleted." and asks for no read of the client after it', async () => {
    describeClient.mockResolvedValue(found());
    const { handOver } = openPage();
    await confirmDelete();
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
    await confirmDelete();
    expect(await screen.findByText(/Could not delete\./)).toBeInTheDocument();
    expect(handOver).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { level: 1, name: 'Web app' })).toBeInTheDocument();
  });

  it('(501) keeps the dialog with "Not implemented by the emulator" and DeleteUserPoolClient, the action disabled, "Delete" still on the page, and disabled when opened again', async () => {
    describeClient.mockResolvedValue(found());
    remove.mockRejectedValue(new RequestError({ kind: 'not-implemented', operation: 'DeleteUserPoolClient' }));
    const { handOver } = openPage();
    await confirmDelete();
    expect(await screen.findByText('Not implemented by the emulator')).toBeInTheDocument();
    expect(screen.getByText(/DeleteUserPoolClient/)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Delete' }).at(-1)).toBeDisabled();
    expect(handOver).not.toHaveBeenCalled();
    fireEvent.click(button('Cancel'));
    await waitFor(() => expect(screen.queryByPlaceholderText('delete')).not.toBeInTheDocument());
    fireEvent.click(button('Delete'));
    await screen.findByText('Not implemented by the emulator');
    expect(screen.getAllByRole('button', { name: 'Delete' }).at(-1)).toBeDisabled();
    expect(remove).toHaveBeenCalledTimes(1);
  });
});
