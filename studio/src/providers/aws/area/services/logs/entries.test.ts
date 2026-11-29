import { describe, expect, it } from 'vitest';

import { areaPage } from '../../area-page';
import { entryFaults, entryHasScreen } from '../../entries';
import { collectScreens } from '../../screens';
import { ENTRIES, INTRODUCTION } from './entries';
import { SCREENS } from './screens';

const folder = 'logs';
const service = '/logs';
const screens = collectScreens([{ folder, screens: SCREENS }]);
const entries = ENTRIES.flatMap((group) => group.entries);

const requiredEntries = [
  ['Log groups', '/aws/logs/log-groups', 'ListLogGroups'],
  ['Log streams', '/aws/logs/log-streams', 'DescribeLogStreams'],
  ['Deliveries', '/aws/logs/deliveries', 'DescribeDeliveries'],
  ['Delivery destinations', '/aws/logs/delivery-destinations', 'DescribeDeliveryDestinations'],
  ['Delivery sources', '/aws/logs/delivery-sources', 'DescribeDeliverySources'],
  ['Destinations', '/aws/logs/destinations', 'DescribeDestinations'],
  ['Export tasks', '/aws/logs/export-tasks', 'DescribeExportTasks'],
  ['Import tasks', '/aws/logs/import-tasks', 'DescribeImportTasks'],
  ['Index policies', '/aws/logs/index-policies', 'DescribeIndexPolicies'],
  ['Integrations', '/aws/logs/integrations', 'ListIntegrations'],
  ['Log anomaly detectors', '/aws/logs/log-anomaly-detectors', 'ListLogAnomalyDetectors'],
  ['Lookup tables', '/aws/logs/lookup-tables', 'DescribeLookupTables'],
  ['Metric filters', '/aws/logs/metric-filters', 'DescribeMetricFilters'],
  ['Queries', '/aws/logs/queries', 'DescribeQueries'],
  ['Query definitions', '/aws/logs/query-definitions', 'DescribeQueryDefinitions'],
  ['Resource policies', '/aws/logs/resource-policies', 'DescribeResourcePolicies'],
  ['Scheduled queries', '/aws/logs/scheduled-queries', 'ListScheduledQueries'],
  ['Subscription filters', '/aws/logs/subscription-filters', 'DescribeSubscriptionFilters'],
];

describe('CloudWatch Logs entries', () => {
  it('lists the required entries in order in one unnamed group', () => {
    expect(ENTRIES.map(({ name, subService }) => [name, subService])).toEqual([[undefined, undefined]]);
    expect(entries.map(({ label, path, listedBy }) => [label, path, listedBy])).toEqual(requiredEntries);
  });

  it('lists the scoped entries inside Log groups', () => {
    const scopedEntries = entries.filter(({ listedInside }) => listedInside !== undefined);
    expect(scopedEntries.map(({ label, listedInside }) => [label, listedInside])).toEqual([
      ['Log streams', '/aws/logs/log-groups'],
      ['Index policies', '/aws/logs/log-groups'],
      ['Subscription filters', '/aws/logs/log-groups'],
    ]);
  });

  it('follows the area entry rules for this service', () => {
    expect(entryFaults([{ folder, groups: ENTRIES }], screens)).toEqual([]);
  });

  it('records where Log streams are shown inside a log group', () => {
    const streams = entries.find(({ path }) => path === '/aws/logs/log-streams');
    expect(streams?.shownIn).toEqual({
      entry: '/aws/logs/log-groups',
      place: 'the "Log streams" section of a log group',
    });
  });

  it('has screens for Log groups and Log streams', () => {
    const builtEntries = entries.filter(({ path }) => entryHasScreen(screens, service, path));
    expect(builtEntries.map(({ label }) => label)).toEqual(['Log groups', 'Log streams']);
  });

  it('registers the group list at its entry path only', () => {
    const list = SCREENS.find((screen) => screen.paths.includes('/aws/logs/log-groups'));
    expect(list?.title).toBe('Log groups');
    expect(SCREENS.find((screen) => screen.paths.includes('/aws/logs'))).toBeUndefined();
  });
});

describe("CloudWatch Logs's landing page and list (issue 699)", () => {
  const route = '/aws/logs';
  const list = '/aws/logs/log-groups';
  const listPaths = [list];

  it('declares the introduction of its landing page', () => {
    expect(INTRODUCTION).toBe('Log groups and log streams that hold the lines your resources write.');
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
        screen: { title: 'Log groups', crumbs: [{ text: 'Log groups' }] },
      });
    }
  });
});
