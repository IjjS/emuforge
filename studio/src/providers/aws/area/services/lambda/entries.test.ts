import { describe, expect, it } from 'vitest';

import { areaPage, areaPageTitle } from '../../area-page';
import { entryFaults } from '../../entries';
import { collectScreens } from '../../screens';
import { ENTRIES, INTRODUCTION } from './entries';
import { SCREENS } from './screens';

const originalLinks = [
  { label: 'Event Functions', path: '/aws/lambda/functions' },
  { label: 'Layers', path: '/aws/lambda/layers' },
];

describe("Lambda's entries (issue 650)", () => {
  it('follows the area entry rules when collected on its own', () => {
    const screens = collectScreens([{ folder: 'lambda', screens: SCREENS }]);
    expect(entryFaults([{ folder: 'lambda', groups: ENTRIES }], screens)).toEqual([]);
  });

  it('has one unnamed group for its model, without a sub-service', () => {
    expect(ENTRIES).toHaveLength(1);
    expect(ENTRIES[0]?.name).toBeUndefined();
    expect(ENTRIES[0]?.subService).toBeUndefined();
  });

  it('keeps the original link labels and addresses at registered screens below the service route', () => {
    const entries = ENTRIES.flatMap((group) => group.entries);
    expect(entries.map((entry) => entry.path)).not.toContain('/aws/lambda');
    for (const { label, path } of originalLinks) {
      expect(entries.find((entry) => entry.path === path)?.label, path).toBe(label);
      expect(
        SCREENS.some((screen) => screen.paths.includes(path)),
        path,
      ).toBe(true);
    }
  });

  it('writes the original links in their original order', () => {
    const paths = originalLinks.map((link) => link.path);
    const writtenPaths = ENTRIES.flatMap((group) => group.entries.map((entry) => entry.path));
    expect(writtenPaths.filter((path) => paths.includes(path))).toEqual(paths);
  });
});

describe("Lambda's landing page and list (issue 699)", () => {
  const route = '/aws/lambda';
  const list = '/aws/lambda/functions';
  const listPaths = [list];

  it('declares the introduction of its landing page', () => {
    expect(INTRODUCTION).toBe('Functions that run your code each time they are invoked.');
  });

  it('registers no screen at its route and its list at its own path', () => {
    expect(SCREENS.filter((screen) => screen.paths.includes(route))).toEqual([]);
    const own = SCREENS.filter((screen) => screen.paths.includes(list));
    expect(own).toHaveLength(1);
    expect(own[0]?.paths).toEqual(listPaths);
  });

  it('shows the landing page at its route and the list, with its title and crumbs, at its own path', () => {
    expect(areaPage(route)).toMatchObject({ kind: 'landing', introduction: INTRODUCTION });
    for (const path of listPaths) {
      expect(areaPage(path)).toMatchObject({
        kind: 'screen',
        screen: { title: 'Event Functions', crumbs: [{ text: 'Event Functions' }] },
      });
    }
  });

  it("keeps the navigation header of every screen at the service's route", () => {
    expect(SCREENS.length).toBeGreaterThan(0);
    for (const { navigation } of SCREENS) {
      expect(navigation.header.href).toBe(route);
    }
  });
});

describe("Lambda's function page paths that name a tab by a segment (issue 730)", () => {
  const FUNCTION_PATH = '/aws/lambda/functions/function/orders';

  it.each(['code', 'configuration', 'test', 'monitor', 'aliases', 'versions'])(
    'shows the area’s "No screen yet" page at …/function/<name>/%s, below the function’s own screen',
    (segment) => {
      expect(areaPage(FUNCTION_PATH)).toMatchObject({ kind: 'screen', params: { name: 'orders' } });
      const page = areaPage(`${FUNCTION_PATH}/${segment}`);
      expect(page).toMatchObject({
        kind: 'part',
        service: { route: '/lambda' },
        first: { address: '/aws/lambda' },
        above: { params: { name: 'orders' } },
      });
      expect(areaPageTitle(page)).toBe('No screen yet');
    },
  );
});
