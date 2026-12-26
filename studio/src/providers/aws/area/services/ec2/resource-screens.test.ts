import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { areaPage } from '../../area-page';
import AwsArea from '../../index';

// What a screen shows of its registration does not wait for an answer, so no request here is ever answered.
vi.mock('../../../../../lib/aws/request', async (original) => ({
  ...(await original<typeof import('../../../../../lib/aws/request')>()),
  sendRequest: vi.fn(() => new Promise<never>(() => undefined)),
}));

const EC2 = '/aws/ec2';
const page = createWrapper(document.body);

function open(path: string) {
  const onPageTitle = vi.fn();
  const area = createElement(AwsArea, {
    headerSelector: '#top-bar',
    onPageTitle,
    onContentTarget: () => undefined,
    routeChanges: 0,
    connection: {
      engineOrigin: 'http://127.0.0.1:8311',
      result: { kind: 'connected', checkedAt: 0, emulator: { port: 9311, endpoint: 'https://127.0.0.1:9311' } },
    },
  });
  const router = createMemoryRouter([{ path: '/aws/*', element: area }], { initialEntries: [path] });
  render(createElement(QueryClientProvider, { client: new QueryClient() }, createElement(RouterProvider, { router })));
  return { onPageTitle };
}

beforeEach(() => {
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
});

afterEach(() => vi.unstubAllGlobals());

const crumbs = () =>
  page
    .findBreadcrumbGroup()
    ?.findBreadcrumbLinks()
    .map((link) => link.getElement().textContent);

const addresses = { text: 'Elastic IP addresses', path: `${EC2}/addresses`, word: 'Elastic IP addresses' };
const images = { text: 'Images (AMIs)', path: `${EC2}/images`, word: 'images' };
const templates = { text: 'Launch templates', path: `${EC2}/launch-templates`, word: 'launch templates' };
const snapshots = { text: 'Snapshots', path: `${EC2}/snapshots`, word: 'snapshots' };
const instances = { text: 'Instances', path: `${EC2}/instances`, word: 'instances' };

it.each([
  { path: addresses.path, title: addresses.text, list: addresses },
  { path: `${addresses.path}/allocate`, title: 'Allocate Elastic IP address', list: addresses },
  { path: images.path, title: images.text, list: images },
  { path: `${images.path}/register`, title: 'Register image', list: images },
  { path: `${images.path}/create`, title: 'Create image from an instance', list: images },
  { path: templates.path, title: templates.text, list: templates },
  { path: `${templates.path}/create`, title: 'Create launch template', list: templates },
  { path: snapshots.path, title: snapshots.text, list: snapshots },
  { path: `${snapshots.path}/create`, title: 'Create snapshot', list: snapshots },
  { path: `${instances.path}/launch`, title: 'Launch instance', list: instances },
  { path: `${instances.path}/instance/i-1`, title: 'i-1', list: instances },
])('shows $path as "$title" under its list, with its notice', async ({ path, title, list }) => {
  const { onPageTitle } = open(path);

  expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent(title);
  expect(onPageTitle).toHaveBeenLastCalledWith(title);
  expect(crumbs()).toEqual(['EmuForge', 'AWS', 'EC2', ...(path === list.path ? [] : [list.text]), title]);
  const active = page.findSideNavigation()?.findActiveLink()?.getElement();
  expect(active).toHaveTextContent(list.text);
  expect(active).toHaveAttribute('href', list.path);
  expect(screen.getByRole('region', { name: 'Local emulator notice' })).toHaveTextContent(
    `These ${list.word} are in your local emulator`,
  );
});

it('keeps the landing page at the route of EC2', () => {
  expect(areaPage(EC2)).toMatchObject({ kind: 'landing' });
});

it('keeps launch template versions listed inside launch templates, without a screen', () => {
  expect(areaPage(`${EC2}/launch-template-versions`)).toMatchObject({
    kind: 'entry',
    label: 'Launch template versions',
    match: { resource: { listedInside: templates.path } },
  });
});
