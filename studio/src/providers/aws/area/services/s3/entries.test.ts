import { describe, expect, it } from 'vitest';

import { areaPage } from '../../area-page';
import { entryFaults } from '../../entries';
import { collectScreens } from '../../screens';
import { ENTRIES, INTRODUCTION } from './entries';
import { SCREENS } from './screens';

const originalLinks = [{ label: 'General purpose buckets', path: '/aws/s3/buckets' }];

describe("S3's entries (issue 650)", () => {
  it('follows the area entry rules when collected on its own', () => {
    const screens = collectScreens([{ folder: 's3', screens: SCREENS }]);
    expect(entryFaults([{ folder: 's3', groups: ENTRIES }], screens)).toEqual([]);
  });

  it('has one unnamed group for its model, without a sub-service', () => {
    expect(ENTRIES).toHaveLength(1);
    expect(ENTRIES[0]?.name).toBeUndefined();
    expect(ENTRIES[0]?.subService).toBeUndefined();
  });

  it('keeps the original link labels and addresses at registered screens below the service route', () => {
    const entries = ENTRIES.flatMap((group) => group.entries);
    expect(entries.map((entry) => entry.path)).not.toContain('/aws/s3');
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

describe("S3's landing page and list (issue 699)", () => {
  const route = '/aws/s3';
  const list = '/aws/s3/buckets';
  const listPaths = [list];

  it('declares the introduction of its landing page', () => {
    expect(INTRODUCTION).toBe('Buckets, and the objects stored in them.');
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
        screen: { title: 'Buckets', crumbs: [{ text: 'Buckets' }] },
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
