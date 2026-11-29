import { describe, expect, it } from 'vitest';

import { findResourceEntry } from '../../entries';
import { patternFault, samePatterns } from '../../screen-paths';
import { ENTRIES } from './entries';
import { SCREENS } from './screens';

const NO_QUERY = new URLSearchParams();

function screenAt(path: string) {
  const screen = SCREENS.find((candidate) => candidate.paths.includes(path));
  expect(screen, path).toBeDefined();
  return screen as NonNullable<typeof screen>;
}

function title(path: string, params: Record<string, string> = {}) {
  const value = screenAt(path).title;
  return typeof value === 'string' ? value : value(params, NO_QUERY);
}

function crumbs(path: string, params: Record<string, string> = {}) {
  const value = screenAt(path).crumbs;
  return typeof value === 'function' ? value(params, NO_QUERY) : value;
}

describe("EC2's screens", () => {
  it('S1 at /aws/ec2/instances only (the route is the landing page\'s), S3 at its instance path, with titles, crumbs and "Instances" active', () => {
    expect(SCREENS.some(({ paths }) => paths.includes('/aws/ec2'))).toBe(false);
    expect(title('/aws/ec2/instances')).toBe('Instances');
    expect(crumbs('/aws/ec2/instances')).toEqual([{ text: 'Instances' }]);

    const instance = '/aws/ec2/instances/instance/{id}';
    expect(title(instance, { id: 'i-0abc' })).toBe('i-0abc');
    expect(crumbs(instance, { id: 'i-0abc' })).toEqual([
      { text: 'Instances', href: '/aws/ec2/instances' },
      { text: 'i-0abc' },
    ]);
    for (const path of ['/aws/ec2/instances', instance]) {
      expect(screenAt(path).navigation.activeHref).toBe('/aws/ec2/instances');
      expect(screenAt(path).navigation.header).toEqual({ text: 'EC2', href: '/aws/ec2' });
    }
  });

  it('every screen has a path below /aws/ec2, a title, crumbs and a navigation, and no path twice', () => {
    const paths: string[] = [];
    for (const screen of SCREENS) {
      expect(screen.paths.length).toBeGreaterThan(0);
      for (const path of screen.paths) {
        expect(patternFault(path)).toBeUndefined();
        expect(path === '/aws/ec2' || path.startsWith('/aws/ec2/')).toBe(true);
        expect(paths.some((other) => samePatterns(other, path))).toBe(false);
        paths.push(path);
        const sample = Object.fromEntries([...path.matchAll(/\{(\w+)\}/g)].map(([, name]) => [name, 'x-1']));
        expect(title(path, sample)).not.toBe('');
        expect(crumbs(path, sample).length).toBeGreaterThan(0);
      }
      expect(screen.navigation.header.text).toBe('EC2');
    }
  });

  it('marks a service entry current on every screen', () => {
    for (const screen of SCREENS) {
      expect(findResourceEntry(ENTRIES, screen.navigation.activeHref), screen.paths[0]).toBeDefined();
    }
  });

  it('leaves navigation items to the service entries on every screen', () => {
    for (const screen of SCREENS) {
      expect(screen.navigation.items, screen.paths[0]).toBeUndefined();
    }
  });
});
