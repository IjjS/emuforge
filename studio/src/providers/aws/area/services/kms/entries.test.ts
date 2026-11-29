import { describe, expect, it } from 'vitest';

import { areaPage } from '../../area-page';
import { entryFaults, entryHasScreen } from '../../entries';
import { collectScreens } from '../../screens';
import { ENTRIES, INTRODUCTION } from './entries';
import { SCREENS } from './screens';

const folder = 'kms';
const service = '/kms';
const screens = collectScreens([{ folder, screens: SCREENS }]);
const entries = ENTRIES.flatMap((group) => group.entries);

describe('kms entries', () => {
  it('follows the area entry rules for this service alone', () => {
    expect(entryFaults([{ folder, groups: ENTRIES }], screens)).toEqual([]);
  });

  it('keeps the built entries and their labels and paths in navigation order', () => {
    const builtEntries = entries.filter(({ path }) => entryHasScreen(screens, service, path));
    expect(builtEntries.map(({ label, path }) => ({ label, path }))).toEqual([
      { label: 'Customer managed keys', path: '/aws/kms/keys' },
    ]);
  });

  it('has one unnamed group', () => {
    expect(ENTRIES.map(({ name, subService }) => [name, subService])).toEqual([[undefined, undefined]]);
  });

  it('registers the list at the entry path only', () => {
    const list = SCREENS.find((screen) => screen.paths.includes('/aws/kms/keys'));
    expect(list?.title).toBe('Customer managed keys');
    expect(SCREENS.find((screen) => screen.paths.includes('/aws/kms'))).toBeUndefined();
  });

  it('keeps the service header and marks the list entry current on every screen', () => {
    for (const { navigation } of SCREENS) {
      expect(navigation.header).toEqual({ text: 'KMS', href: '/aws/kms' });
      expect(navigation.activeHref).toBe('/aws/kms/keys');
      expect(navigation).not.toHaveProperty('items');
    }
  });
});

describe("KMS's landing page and list (issue 699)", () => {
  const route = '/aws/kms';
  const list = '/aws/kms/keys';
  const listPaths = [list];

  it('declares the introduction of its landing page', () => {
    expect(INTRODUCTION).toBe('Keys that encrypt, decrypt and sign, and the aliases that name them.');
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
        screen: { title: 'Customer managed keys', crumbs: [{ text: 'Customer managed keys' }] },
      });
    }
  });

  it('leads the crumb of the create and key screens to the key list at its own path', () => {
    const crumbsOf = (path: string) => {
      const screen = SCREENS.find((candidate) => candidate.paths.includes(path));
      const { crumbs } = screen ?? {};
      return typeof crumbs === 'function' ? crumbs({ keyid: 'k-1' }, new URLSearchParams()) : (crumbs ?? []);
    };
    for (const path of ['/aws/kms/keys/create', '/aws/kms/keys/{keyid}']) {
      expect(crumbsOf(path)[0]).toEqual({ text: 'Customer managed keys', href: list });
    }
  });
});
