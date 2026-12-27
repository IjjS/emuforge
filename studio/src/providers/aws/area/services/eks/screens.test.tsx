import { EKSClient } from '@aws-sdk/client-eks';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { preloadArea } from '../../../../../test/area-preload';
import { connectedTo, FakeEngine, present, renderApp } from '../../../../../test/home-test-kit';
import { entryFaults } from '../../entries';
import { collectScreens, registryFaults } from '../../screens';
import {
  clusterPath,
  CLUSTERS_PATH,
  CREATE_CLUSTER_PATH,
  editClusterPath,
  EKS_PATH,
  REGISTER_CLUSTER_PATH,
} from './contracts';
import { ENTRIES, INTRODUCTION } from './entries';
import { SCREENS } from './screens';
import service from './service.json';

await preloadArea(() => import('../../index'));

const LABEL = 'Amazon Elastic Kubernetes Service';
const NOTICE = 'These clusters are in your local emulator';
const NAMES = ['create', 'register', 'orders/%2F east'];

/** The kinds without a screen, in the order the navigation gives them, with their list read and whether a cluster scopes it. */
const UNBUILT = [
  ['Access entries', 'access-entries', 'ListAccessEntries', true],
  ['Addons', 'addons', 'ListAddons', true],
  ['Capabilities', 'capabilities', 'ListCapabilities', true],
  ['Certificate authorities', 'certificate-authorities', 'ListCertificateAuthorities', true],
  ['EKS Anywhere subscriptions', 'eks-anywhere-subscriptions', 'ListEksAnywhereSubscriptions', false],
  ['Fargate profiles', 'fargate-profiles', 'ListFargateProfiles', true],
  ['Identity provider configs', 'identity-provider-configs', 'ListIdentityProviderConfigs', true],
  ['Nodegroups', 'nodegroups', 'ListNodegroups', true],
  ['Pod identity associations', 'pod-identity-associations', 'ListPodIdentityAssociations', true],
] as const;

const send = vi.fn<(operation: string, input: unknown) => Promise<unknown>>();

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
  send
    .mockReset()
    .mockImplementation((operation) =>
      operation === 'ListClusters' ? Promise.resolve({ clusters: NAMES }) : new Promise(() => undefined),
    );
  vi.spyOn(
    EKSClient.prototype as unknown as { send: (command: { input: unknown }) => Promise<unknown> },
    'send',
  ).mockImplementation((command) => send(command.constructor.name.replace(/Command$/, ''), command.input));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const crumbs = () =>
  present(createWrapper().findBreadcrumbGroup(), 'breadcrumbs')
    .findBreadcrumbLinks()
    .map((crumb) => crumb.getElement().textContent);
const navigation = () => present(createWrapper().findSideNavigation(), 'side navigation');
const activeEntry = () => navigation().findActiveLink()?.getElement();
const heading = (name: string) => screen.findByRole('heading', { level: 1, name });
const line = () => screen.getAllByText('Local emulator, not AWS');
const notice = () => createWrapper().findAlert()?.findHeader()?.getElement().textContent;

it('registers the service, its entries and its five screens', () => {
  expect(service).toEqual({ label: LABEL, crumb: 'EKS' });
  const folders = [{ folder: 'eks', screens: SCREENS }];
  expect(registryFaults(folders, () => true)).toEqual([]);
  expect(
    entryFaults([{ folder: 'eks', groups: ENTRIES, introduction: INTRODUCTION }], collectScreens(folders)),
  ).toEqual([]);
  expect(SCREENS.flatMap(({ paths }) => paths)).toEqual([
    '/aws/eks/clusters',
    '/aws/eks/clusters/create',
    '/aws/eks/clusters/register',
    '/aws/eks/clusters/name/{name}',
    '/aws/eks/clusters/name/{name}/edit',
  ]);
  expect(ENTRIES).toEqual([
    {
      entries: [
        { label: 'Clusters', path: CLUSTERS_PATH, listedBy: 'ListClusters' },
        ...UNBUILT.map(([label, segment, listedBy, scoped]) => ({
          label,
          path: `${EKS_PATH}/${segment}`,
          listedBy,
          ...(scoped && { listedInside: CLUSTERS_PATH }),
        })),
      ],
    },
  ]);
});

it('is found from the AWS index, and its landing page introduces it and reads nothing', async () => {
  renderApp('/aws');
  const services = await screen.findByRole('list', { name: 'Services' });
  fireEvent.click(within(services).getByRole('link', { name: LABEL }));
  await heading(LABEL);
  expect(INTRODUCTION).toBe('Create clusters, inspect their settings and follow changes in your local emulator.');
  expect(screen.getByText(INTRODUCTION)).toBeInTheDocument();
  expect(crumbs()).toEqual(['EmuForge', 'AWS', 'EKS']);
  expect(line().length).toBeGreaterThan(0);
  expect(notice()).toBeUndefined();

  const links = navigation()
    .findAll('a')
    .map((link) => link.getElement())
    .filter((link) => link.getAttribute('href')?.startsWith(`${EKS_PATH}/`));
  expect(links.map((link) => link.getAttribute('href'))).toEqual([
    CLUSTERS_PATH,
    ...UNBUILT.map(([, segment]) => `${EKS_PATH}/${segment}`),
  ]);
  links.forEach((link, index) => {
    if (index === 0) expect(link).not.toHaveAccessibleDescription('No screen yet');
    else expect(link).toHaveAccessibleDescription('No screen yet');
  });
  expect(send).not.toHaveBeenCalled();
});

it.each(UNBUILT)('says %s has no screen yet and calls nothing', async (label, segment, listedBy, scoped) => {
  renderApp(`${EKS_PATH}/${segment}`);
  await heading(label);
  expect(screen.getByText('Studio has no screen for this yet.')).toBeInTheDocument();
  expect(screen.getByText(listedBy)).toBeInTheDocument();
  expect(crumbs()).toEqual(['EmuForge', 'AWS', 'EKS', label]);
  const [name, path] = scoped ? ['Go to Clusters', CLUSTERS_PATH] : ['Go to EKS', EKS_PATH];
  expect(screen.getByRole('link', { name })).toHaveAttribute('href', path);
  expect(notice()).toBeUndefined();
  expect(send).not.toHaveBeenCalled();
});

it.each([
  [CLUSTERS_PATH, 'Clusters', ['Clusters'], 'Clusters'],
  [CREATE_CLUSTER_PATH, 'Create cluster', ['Clusters', 'Create cluster'], 'Create cluster'],
  [REGISTER_CLUSTER_PATH, 'Register cluster', ['Clusters', 'Register cluster'], 'Register cluster'],
  [clusterPath('orders/%2F'), 'orders/%2F', ['Clusters', 'orders/%2F'], 'orders/%2F'],
  [
    editClusterPath('orders/%2F'),
    'Edit cluster',
    ['Clusters', 'orders/%2F', 'Edit cluster'],
    'Edit cluster orders/%2F',
  ],
])('%s has its heading, crumbs, navigation, line and notice', async (path, title, trail, documentTitle) => {
  renderApp(path);
  await heading(title);
  expect(crumbs()).toEqual(['EmuForge', 'AWS', 'EKS', ...trail]);
  expect(activeEntry()).toHaveAccessibleName('Clusters');
  expect(activeEntry()).toHaveAttribute('href', CLUSTERS_PATH);
  expect(line().length).toBeGreaterThan(0);
  await waitFor(() => expect(notice()).toBe(NOTICE));
  expect(document.title).toBe(`${documentTitle} | EmuForge Studio`);
});

it('leads from each literal name to its own cluster, also one named like a route', async () => {
  const { router } = renderApp(CLUSTERS_PATH);
  for (const name of NAMES) {
    fireEvent.click(await screen.findByRole('link', { name }));
    await heading(name);
    expect(router.state.location.pathname).toBe(clusterPath(name));
    await waitFor(() => expect(send).toHaveBeenCalledWith('DescribeCluster', { name }));
    await act(() => router.navigate(CLUSTERS_PATH));
  }
});
