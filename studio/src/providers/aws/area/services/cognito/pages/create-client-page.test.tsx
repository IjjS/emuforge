import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useRef } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import { AreaLayout } from '../../../area-layout';
import { AreaRootContext } from '../../../area-root';
import type { AreaConnection } from '../../../components/emulator-line';
import { PageFlashContext, type PageFlash } from '../../../components/page-flash';
import { PageResourcesContext } from '../../../components/page-resources';
import { createUserPoolClient, describeUserPoolClient, type ClientRead } from '../clients-api';
import { describeUserPool, type PoolRead } from '../pool-api';
import { CreateClientPage } from './create-client-page';

vi.mock('../clients-api', async (load) => ({
  ...(await load<typeof import('../clients-api')>()),
  createUserPoolClient: vi.fn(),
  describeUserPoolClient: vi.fn(),
}));
vi.mock('../pool-api', async (load) => ({
  ...(await load<typeof import('../pool-api')>()),
  describeUserPool: vi.fn(),
}));

const ENGINE = 'http://127.0.0.1:8436';
const CONNECTED: AreaConnection['result'] = {
  kind: 'connected',
  checkedAt: 0,
  emulator: { port: 9436, endpoint: 'https://127.0.0.1:9436' },
};
const POOL = 'us-east-1_abc123';
const CREATE_PATH = `/aws/cognito/user-pools/${POOL}/clients/create`;
const create = vi.mocked(createUserPoolClient);
const describeClient = vi.mocked(describeUserPoolClient);
const ui = createWrapper();
const describe_ = vi.mocked(describeUserPool);
const found: PoolRead = {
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

beforeEach(() => {
  create.mockReset();
  describeClient.mockReset();
  describe_.mockReset().mockResolvedValue(found);
});

function renderPage(poolId = POOL) {
  const resources = vi.fn();
  const handOver = vi.fn<PageFlash['handOver']>();
  const startAt = `/aws/cognito/user-pools/${poolId}/clients/create`;
  function Area() {
    const root = useRef<HTMLDivElement>(null);
    const { pathname } = useLocation();
    return (
      <AreaRootContext.Provider value={root}>
        <div ref={root}>
          <div data-testid="path">{pathname}</div>
          <PageResourcesContext.Provider value={resources}>
            <PageFlashContext.Provider value={{ show: vi.fn(), handOver }}>
              {pathname === startAt && (
                <CreateClientPage
                  connection={{ engineOrigin: ENGINE, result: CONNECTED }}
                  params={{ pool_id: poolId }}
                />
              )}
            </PageFlashContext.Provider>
          </PageResourcesContext.Provider>
        </div>
      </AreaRootContext.Provider>
    );
  }
  render(
    <MemoryRouter initialEntries={[startAt]}>
      <QueryClientProvider client={new QueryClient()}>
        <Area />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return { resources, handOver };
}

const name = () => screen.findByRole('textbox', { name: /User pool client name/ });
const access = () => screen.getByRole('textbox', { name: 'Access token validity number' });
const submit = () => screen.getByRole('button', { name: 'Create user pool client' });
const path = () => screen.getByTestId('path').textContent;

function errorOf(label: string) {
  const field = ui.findAllFormFields().find((candidate) => candidate.findLabel()?.getElement().textContent === label);
  if (!field) throw new Error(`No field labelled ${label}`);
  return field.findError()?.getElement().textContent;
}

function modalButton(label: string) {
  const found = ui
    .findModal()
    ?.findFooter()
    ?.findAllButtons()
    .find((candidate) => candidate.findTextRegion()?.getElement().textContent === label);
  if (!found) throw new Error(`The dialog has no ${label}`);
  return found.getElement();
}

describe('under the pool gate', () => {
  it('shows loading, then the form; the pool is read once', async () => {
    renderPage();
    expect(screen.getByText('Loading user pool')).toBeInTheDocument();
    expect(await name()).toBeInTheDocument();
    expect(describe_).toHaveBeenCalledExactlyOnceWith(ENGINE, POOL, expect.any(AbortSignal));
  });

  it('shows "User pool not found" for a pool the emulator does not hold, with no form', async () => {
    describe_.mockResolvedValue({ kind: 'not-found' });
    renderPage();
    expect(await screen.findByText('User pool not found')).toBeInTheDocument();
    expect(describe_).toHaveBeenCalledOnce();
    expect(screen.queryByRole('textbox', { name: /User pool client name/ })).not.toBeInTheDocument();
  });

  it('shows "User pool not found" for a pool id of no form, with no form and nothing read', async () => {
    renderPage('create');
    expect((await screen.findAllByText('User pool not found')).length).toBeGreaterThan(0);
    expect(describe_).not.toHaveBeenCalled();
    expect(screen.queryByRole('textbox', { name: /User pool client name/ })).not.toBeInTheDocument();
  });

  it('shows the read\'s failure state with "Retry"', async () => {
    describe_.mockRejectedValue(new RequestError({ kind: 'not-implemented', operation: 'DescribeUserPool' }));
    renderPage();
    expect(await screen.findByText('Not implemented by the emulator')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });
});

it('opens with the title, the notice word and the starting values', async () => {
  const { resources } = renderPage();
  expect(await name()).toHaveValue('');
  expect(ui.findHeader()?.findHeadingText().getElement().textContent).toBe('Create user pool client');
  expect(resources).toHaveBeenCalledWith({ word: 'user pool clients' });
  expect(screen.getByRole('checkbox', { name: /Generate a client secret/ })).not.toBeChecked();
  expect(access()).toHaveValue('');
  expect(document.body).toHaveTextContent('Refresh token');
  expect(document.body).toHaveTextContent('User SRP');
});

it("shows the name rule's message and sends nothing for a name the rule refuses", async () => {
  renderPage();
  fireEvent.change(await name(), { target: { value: 'a/b' } });
  fireEvent.click(submit());
  await waitFor(() =>
    expect(errorOf('User pool client name')).toBe('Use letters, digits, spaces and _ + = , . @ - only.'),
  );
  expect(errorOf('Access token validity')).toBeUndefined();
  expect(create).not.toHaveBeenCalled();
  expect(await name()).toHaveFocus();
});

it('says the range under a validity out of it (25 hours for an access token) and sends nothing', async () => {
  renderPage();
  fireEvent.change(await name(), { target: { value: 'short' } });
  fireEvent.change(access(), { target: { value: '25' } });
  fireEvent.click(submit());
  await waitFor(() =>
    expect(errorOf('Access token validity')).toBe('Enter a whole number that is from 5 minutes to 1 day.'),
  );
  expect(errorOf('User pool client name')).toBeUndefined();
  expect(create).not.toHaveBeenCalled();
  expect(access()).toHaveFocus();
});

it('makes the client once and hands S10 of the answer\'s id over with "User pool client {name} created." and no secret', async () => {
  create.mockResolvedValue('abc123def456');
  const { handOver } = renderPage();
  fireEvent.change(await name(), { target: { value: ' Web app ' } });
  fireEvent.click(screen.getByRole('checkbox', { name: /Generate a client secret/ }));
  fireEvent.click(submit());
  fireEvent.click(submit());
  await waitFor(() => expect(handOver).toHaveBeenCalledOnce());
  expect(create).toHaveBeenCalledExactlyOnceWith(
    ENGINE,
    POOL,
    expect.objectContaining({ name: ' Web app ', generateSecret: true }),
    expect.any(AbortSignal),
  );
  const [to, items] = handOver.mock.calls[0] ?? [];
  expect(to).toBe(`/aws/cognito/user-pools/${POOL}/clients/abc123def456`);
  expect(items?.[0].type).toBe('success');
  const { container } = render(<>{items?.[0].content}</>);
  expect(container.textContent).toMatch(/^User pool client .*Web app.* created\.$/);
  expect(to).not.toMatch(/secret/i);
});

it("keeps every field and shows CreateUserPoolClient with the emulator's reason when refused", async () => {
  create.mockRejectedValue(
    new RequestError({
      kind: 'other',
      operation: 'CreateUserPoolClient',
      code: 'InvalidParameterException',
      message: 'Invalid range for token validity.',
    }),
  );
  const { handOver } = renderPage();
  fireEvent.change(await name(), { target: { value: 'Web' } });
  fireEvent.change(access(), { target: { value: '10' } });
  fireEvent.click(submit());
  await waitFor(() =>
    expect(ui.findAlert()?.findContent().getElement()).toHaveTextContent('Invalid range for token validity.'),
  );
  expect(ui.findAlert()?.findHeader()?.getElement()).toHaveTextContent('CreateUserPoolClient failed');
  expect(await name()).toHaveValue('Web');
  expect(access()).toHaveValue('10');
  expect(handOver).not.toHaveBeenCalled();
  expect(submit()).toBeEnabled();
});

it('(501) stays open with what was entered, names CreateUserPoolClient and disables the action', async () => {
  create.mockRejectedValue(new RequestError({ kind: 'not-implemented', operation: 'CreateUserPoolClient' }));
  const { handOver } = renderPage();
  fireEvent.change(await name(), { target: { value: 'Web' } });
  fireEvent.click(submit());
  await waitFor(() =>
    expect(ui.findAlert()?.findHeader()?.getElement()).toHaveTextContent('Not implemented by the emulator'),
  );
  expect(ui.findAlert()?.findContent().getElement()).toHaveTextContent('CreateUserPoolClient');
  expect(await name()).toHaveValue('Web');
  expect(submit()).toBeDisabled();
  expect(handOver).not.toHaveBeenCalled();
});

it('leaves "Cancel" at once for S8 with nothing changed', async () => {
  renderPage();
  await name();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(path()).toBe(`/aws/cognito/user-pools/${POOL}/clients`));
});

it('asks before "Cancel" discards a change: "Keep editing" keeps the form, "Discard" goes to S8', async () => {
  renderPage();
  fireEvent.change(await name(), { target: { value: 'Web' } });
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(ui.findModal()?.findHeader().getElement()).toHaveTextContent('Discard what you entered?'));
  fireEvent.click(modalButton('Keep editing'));
  await waitFor(() => expect(ui.findModal()).toBeNull());
  expect(path()).toBe(CREATE_PATH);
  expect(await name()).toHaveValue('Web');
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(ui.findModal()?.isVisible()).toBe(true));
  fireEvent.click(modalButton('Discard'));
  await waitFor(() => expect(path()).toBe(`/aws/cognito/user-pools/${POOL}/clients`));
});

describe('in the area: the hand-over of a created client', () => {
  const SECRET = 'S3cr3t-0123456789-value';
  const ID = 'abc123def456';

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
    const promise = new Promise<T>((done) => {
      resolve = done;
    });
    return { promise, resolve };
  }

  function openArea() {
    const titles = vi.fn<(title: string) => void>();
    function Area() {
      const { pathname } = useLocation();
      return (
        <AreaLayout
          connection={{ engineOrigin: ENGINE, result: CONNECTED }}
          headerSelector="#studio-header"
          onContentTarget={vi.fn()}
          onPageTitle={titles}
          routeChanges={pathname === CREATE_PATH ? 0 : 1}
        />
      );
    }
    render(
      <MemoryRouter initialEntries={[CREATE_PATH]}>
        <QueryClientProvider client={new QueryClient()}>
          <Area />
        </QueryClientProvider>
      </MemoryRouter>,
    );
    return titles;
  }

  const flash = () => ui.findFlashbar()?.findItemsByType('success')[0]?.findContent()?.getElement();
  const lastCrumb = () => ui.findBreadcrumbGroup()?.findBreadcrumbLinks().at(-1)?.getElement().textContent;
  const crumbs = () => ui.findBreadcrumbGroup()?.getElement().textContent;
  const CREATED = 'User pool client Web app created.';

  it('opens S10 of the new client with the flash, which stays while the pool answers and then the client', async () => {
    const pool = deferred<PoolRead>();
    const client = deferred<ClientRead>();
    describe_.mockResolvedValueOnce(found).mockReturnValueOnce(pool.promise);
    describeClient.mockReturnValueOnce(client.promise);
    create.mockResolvedValue(ID);
    const titles = openArea();
    fireEvent.change(await name(), { target: { value: 'Web app' } });
    fireEvent.click(submit());
    await waitFor(() => expect(lastCrumb()).toBe(ID));
    await waitFor(() => expect(describe_).toHaveBeenCalledTimes(2));
    expect(flash()).toHaveTextContent(CREATED);
    expect(describeClient).not.toHaveBeenCalled();
    await act(async () => pool.resolve(found));
    await waitFor(() =>
      expect(describeClient).toHaveBeenCalledExactlyOnceWith(ENGINE, POOL, ID, expect.any(AbortSignal)),
    );
    expect(flash()).toHaveTextContent(CREATED);
    await act(async () =>
      client.resolve({
        kind: 'found',
        client: {
          id: ID,
          name: 'Web app',
          secret: SECRET,
          flows: [],
          units: {},
          callbackUrls: [],
          logoutUrls: [],
          oauthFlows: [],
          oauthScopes: [],
          identityProviders: [],
        },
      }),
    );
    await waitFor(() =>
      expect(ui.findContentLayout()?.findHeader()?.findHeader()?.findHeadingText().getElement()).toHaveTextContent(
        'Web app',
      ),
    );
    expect(flash()).toHaveTextContent(CREATED);
    expect(flash()?.textContent).not.toContain(SECRET);
    expect(crumbs()).not.toContain(SECRET);
    for (const [title] of titles.mock.calls) expect(title).not.toContain(SECRET);
    expect(document.body).not.toHaveTextContent(SECRET);
  });

  it('opens S10 with the flash when the client read then refuses', async () => {
    describeClient.mockRejectedValueOnce(
      new RequestError({ kind: 'access-denied', operation: 'DescribeUserPoolClient', message: 'Read refused' }),
    );
    create.mockResolvedValue(ID);
    openArea();
    fireEvent.change(await name(), { target: { value: 'Web app' } });
    fireEvent.click(submit());
    await waitFor(() => expect(document.body).toHaveTextContent('Read refused'));
    expect(flash()).toHaveTextContent(CREATED);
  });
});
