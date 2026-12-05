import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { render, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';

import { preloadArea } from '../../../../test/area-preload';
import type { Service } from '../../services';
import { IndexPage } from './index-page';

const { SCREENS } = await preloadArea(() => import('../screens'));

const SERVICES: readonly Service[] = [
  { label: 'Amazon Alpha', crumb: 'Alpha', route: '/alpha' },
  { label: 'Amazon Simple Storage Service', crumb: 'S3', route: '/s3' },
  { label: 'Amazon Zeta', crumb: 'Zeta', route: '/zeta' },
];

const fetchSpy = vi.fn(() => Promise.reject(new Error('the index sends no request')));

afterEach(() => {
  vi.unstubAllGlobals();
  fetchSpy.mockClear();
});

/** The index with the given services, inside a router at `/aws`. */
function open(services: readonly Service[]) {
  vi.stubGlobal('fetch', fetchSpy);
  const router = createMemoryRouter([{ path: '/aws', element: <IndexPage services={services} /> }], {
    initialEntries: ['/aws'],
  });
  const result = render(<RouterProvider router={router} />);
  const wrapper = createWrapper(result.container);
  const container = wrapper.findContainer();
  const header = container?.findHeader()?.findHeader();
  return {
    counter: header?.findCounter()?.getElement().textContent,
    container: container?.getElement() as HTMLElement,
  };
}

/** The links of `element`, each as its text and its address, in document order. */
function linksOf(element: HTMLElement): [string | null, string | null][] {
  return within(element)
    .queryAllByRole('link')
    .map((link) => [link.textContent, link.getAttribute('href')]);
}

/** `services` as links: each label to `/aws/<route>`. */
function asLinks(services: readonly Service[]): [string, string][] {
  return services.map(({ label, route }) => [label, `/aws${route}`]);
}

it('shows one ordered list with a service count regardless of the screen registry', () => {
  expect(SERVICES.filter(({ route }) => SCREENS.some(({ service }) => service === route))).toEqual([SERVICES[1]]);

  const { counter, container } = open(SERVICES);

  expect(within(container).getByRole('heading', { level: 2 })).toHaveTextContent('Services');
  expect(counter?.trim()).toBe('(3)');
  expect(linksOf(container)).toEqual(asLinks(SERVICES));
  const list = within(container).getByRole('list', { name: 'Services' });
  expect(within(container).getAllByRole('list')).toEqual([list]);
  expect(within(list).getAllByRole('listitem').map(linksOf)).toEqual(asLinks(SERVICES).map((link) => [link]));
  expect(within(container).queryAllByRole('heading', { level: 3 })).toEqual([]);
  expect(within(container).queryAllByRole('region')).toEqual([]);
  expect(container).not.toHaveTextContent(/Studio screen/i);
  expect(fetchSpy).not.toHaveBeenCalled();
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Amazon Web Services');
});
