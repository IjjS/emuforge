import { describe, expect, it } from 'vitest';

import { areaPage } from '../../area-page';
import { entryFaults, entryHasScreen } from '../../entries';
import { collectScreens } from '../../screens';
import { ENTRIES, INTRODUCTION } from './entries';
import { SCREENS } from './screens';

const folder = 'ssm';
const service = '/ssm';
const screens = collectScreens([{ folder, screens: SCREENS }]);
const entries = ENTRIES.flatMap((group) => group.entries);

describe('ssm entries', () => {
  it('follows the area entry rules for this service alone', () => {
    expect(entryFaults([{ folder, groups: ENTRIES }], screens)).toEqual([]);
  });

  it('keeps the built entries and their labels and paths in navigation order', () => {
    const builtEntries = entries.filter(({ path }) => entryHasScreen(screens, service, path));
    expect(builtEntries.map(({ label, path }) => ({ label, path }))).toEqual([
      { label: 'Parameter Store', path: '/aws/ssm/parameters' },
    ]);
  });

  it('has one unnamed group', () => {
    expect(ENTRIES.map(({ name, subService }) => [name, subService])).toEqual([[undefined, undefined]]);
  });

  it('registers the list at the entry path only', () => {
    const list = SCREENS.find((screen) => screen.paths.includes('/aws/ssm/parameters'));
    expect(list?.title).toBe('Parameter Store');
    expect(SCREENS.find((screen) => screen.paths.includes('/aws/ssm'))).toBeUndefined();
  });

  it('keeps the service header and marks the list entry current on every screen', () => {
    for (const { navigation } of SCREENS) {
      expect(navigation.header).toEqual({ text: 'Systems Manager', href: '/aws/ssm' });
      expect(navigation.activeHref).toBe('/aws/ssm/parameters');
      expect(navigation).not.toHaveProperty('items');
    }
  });
});

describe("Systems Manager's landing page and list (issue 699)", () => {
  const route = '/aws/ssm';
  const list = '/aws/ssm/parameters';
  const listPaths = [list];

  it('declares the introduction of its landing page', () => {
    expect(INTRODUCTION).toBe('Configuration values kept as parameters, and tools that operate on your resources.');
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
        screen: { title: 'Parameter Store', crumbs: [{ text: 'Parameter Store' }] },
      });
    }
  });

  it('leads the crumb of the detail and create/edit screens to the parameter list at its own path', () => {
    const query = new URLSearchParams({ name: '/app/p' });
    for (const path of ['/aws/ssm/parameters/detail', '/aws/ssm/parameters/create', '/aws/ssm/parameters/edit']) {
      const screen = SCREENS.find((candidate) => candidate.paths.includes(path));
      const { crumbs } = screen ?? {};
      const resolved = typeof crumbs === 'function' ? crumbs({}, query) : (crumbs ?? []);
      expect(resolved[0]).toEqual({ text: 'Parameter Store', href: list });
    }
  });
});
