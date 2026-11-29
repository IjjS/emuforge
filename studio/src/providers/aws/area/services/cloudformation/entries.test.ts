import { describe, expect, it } from 'vitest';

import { areaPage } from '../../area-page';
import { entryFaults, entryHasScreen } from '../../entries';
import { collectScreens } from '../../screens';
import { ENTRIES, INTRODUCTION } from './entries';
import { SCREENS } from './screens';

const folder = 'cloudformation';
const service = '/cloudformation';
const screens = collectScreens([{ folder, screens: SCREENS }]);
const entries = ENTRIES.flatMap((group) => group.entries);

describe('cloudformation entries', () => {
  it('follows the area entry rules for this service alone', () => {
    expect(entryFaults([{ folder, groups: ENTRIES }], screens)).toEqual([]);
  });

  it('keeps the built entries and their labels and paths in navigation order', () => {
    const builtEntries = entries.filter(({ path }) => entryHasScreen(screens, service, path));
    expect(builtEntries.map(({ label, path }) => ({ label, path }))).toEqual([
      { label: 'Stacks', path: '/aws/cloudformation/stacks' },
    ]);
  });

  it('has one unnamed group', () => {
    expect(ENTRIES.map(({ name, subService }) => [name, subService])).toEqual([[undefined, undefined]]);
  });

  it('marks the list entry current on every screen', () => {
    for (const { navigation } of SCREENS) {
      expect(navigation.activeHref).toBe('/aws/cloudformation/stacks');
      expect(navigation).not.toHaveProperty('items');
    }
  });
});

describe("CloudFormation's landing page and list (issue 699)", () => {
  const route = '/aws/cloudformation';
  const list = '/aws/cloudformation/stacks';
  const listPaths = [list];

  it('declares the introduction of its landing page', () => {
    expect(INTRODUCTION).toBe('Stacks of resources that are created, changed and deleted together from a template.');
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
        screen: { title: 'Stacks', crumbs: [{ text: 'Stacks' }] },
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
