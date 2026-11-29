import { describe, expect, it } from 'vitest';

import { areaPage } from '../../area-page';
import { entryFaults, entryHasScreen } from '../../entries';
import { collectScreens } from '../../screens';
import { ENTRIES, INTRODUCTION } from './entries';
import { SCREENS } from './screens';

const folder = 'secretsmanager';
const service = '/secretsmanager';
const screens = collectScreens([{ folder, screens: SCREENS }]);
const entries = ENTRIES.flatMap((group) => group.entries);

describe('secretsmanager entries', () => {
  it('follows the area entry rules for this service alone', () => {
    expect(entryFaults([{ folder, groups: ENTRIES }], screens)).toEqual([]);
  });

  it('keeps the built entries and their labels and paths in navigation order', () => {
    const builtEntries = entries.filter(({ path }) => entryHasScreen(screens, service, path));
    expect(builtEntries.map(({ label, path }) => ({ label, path }))).toEqual([
      { label: 'Secrets', path: '/aws/secretsmanager/secrets' },
    ]);
  });

  it('has one unnamed group', () => {
    expect(ENTRIES.map(({ name, subService }) => [name, subService])).toEqual([[undefined, undefined]]);
  });

  it('marks the list entry current on every screen', () => {
    for (const { navigation } of SCREENS) {
      expect(navigation.activeHref).toBe('/aws/secretsmanager/secrets');
      expect(navigation).not.toHaveProperty('items');
    }
  });
});

describe("Secrets Manager's landing page and list (issue 699)", () => {
  const route = '/aws/secretsmanager';
  const list = '/aws/secretsmanager/secrets';
  const listPaths = [list];

  it('declares the introduction of its landing page', () => {
    expect(INTRODUCTION).toBe('Secrets, such as passwords and keys, stored and read by name.');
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
        screen: { title: 'Secrets', crumbs: [{ text: 'Secrets' }] },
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
