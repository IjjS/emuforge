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

describe("RDS's screens", () => {
  it('S1 at /aws/rds/instances only (the route is the landing page\'s), S3 at its instance path, with titles, crumbs and "DB instances" active', () => {
    expect(SCREENS.some(({ paths }) => paths.includes('/aws/rds'))).toBe(false);
    expect(title('/aws/rds/instances')).toBe('DB instances');
    expect(crumbs('/aws/rds/instances')).toEqual([{ text: 'DB instances' }]);

    const instance = '/aws/rds/instances/instance/{id}';
    expect(title(instance, { id: 'app-db' })).toBe('app-db');
    expect(crumbs(instance, { id: 'app-db' })).toEqual([
      { text: 'DB instances', href: '/aws/rds/instances' },
      { text: 'app-db' },
    ]);
    for (const path of ['/aws/rds/instances', instance]) {
      expect(screenAt(path).navigation.activeHref).toBe('/aws/rds/instances');
      expect(screenAt(path).navigation.header).toEqual({ text: 'RDS', href: '/aws/rds' });
    }
  });

  it('the DB snapshots at their entry, which is active', () => {
    const path = '/aws/rds/db-snapshots';
    expect(title(path)).toBe('DB snapshots');
    expect(crumbs(path)).toEqual([{ text: 'DB snapshots' }]);
    expect(screenAt(path).navigation.activeHref).toBe(path);
  });

  it('the restore of a DB snapshot below its list, whose entry stays active', () => {
    const path = '/aws/rds/db-snapshots/restore/{id}';
    expect(title(path, { id: 'rds:app-db' })).toBe('Restore DB snapshot');
    expect(crumbs(path, { id: 'rds:app-db' })).toEqual([
      { text: 'DB snapshots', href: '/aws/rds/db-snapshots' },
      { text: 'Restore DB snapshot' },
    ]);
    expect(screenAt(path).navigation.activeHref).toBe('/aws/rds/db-snapshots');
  });

  it('the DB subnet groups at their entry and their create form below it, the entry active on both', () => {
    const path = '/aws/rds/db-subnet-groups';
    expect(title(path)).toBe('DB subnet groups');
    expect(crumbs(path)).toEqual([{ text: 'DB subnet groups' }]);
    expect(title(`${path}/create`)).toBe('Create DB subnet group');
    expect(crumbs(`${path}/create`)).toEqual([
      { text: 'DB subnet groups', href: path },
      { text: 'Create DB subnet group' },
    ]);
    for (const at of [path, `${path}/create`]) expect(screenAt(at).navigation.activeHref).toBe(path);
  });

  it.each([
    ['/aws/rds/db-parameter-groups', 'DB parameter group'],
    ['/aws/rds/db-cluster-parameter-groups', 'DB cluster parameter group'],
  ])('the parameter groups at %s, their create form and a group below it, the entry active on each', (path, one) => {
    const list = { text: `${one}s`, href: path };
    const group = `${path}/group/{name}`;
    expect(title(path)).toBe(`${one}s`);
    expect(crumbs(path)).toEqual([{ text: `${one}s` }]);
    expect(title(`${path}/create`)).toBe(`Create ${one}`);
    expect(crumbs(`${path}/create`)).toEqual([list, { text: `Create ${one}` }]);
    expect(title(group, { name: 'default.postgres18' })).toBe('default.postgres18');
    expect(crumbs(group, { name: 'default.postgres18' })).toEqual([list, { text: 'default.postgres18' }]);
    for (const at of [path, `${path}/create`, group]) expect(screenAt(at).navigation.activeHref).toBe(path);
  });

  it('every screen has a path below /aws/rds, a title, crumbs and a navigation, and no path twice', () => {
    const paths: string[] = [];
    for (const screen of SCREENS) {
      expect(screen.paths.length).toBeGreaterThan(0);
      for (const path of screen.paths) {
        expect(patternFault(path)).toBeUndefined();
        expect(path === '/aws/rds' || path.startsWith('/aws/rds/')).toBe(true);
        expect(paths.some((other) => samePatterns(other, path))).toBe(false);
        paths.push(path);
        const sample = Object.fromEntries([...path.matchAll(/\{(\w+)\}/g)].map(([, name]) => [name, 'x-1']));
        expect(title(path, sample)).not.toBe('');
        expect(crumbs(path, sample).length).toBeGreaterThan(0);
      }
      expect(screen.navigation.header.text).toBe('RDS');
      expect(screen.navigation.items).toBeUndefined();
      expect(findResourceEntry(ENTRIES, screen.navigation.activeHref)).toBeDefined();
    }
  });
});
