import { AppSyncClient, GetGraphqlApiCommand, ListGraphqlApisCommand } from '@aws-sdk/client-appsync';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { preloadArea } from '../../../../../test/area-preload';
import { connected, FakeEngine, present, renderApp } from '../../../../../test/home-test-kit';
import { APPSYNC_PATH, GRAPHQL_APIS_PATH, graphqlApiPath } from './paths';

await preloadArea(() => import('../../index'));

const entries = [
  ['GraphQL APIs', 'graphql-apis', 'ListGraphqlApis', undefined],
  ['API keys', 'api-keys', 'ListApiKeys', 'GraphQL APIs'],
  ['APIs', 'apis', 'ListApis', undefined],
  ['Channel namespaces', 'channel-namespaces', 'ListChannelNamespaces', 'APIs'],
  ['Data sources', 'data-sources', 'ListDataSources', 'GraphQL APIs'],
  ['Domain names', 'domain-names', 'ListDomainNames', undefined],
  ['Functions', 'functions', 'ListFunctions', 'GraphQL APIs'],
  ['Source API associations', 'source-api-associations', 'ListSourceApiAssociations', 'GraphQL APIs'],
] as const;

const send = vi.fn<(command: ListGraphqlApisCommand | GetGraphqlApiCommand) => Promise<unknown>>();

beforeEach(() => {
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  const engine = new FakeEngine();
  engine.healthAnswers = [connected()];
  vi.stubGlobal('fetch', engine.fetch);
  send.mockReset().mockResolvedValue({ $metadata: {} });
  vi.spyOn(
    AppSyncClient.prototype as { send: (command: ListGraphqlApisCommand | GetGraphqlApiCommand) => Promise<unknown> },
    'send',
  ).mockImplementation(send);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function sideNavigation() {
  return createWrapper().findSideNavigation();
}

function crumbs() {
  return createWrapper()
    .findBreadcrumbGroup()
    ?.findBreadcrumbLinks()
    .map((link) => link.getElement());
}

function expectNoResourceControls() {
  expect(screen.getByText('Local emulator, not AWS')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'About the local emulator' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Help' })).not.toBeInTheDocument();
  expect(send).not.toHaveBeenCalled();
}

it('opens the AppSync landing from the service list with its introduction and ordered entries', async () => {
  renderApp('/aws');
  const index = await screen.findByRole('region', { name: 'Amazon Web Services' });
  const service = within(index).getByRole('link', { name: 'AWS AppSync' });
  fireEvent.click(service);
  const page = within(await screen.findByRole('region', { name: 'AWS AppSync' }));
  expect(page.getByRole('heading', { level: 1, name: 'AWS AppSync' })).toBeInTheDocument();
  expect(page.getByText('Manage GraphQL APIs, their authorization settings and tags.')).toBeInTheDocument();
  expect(page.getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')])).toEqual(
    entries.map(([label, path]) => [label, `${APPSYNC_PATH}/${path}`]),
  );
  expect(crumbs()?.map((link) => link.textContent)).toEqual(['EmuForge', 'AWS', 'AppSync']);
  expect(sideNavigation()?.findHeaderLink()?.getElement()).toHaveAttribute('aria-current', 'page');
  const links = entries.map(([, segment]) =>
    sideNavigation()?.findLinkByHref(`${APPSYNC_PATH}/${segment}`)?.getElement(),
  );
  expect(links).toHaveLength(entries.length);
  expect(links[0]).not.toHaveAccessibleDescription('No screen yet');
  for (const link of links.slice(1)) expect(link).toHaveAccessibleDescription('No screen yet');
  expectNoResourceControls();
});

it.each(entries.slice(1))('shows the unbuilt %s entry and its placement', async (label, segment, operation, parent) => {
  const path = `${APPSYNC_PATH}/${segment}`;
  renderApp(path);
  const page = within(await screen.findByRole('region', { name: label }));
  expect(page.getByRole('heading', { level: 1, name: label })).toBeInTheDocument();
  expect(page.getByText(operation)).toBeInTheDocument();
  if (parent === undefined) {
    expect(page.queryByText('Listed inside')).not.toBeInTheDocument();
  } else {
    expect(page.getByText('Listed inside')).toBeInTheDocument();
    expect(page.getByText(parent, { exact: true })).toBeInTheDocument();
  }
  const parentPath =
    parent === undefined ? APPSYNC_PATH : parent === 'APIs' ? `${APPSYNC_PATH}/apis` : GRAPHQL_APIS_PATH;
  expect(page.getByRole('link', { name: `Go to ${parent ?? 'AppSync'}` })).toHaveAttribute('href', parentPath);
  const current = sideNavigation()?.findActiveLink()?.getElement();
  expect(current).toHaveAccessibleDescription('No screen yet');
  expect(current).toHaveAttribute('href', path);
  expect(crumbs()?.map((link) => link.textContent)).toEqual(['EmuForge', 'AWS', 'AppSync', label]);
  expectNoResourceControls();
});

it('returns to the landing when the navigation header is chosen', async () => {
  renderApp(`${APPSYNC_PATH}/apis`);
  await screen.findByRole('heading', { level: 1, name: 'APIs' });
  const header = sideNavigation()?.findHeaderLink()?.getElement();
  expect(header).toHaveAttribute('href', APPSYNC_PATH);
  fireEvent.click(present(header, 'navigation header'));
  expect(await screen.findByRole('heading', { level: 1, name: 'AWS AppSync' })).toBeInTheDocument();
  expect(sideNavigation()?.findHeaderLink()?.getElement()).toHaveAttribute('aria-current', 'page');
});

it.each([
  [GRAPHQL_APIS_PATH, 'GraphQL APIs', undefined],
  [graphqlApiPath('api-827'), 'Catalog', 'Catalog'],
  [graphqlApiPath('api-827'), 'api-827', ''],
  [graphqlApiPath('api-827'), 'api-827', undefined],
])('opens %s with heading and title %s (stored name %j)', async (path, heading, name) => {
  send.mockImplementation((command) =>
    Promise.resolve(
      command instanceof GetGraphqlApiCommand
        ? { $metadata: {}, graphqlApi: { apiId: command.input.apiId, name } }
        : { $metadata: {}, graphqlApis: [] },
    ),
  );
  renderApp(path);
  if (path !== GRAPHQL_APIS_PATH) {
    await screen.findByRole('heading', { name: 'API details' });
    const detail = screen.getByRole('region', { name: heading });
    const description = createWrapper(detail).findHeader()?.findDescription()?.getElement();
    const identity = within(present(description, 'detail header description'));
    expect(identity.getByText('api-827')).toBeInTheDocument();
    expect(identity.getByRole('button', { name: 'Copy API ID' })).toBeInTheDocument();
  }
  await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: heading })).toBeInTheDocument());
  await waitFor(() => expect(document.title).toBe(`${heading} | EmuForge Studio`));
  const list = ['EmuForge', 'AWS', 'AppSync', 'GraphQL APIs'];
  expect(crumbs()?.map((link) => link.textContent)).toEqual(path === GRAPHQL_APIS_PATH ? list : [...list, heading]);
  if (path !== GRAPHQL_APIS_PATH) expect(crumbs()?.[3]).toHaveAttribute('href', GRAPHQL_APIS_PATH);
  expect(sideNavigation()?.findActiveLink()?.getElement()).toHaveAttribute('href', GRAPHQL_APIS_PATH);
  expect(screen.getByText('Local emulator, not AWS')).toBeInTheDocument();
  const notice = 'These GraphQL APIs are in your local emulator';
  expect(await screen.findByText(notice)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Close the local emulator notice' }));
  expect(screen.queryByText(notice)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'About the local emulator' }));
  expect(screen.getByText(notice)).toBeInTheDocument();
});
