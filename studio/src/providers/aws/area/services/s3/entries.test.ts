import { describe, expect, it } from 'vitest';

import { areaPage, areaPageTitle } from '../../area-page';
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

describe('S3\'s "No screen yet" page (issue 731, the removed checks of the area\'s no-screen part)', () => {
  it.each([
    '/aws/s3/anything/at/all',
    '/aws/s3/',
    '/aws/s3/no-such-part',
    '/aws/s3/bucket/b/property/tags/edit',
    '/aws/s3/buckets/a%2Fb/metrics',
  ])(
    '%s, a path no screen has → the page for that part of S3, titled "No screen yet", its first action the landing page',
    (path) => {
      const page = areaPage(path);

      expect(page).toMatchObject({ kind: 'part', service: { route: '/s3' }, first: { address: '/aws/s3' } });
      expect(areaPageTitle(page)).toBe('No screen yet');
    },
  );

  it('two such paths give the same page of the same service, the same first action and the same side navigation', () => {
    const first = areaPage('/aws/s3/anything/at/all');
    const second = areaPage('/aws/s3/no-such-part');

    expect(second).toMatchObject({ kind: 'part', service: first.kind === 'part' ? first.service : undefined });
    expect(first.kind === 'part' && first.first).toEqual(second.kind === 'part' && second.first);
    expect(first.kind === 'part' && first.navigation).toEqual(second.kind === 'part' && second.navigation);
  });

  it('a path below no screen of S3 has no current link in the side navigation', () => {
    const page = areaPage('/aws/s3/no-such-part');

    expect(page.kind === 'part' && page.navigation.activeHref).toBe('');
  });

  it('a path below a bucket’s page keeps that page’s crumbs: the bucket’s name decoded once, its address as the path carries it', () => {
    const page = areaPage('/aws/s3/buckets/a%2Fb/metrics');

    expect(page.kind === 'part' && page.above?.params).toMatchObject({ name: 'a/b' });
    expect(page.kind === 'part' && page.above?.address).toBe('/aws/s3/buckets/a%2Fb');
  });

  it('the landing page, the list and a path of no service stay what they are', () => {
    expect(areaPage('/aws/s3')).toMatchObject({ kind: 'landing' });
    expect(areaPage('/aws/s3/buckets')).toMatchObject({ kind: 'screen' });
    expect(areaPage('/aws/does-not-exist')).toEqual({ kind: 'not-found' });
  });
});
