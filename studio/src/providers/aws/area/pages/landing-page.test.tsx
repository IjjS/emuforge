import Icon from '@cloudscape-design/components/icon';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SERVICES } from '../../services';
import type { LandingAreaPage } from '../area-page';
import type { EntryGroup, ResourceEntry } from '../entries';
import type { AreaScreen } from '../screens';
import { LandingPage } from './landing-page';

/** The screens a case registers: which parts have a screen. */
const registry = vi.hoisted(() => ({ screens: [] as unknown[] }));
vi.mock('../screens', () => ({ SCREENS: registry.screens }));

const service = SERVICES.find(({ route }) => route === '/ec2') as (typeof SERVICES)[number];
const route = '/aws/ec2';
const introduction = 'Virtual machines, with their volumes, key pairs and security groups.';

function kind(label: string): ResourceEntry {
  return { label, path: `${route}/${label.toLowerCase().replaceAll(' ', '-')}`, listedBy: `List${label}` };
}

function screenAt(...entries: ResourceEntry[]): AreaScreen[] {
  return entries.map(({ label, path }) => ({
    service: '/ec2',
    paths: [path],
    title: label,
    crumbs: [{ text: label }],
    navigation: { header: { text: 'EC2', href: route }, activeHref: path },
    Page: () => null,
  }));
}

function landing(groups: EntryGroup[]): LandingAreaPage {
  return {
    kind: 'landing',
    service,
    introduction,
    groups,
    navigation: { header: { text: 'EC2', href: route }, activeHref: route },
  };
}

function open(groups: EntryGroup[]) {
  const router = createMemoryRouter([{ path: '/aws/*', element: <LandingPage page={landing(groups)} /> }], {
    initialEntries: [route],
  });
  const result = render(<RouterProvider router={router} />);
  return { ...result, router };
}

/** The parts' links, in document order, as their names and addresses. */
function partLinks(container: HTMLElement = document.body): [string, string | null][] {
  return [...container.querySelectorAll<HTMLAnchorElement>('a.aws-area-landing-part-link')].map((link) => [
    link.textContent,
    link.getAttribute('href'),
  ]);
}

const instances = kind('Instances');
const volumes = kind('Volumes');
const addresses = kind('Addresses');
const keyPairs = kind('Key pairs');
const zones = kind('Zones');

beforeEach(() => {
  registry.screens.length = 0;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("a service's landing page (issue 699, R2)", () => {
  it('a service of one group: the introduction, "Resource kinds", every entry a link to its path, no group name', () => {
    registry.screens.push(...screenAt(instances));
    open([{ name: 'Amazon EC2', entries: [instances, volumes] }]);
    expect(screen.getByRole('heading', { level: 1, name: service.label })).toBeInTheDocument();
    expect(screen.getByText(introduction)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Resource kinds' })).toBeInTheDocument();
    expect(partLinks()).toEqual([
      ['Instances', instances.path],
      ['Volumes', volumes.path],
    ]);
    expect(screen.getByRole('link', { name: 'Instances' })).toHaveAttribute('href', instances.path);
    expect(screen.queryByRole('heading', { level: 3 })).toBeNull();
    expect(screen.queryByText('Amazon EC2')).toBeNull();
  });

  it("a service of several groups: each group's name in order, its parts under it, a sub-service's own entry among them", () => {
    registry.screens.push(...screenAt(instances));
    const elb = { name: 'Elastic Load Balancing', path: `${route}/elastic-load-balancing` };
    const targets = kind('Target groups');
    open([
      { name: 'Amazon EC2', entries: [instances, volumes] },
      { name: elb.name, subService: elb, entries: [targets] },
      { name: 'EC2 Auto Scaling', entries: [zones] },
    ]);
    const groups = screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent);
    expect(groups).toEqual(['Amazon EC2', 'Elastic Load Balancing', 'EC2 Auto Scaling']);
    const second = screen.getByRole('region', { name: elb.name });
    expect(partLinks(second)).toEqual([
      [elb.name, elb.path],
      ['Target groups', targets.path],
    ]);
    expect(partLinks(screen.getByRole('region', { name: 'Amazon EC2' }))).toEqual([
      ['Instances', instances.path],
      ['Volumes', volumes.path],
    ]);
  });

  it('inside a group: the parts with a screen first in written order, then the others by label', () => {
    registry.screens.push(...screenAt(volumes, instances));
    open([{ entries: [zones, volumes, keyPairs, instances, addresses] }]);
    expect(partLinks().map(([name]) => name)).toEqual(['Volumes', 'Instances', 'Addresses', 'Key pairs', 'Zones']);
  });

  it('a part without a screen: "No screen yet" as its accessible description; a part with a screen: neither', () => {
    registry.screens.push(...screenAt(instances));
    open([{ entries: [instances, volumes] }]);
    const built = screen.getByRole('link', { name: 'Instances' });
    const unbuilt = screen.getByRole('link', { name: 'Volumes' });
    expect(unbuilt).toHaveAccessibleDescription('No screen yet');
    expect(createWrapper(unbuilt).findIcon()).not.toBeNull();
    expect(built).not.toHaveAccessibleDescription();
    expect(built.textContent).toBe('Instances');
    expect(built.closest('li')).not.toHaveTextContent('No screen yet');
    expect(createWrapper(built.closest('li') as HTMLElement).findIcon()).toBeNull();
  });

  it("a part chosen: a route change to its path, the link's default prevented", async () => {
    const user = userEvent.setup();
    registry.screens.push(...screenAt(instances));
    const { router } = open([{ entries: [instances, volumes] }]);
    const link = screen.getByRole('link', { name: 'Volumes' });
    let prevented = false;
    const handleClick = (event: MouseEvent) => {
      prevented = event.defaultPrevented;
    };
    document.addEventListener('click', handleClick);
    await user.click(link);
    document.removeEventListener('click', handleClick);
    expect(prevented).toBe(true);
    expect(router.state.location.pathname).toBe(volumes.path);
  });

  it('the parts in Tab order: the order shown', async () => {
    const user = userEvent.setup();
    registry.screens.push(...screenAt(volumes));
    open([{ entries: [instances, volumes, addresses] }]);
    const shown = partLinks().map(([name]) => name);
    const tabbed: (string | null)[] = [];
    for (let index = 0; index < shown.length; index += 1) {
      await user.tab();
      tabbed.push(document.activeElement?.textContent ?? null);
    }
    expect(tabbed).toEqual(shown);
  });

  it('68 parts: every one on the page, none twice', () => {
    const many = Array.from({ length: 67 }, (_, index) => kind(`Kind ${String(index).padStart(2, '0')}`));
    const elb = { name: 'Load balancing', path: `${route}/load-balancing` };
    registry.screens.push(...screenAt(many[3] as ResourceEntry));
    open([
      { name: 'Amazon EC2', entries: many.slice(0, 40) },
      { name: elb.name, subService: elb, entries: many.slice(40, 61) },
      { name: 'Other', entries: many.slice(61) },
    ]);
    // 40 + 21 + 6 = 67 kinds, and the sub-service's own entry: 68 links.
    const links = partLinks();
    expect(links).toHaveLength(68);
    expect(new Set(links.map(([, href]) => href)).size).toBe(68);
    for (const entry of many) expect(links).toContainEqual([entry.label, entry.path]);
    expect(links).toContainEqual([elb.name, elb.path]);
  });

  it("the page's text below the h1: only the introduction, the texts of R2.10, the labels, the group names; no endpoint", () => {
    registry.screens.push(...screenAt(instances));
    const { container } = open([
      { name: 'Amazon EC2', entries: [instances, volumes] },
      { name: 'EC2 Auto Scaling', entries: [zones] },
    ]);
    const h1 = screen.getByRole('heading', { level: 1 });
    let below = '';
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      if (h1.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING && !h1.contains(node)) {
        below += `${node.textContent ?? ''}\n`;
      }
    }
    const allowed = [
      introduction,
      'Resource kinds',
      '1 of 3 resource kinds has a screen.',
      'No screen yet',
      'Instances',
      'Volumes',
      'Zones',
      'Amazon EC2',
      'EC2 Auto Scaling',
    ];
    const left = below
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '' && !allowed.includes(line));
    expect(left).toEqual([]);
    expect(container).not.toHaveTextContent(/local emulator|https?:|127\.0\.0\.1/);
  });

  it('a filter, from 12 parts: text that matches some labels → those alone and "{n} matches"; none → the empty state and "Clear filter"', async () => {
    const user = userEvent.setup();
    const kinds = [
      'Alpha',
      'Beta',
      'Gamma',
      'Delta',
      'Epsilon',
      'Zeta',
      'Eta',
      'Theta',
      'Iota',
      'Kappa',
      'Lambda',
      'Mu',
    ];
    open([{ entries: kinds.map(kind) }]);
    const filter = screen.getByRole('searchbox', { name: 'Find a resource kind' });
    expect(filter).toHaveAttribute('placeholder', 'Find a resource kind');
    await user.type(filter, 'ta');
    expect(partLinks().map(([name]) => name)).toEqual(['Beta', 'Delta', 'Eta', 'Iota', 'Theta', 'Zeta']);
    const count = () => createWrapper().findTextFilter()?.findResultsCount()?.getElement().textContent;
    expect(count()).toBe('6 matches');
    await user.clear(filter);
    await user.type(filter, 'mu');
    expect(count()).toBe('1 match');
    await user.clear(filter);
    await user.type(filter, 'xyz');
    expect(partLinks()).toEqual([]);
    expect(screen.getByText('No resource kind matches "xyz".')).toBeInTheDocument();
    // The empty state's own action; the filter's clear control does the same.
    const clear = screen.getAllByRole('button', { name: 'Clear filter' }).find((b) => b.textContent === 'Clear filter');
    await user.click(clear as HTMLElement);
    expect(filter).toHaveValue('');
    expect(partLinks()).toHaveLength(12);
  });

  it('"Clear filter" of the empty state chosen: every part back and focus on the filter\'s input, not on the body', async () => {
    const user = userEvent.setup();
    open([{ entries: Array.from({ length: 12 }, (_, index) => kind(`Kind ${String(index).padStart(2, '0')}`)) }]);
    const filter = screen.getByRole('searchbox', { name: 'Find a resource kind' });
    await user.type(filter, 'xyz');
    const clear = screen.getAllByRole('button', { name: 'Clear filter' }).find((b) => b.textContent === 'Clear filter');
    await user.click(clear as HTMLElement);
    expect(partLinks()).toHaveLength(12);
    expect(filter).toHaveValue('');
    expect(filter).toHaveFocus();
    expect(document.activeElement).not.toBe(document.body);
  });

  it('no filter below 12 parts', () => {
    open([{ entries: [instances, volumes] }]);
    expect(screen.queryByRole('searchbox')).toBeNull();
  });

  it.each([
    [3, '3 of 5 resource kinds have a screen.'],
    [1, '1 of 5 resource kinds has a screen.'],
    [5, 'Every resource kind has a screen.'],
  ])('a count with %i of 5 kinds built: "%s", the sub-service\'s own entry not counted', (built, sentence) => {
    const kinds = [instances, volumes, addresses, keyPairs, zones];
    registry.screens.push(...screenAt(...kinds.slice(0, built)));
    const elb = { name: 'Elastic Load Balancing', path: `${route}/elastic-load-balancing` };
    open([
      { name: 'Amazon EC2', entries: kinds.slice(0, 4) },
      { name: elb.name, subService: elb, entries: kinds.slice(4) },
    ]);
    expect(screen.getByText(sentence)).toBeInTheDocument();
  });

  it('the parts with a screen as one list of cards, those without as a list of their own after it, in each group', () => {
    registry.screens.push(...screenAt(volumes));
    open([
      { name: 'Amazon EC2', entries: [instances, volumes, addresses] },
      { name: 'EC2 Auto Scaling', entries: [zones] },
    ]);
    const first = screen.getByRole('region', { name: 'Amazon EC2' });
    const lists = [...first.querySelectorAll('ul')];
    expect(lists.map((list) => list.className)).toEqual([
      'aws-area-landing-parts aws-area-landing-parts--built',
      'aws-area-landing-parts aws-area-landing-parts--unbuilt',
    ]);
    expect(partLinks(lists[0])).toEqual([['Volumes', volumes.path]]);
    expect(partLinks(lists[1]).map(([name]) => name)).toEqual(['Addresses', 'Instances']);
    const second = screen.getByRole('region', { name: 'EC2 Auto Scaling' });
    expect([...second.querySelectorAll('ul')].map((list) => list.className)).toEqual([
      'aws-area-landing-parts aws-area-landing-parts--unbuilt',
    ]);
  });

  it('the key, once by the count: the mark with "No screen yet", the description of every part without a screen; hover and focus change nothing', async () => {
    const user = userEvent.setup();
    registry.screens.push(...screenAt(instances));
    const { container } = open([{ entries: [instances, volumes, zones] }]);
    const key = screen.getByText('No screen yet');
    expect(key).toBeVisible();
    expect(screen.getAllByText('No screen yet')).toHaveLength(1);
    expect(createWrapper(key.closest('.aws-area-landing-key') as HTMLElement).findIcon()).not.toBeNull();
    expect(key.closest('ul')).toBeNull();
    for (const name of ['Volumes', 'Zones']) {
      expect(screen.getByRole('link', { name })).toHaveAccessibleDescription('No screen yet');
      expect(screen.getByRole('link', { name }).getAttribute('aria-describedby')).toBe(key.id);
    }
    const before = container.innerHTML;
    await user.hover(screen.getByRole('link', { name: 'Volumes' }));
    await user.tab();
    await user.tab();
    expect(screen.getByRole('link', { name: 'Volumes' })).toHaveFocus();
    expect(container.innerHTML).toBe(before);
  });

  it('every part with a screen: no key', () => {
    registry.screens.push(...screenAt(instances, volumes));
    open([{ entries: [instances, volumes] }]);
    expect(screen.queryByText('No screen yet')).toBeNull();
  });

  it("a part without a screen: the mark in Icon's quiet subtle variant, not the side navigation's red", () => {
    registry.screens.push(...screenAt(instances));
    open([{ entries: [instances, volumes, zones] }]);
    // Cloudscape's own Icon in each variant, drawn apart: the page's mark is drawn as the subtle one, not the red one.
    const drawn = (variant: 'subtle' | 'error') => {
      const { container, unmount } = render(<Icon name="status-not-started" variant={variant} />);
      const html = (container.firstElementChild as HTMLElement).outerHTML;
      unmount();
      return html;
    };
    const subtle = drawn('subtle');
    const red = drawn('error');
    expect(subtle).not.toBe(red);
    for (const name of ['Volumes', 'Zones']) {
      const mark = createWrapper(screen.getByRole('link', { name })).findIcon()?.getElement();
      expect(mark?.outerHTML).toBe(subtle);
    }
  });

  it('rendered: the page sends no request and creates no query (it renders with no query client at all)', () => {
    const fetch = vi.spyOn(globalThis, 'fetch');
    registry.screens.push(...screenAt(instances));
    open([{ entries: [instances, volumes] }]);
    expect(fetch).not.toHaveBeenCalled();
    expect(within(document.body).getAllByRole('link')).toHaveLength(2);
  });
});
