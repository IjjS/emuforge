import { describe, expect, it } from 'vitest';

import { areaPage } from '../../area-page';
import { entryFaults, entryHasScreen } from '../../entries';
import { collectScreens } from '../../screens';
import { ENTRIES, INTRODUCTION } from './entries';
import { SCREENS } from './screens';

const FOLDER = 'vpc';
const SCREENS_WITH_SERVICE = collectScreens([{ folder: FOLDER, screens: SCREENS }]);

const MAIN_LINKS = [
  { label: 'VPCs', path: '/aws/vpc/vpcs' },
  { label: 'Subnets', path: '/aws/vpc/subnets' },
  { label: 'Route tables', path: '/aws/vpc/route-tables' },
  { label: 'Internet gateways', path: '/aws/vpc/internet-gateways' },
];

describe("VPC's entries", () => {
  it('passes the area entry rules when collected on its own', () => {
    expect(entryFaults([{ folder: FOLDER, groups: ENTRIES }], SCREENS_WITH_SERVICE)).toEqual([]);
  });

  it('gives its single API model one unnamed group without a sub-service', () => {
    expect(ENTRIES).toHaveLength(1);
    expect(ENTRIES[0]?.name).toBeUndefined();
    expect(ENTRIES[0]?.subService).toBeUndefined();
  });

  it("keeps main's navigation labels and paths in order, with a screen at each path below the service route", () => {
    const preserved = ENTRIES.flatMap(({ entries }) => entries).slice(0, MAIN_LINKS.length);
    expect(preserved.map(({ label, path }) => ({ label, path }))).toEqual(MAIN_LINKS);
    for (const { path } of preserved) {
      expect(path).not.toBe('/aws/vpc');
      expect(entryHasScreen(SCREENS_WITH_SERVICE, `/${FOLDER}`, path)).toBe(true);
    }
  });
});

describe("VPC's landing page and list (issue 699)", () => {
  const route = '/aws/vpc';
  const list = '/aws/vpc/vpcs';
  const listPaths = [list];

  it('declares the introduction of its landing page', () => {
    expect(INTRODUCTION).toBe('Private networks: VPCs with their subnets, route tables and gateways.');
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
        screen: { title: 'VPCs', crumbs: [{ text: 'VPCs' }] },
      });
    }
  });
});
