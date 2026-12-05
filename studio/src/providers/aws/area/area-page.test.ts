import { render, screen as view } from '@testing-library/react';
import { createElement } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { areaPage, areaPageTitle, type EntryAreaPage } from './area-page';
import { EntryPage } from './pages/entry-page';
import { entryFaults, entryHasScreen, type EntryGroup } from './entries';
import type { AreaScreen } from './screens';

const registry = vi.hoisted(() => ({ entries: [] as unknown[], screens: [] as unknown[] }));
vi.mock('./screens', () => ({ SCREENS: registry.screens }));
vi.mock('./entries', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./entries')>()),
  ENTRIES: registry.entries,
}));

const service = '/dynamodb';
const route = '/aws/dynamodb';
const widgets = { label: 'Widgets', path: `${route}/widgets`, listedBy: 'ListWidgets' };
const things = {
  label: 'Things',
  path: `${route}/things`,
  listedBy: 'ListThings',
  shownIn: { entry: widgets.path, place: 'the Details tab' },
};
const subService = { name: 'Sub-service', path: `${route}/sub-service` };
const groups: EntryGroup[] = [
  { name: 'DynamoDB', entries: [widgets, things] },
  { name: subService.name, subService, entries: [] },
];
const screen: AreaScreen = {
  service,
  paths: [route, widgets.path],
  title: widgets.label,
  crumbs: [{ text: widgets.label }],
  navigation: { header: { text: 'DynamoDB', href: route }, activeHref: widgets.path },
  Page: () => null,
};

it.each(['/aws/s3', '/aws/s3/no-such-part'])(
  'with no registered screens of S3, %s is the area’s "Page not found"',
  (path) => {
    expect(areaPage(path)).toEqual({ kind: 'not-found' });
  },
);

describe('entry pages and screen precedence (issue 650, R5)', () => {
  beforeEach(() => {
    registry.entries.splice(0, registry.entries.length, { service, groups });
    registry.screens.splice(0, registry.screens.length, screen);
  });

  it.each([
    [things.path, things.label],
    [subService.path, subService.name],
  ])('opens %s as an entry page with the matching title and current link', (path, label) => {
    const page = areaPage(path);
    expect(page).toMatchObject({ kind: 'entry', label, navigation: { activeHref: path } });
    expect(areaPageTitle(page)).toBe(label);
  });

  it('opens an existing screen at an entry’s path', () => {
    expect(areaPage(widgets.path)).toMatchObject({ kind: 'screen', screen });
  });

  it.each([`${things.path}/more`, `${route}/no-such-part`])(
    'opens %s as a generic page with no current link',
    (path) => {
      const page = areaPage(path);
      expect(page).toMatchObject({ kind: 'part', above: undefined, navigation: { activeHref: '' } });
      expect(areaPageTitle(page)).toBe('No screen yet');
    },
  );

  it('opens a kind’s new screen without an entry edit or a registry fault', () => {
    const folders = [{ folder: 'dynamodb', groups }];
    expect(entryFaults(folders, [screen])).toEqual([]);
    expect(entryHasScreen([screen], service, things.path)).toBe(false);
    expect(areaPage(things.path).kind).toBe('entry');

    const newScreen = { ...screen, paths: [things.path], title: things.label };
    registry.screens.push(newScreen);
    expect(entryFaults(folders, [screen, newScreen])).toEqual([]);
    expect(entryHasScreen([screen, newScreen], service, things.path)).toBe(true);
    expect(areaPage(things.path)).toMatchObject({ kind: 'screen', screen: newScreen });
  });
});

describe("a service's landing page (issue 699, R2, R4)", () => {
  const introduction = 'Tables of items that are read and written by key.';
  const gadgets = { label: 'Gadgets', path: `${route}/gadgets`, listedBy: 'ListGadgets' };
  const parts = { label: 'Parts', path: `${route}/parts`, listedBy: 'ListParts', listedInside: widgets.path };
  const landingGroups: EntryGroup[] = [
    { name: 'DynamoDB', entries: [widgets, things, gadgets, parts] },
    { name: subService.name, subService, entries: [] },
  ];
  const listScreen: AreaScreen = { ...screen, paths: [widgets.path] };

  function declare(withIntroduction: boolean, screens: AreaScreen[]) {
    registry.entries.splice(0, registry.entries.length, {
      service,
      groups: landingGroups,
      ...(withIntroduction && { introduction }),
    });
    registry.screens.splice(0, registry.screens.length, ...screens);
  }

  it('opens the route of a service with an introduction as its landing page, with the service, its introduction and its groups', () => {
    declare(true, [listScreen]);
    expect(areaPage(route)).toMatchObject({
      kind: 'landing',
      service: { route: service, label: 'Amazon DynamoDB', crumb: 'DynamoDB' },
      introduction,
      groups: landingGroups,
    });
  });

  it('opens the landing page even where a screen is registered at the route (a registry fault)', () => {
    declare(true, [screen]);
    expect(areaPage(route).kind).toBe('landing');
  });

  it("gives the landing page the service's navigation: the screens' header current, no entry current, the first group open", () => {
    declare(true, [listScreen]);
    const page = areaPage(route);
    if (page.kind !== 'landing') throw new Error(page.kind);
    expect(page.navigation.header).toEqual({ text: 'DynamoDB', href: route });
    expect(page.navigation.activeHref).toBe(route);
    expect(page.navigation.items).toEqual([
      expect.objectContaining({ type: 'section', text: 'DynamoDB', defaultExpanded: true }),
      expect.objectContaining({ type: 'section', text: subService.name, defaultExpanded: false }),
    ]);
    const hrefs = JSON.stringify(page.navigation.items, (key, value: unknown) =>
      key === 'icon' || key === 'info' ? undefined : value,
    );
    for (const path of [widgets.path, things.path, gadgets.path, parts.path, subService.path]) {
      expect(hrefs).toContain(`"href":"${path}"`);
    }
    expect(hrefs).not.toContain(`"href":"${route}"`);
  });

  it("titles the landing page with the service's label", () => {
    declare(true, [listScreen]);
    expect(areaPageTitle(areaPage(route))).toBe('Amazon DynamoDB');
  });

  it('opens the route of a service with entries and no introduction as the screen registered there, as before', () => {
    declare(false, [screen]);
    expect(areaPage(route)).toMatchObject({ kind: 'screen', screen });
  });

  it("gives an entry page in a service with an introduction the service's crumb at its route as its first action", () => {
    declare(true, [listScreen]);
    expect(areaPage(gadgets.path)).toMatchObject({ kind: 'entry', first: { title: 'DynamoDB', address: route } });
    expect(areaPage(subService.path)).toMatchObject({ kind: 'entry', first: { title: 'DynamoDB', address: route } });
  });

  it('gives the "no screen yet" page below such a service the service\'s crumb at its route as its first action', () => {
    declare(true, [listScreen]);
    const page = areaPage(`${route}/no-such-part`);
    expect(page).toMatchObject({ kind: 'part', first: { title: 'DynamoDB', address: route } });
    if (page.kind !== 'part') throw new Error(page.kind);
    expect(page.navigation.header).toEqual({ text: 'DynamoDB', href: route });
  });

  it("gives the same two pages in a service without an introduction the first screen's title and address, as before", () => {
    declare(false, [screen]);
    expect(areaPage(gadgets.path)).toMatchObject({ kind: 'entry', first: { title: widgets.label, address: route } });
    expect(areaPage(`${route}/no-such-part`)).toMatchObject({
      kind: 'part',
      first: { title: widgets.label, address: route },
    });
  });

  it.each([
    [parts.path, 'Go to Widgets', widgets.path],
    [things.path, 'Go to Widgets', widgets.path],
  ])(
    "keeps the action of a scoped kind's entry page (%s) in a service with an introduction: %s",
    (path, name, href) => {
      declare(true, [listScreen]);
      const page = areaPage(path) as EntryAreaPage;
      expect(page.kind).toBe('entry');
      const router = createMemoryRouter([{ path: '*', element: createElement(EntryPage, { page }) }], {
        initialEntries: [path],
      });
      render(createElement(RouterProvider, { router }));
      const buttons = view.getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')]);
      expect(buttons[0]).toEqual([name, href]);
      expect(buttons).not.toContainEqual(['Go to DynamoDB', route]);
    },
  );
});
