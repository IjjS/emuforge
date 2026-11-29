import { describe, expect, it } from 'vitest';

import { areaPage } from '../../area-page';
import { entryFaults, entryHasScreen } from '../../entries';
import { collectScreens } from '../../screens';
import { ENTRIES, INTRODUCTION } from './entries';
import { SCREENS } from './screens';

const folder = 'cloudwatch';
const screens = collectScreens([{ folder, screens: SCREENS }]);
const entries = ENTRIES.flatMap(({ entries }) => entries);

it('lists the seven entries in order in one unnamed group', () => {
  expect(ENTRIES.map(({ name, subService }) => [name, subService])).toEqual([[undefined, undefined]]);
  expect(entries.map(({ label, path, listedBy }) => [label, path, listedBy])).toEqual([
    ['Alarms', '/aws/cloudwatch/alarms', 'DescribeAlarms'],
    ['Alarm mute rules', '/aws/cloudwatch/alarm-mute-rules', 'ListAlarmMuteRules'],
    ['Anomaly detectors', '/aws/cloudwatch/anomaly-detectors', 'DescribeAnomalyDetectors'],
    ['Dashboards', '/aws/cloudwatch/dashboards', 'ListDashboards'],
    ['Insight rules', '/aws/cloudwatch/insight-rules', 'DescribeInsightRules'],
    ['Metric streams', '/aws/cloudwatch/metric-streams', 'ListMetricStreams'],
    ['Metrics', '/aws/cloudwatch/metrics', 'ListMetrics'],
  ]);
});

it('meets the area entry rules for this service', () => {
  expect(entryFaults([{ folder, groups: ENTRIES }], screens)).toEqual([]);
});

it('builds only the Alarms entry and serves its list at its own path only', () => {
  const built = entries.filter(({ path }) => entryHasScreen(screens, '/cloudwatch', path));
  expect(built.map(({ label }) => label)).toEqual(['Alarms']);
  const list = SCREENS.find(({ paths }) => paths.includes('/aws/cloudwatch/alarms'));
  expect(list?.title).toBe('Alarms');
  expect(SCREENS.find(({ paths }) => paths.includes('/aws/cloudwatch'))).toBeUndefined();
});

describe("CloudWatch's landing page and list (issue 699)", () => {
  const route = '/aws/cloudwatch';
  const list = '/aws/cloudwatch/alarms';
  const listPaths = [list];

  it('declares the introduction of its landing page', () => {
    expect(INTRODUCTION).toBe('Metrics of your resources, and alarms that watch them.');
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
        screen: { title: 'Alarms', crumbs: [{ text: 'Alarms' }] },
      });
    }
  });
});
