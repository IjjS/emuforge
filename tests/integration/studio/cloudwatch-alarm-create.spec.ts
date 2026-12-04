// Creating an alarm (S2) on a metric that has no data yet, in the built app in front of a real engine and emulator
// (test-criteria.md, issue 70; test-criteria/cloudwatch.md, issue 741).
//
// `studio.cloudwatch-create-alarm-on-a-metric-with-no-data`.
// The file's other checks were moved to request checks and unit tests (issue 741).
//
// Each check names its alarms and topics with its own prefix `<p>` and deletes them when it ends
// (`CloudWatchSeeded`). What the emulator holds is read directly. Words, direct calls and readers:
// `services/cloudwatch/cloudwatch.ts`.

import { expect, startStack, test } from './support';
import { expectPairs, pagePairs } from './support/aws-entries';
import { ACTION, addressOf } from './support/frame';
import { Lines } from './support/lines';
import { checkPrefix } from './support/service-screens';
import {
  alarmCreated,
  alarmDirect,
  alarmForm,
  alarmPath,
  alarmScreen,
  answered,
  chooseOption,
  CloudWatchSeeded,
  CREATE_ALARM,
  CREATE_ALARM_PATH,
  enterMetric,
  expectFlash,
  expectHeading,
  finish,
  metricAlarmDirect,
  namesOf,
  open,
  refreshedUntil,
  stateText,
} from './services/cloudwatch/cloudwatch';

// ---------------------------------------------------------------------------------------------------------------

test('studio.cloudwatch-create-alarm-on-a-metric-with-no-data', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'cw-later');
  const seeded = new CloudWatchSeeded(ctx, port, p);
  const namespace = `${p}/later`;

  /**
   * Creates the alarm `name` on the metric `Orders` of `<p>/later` with `Shop` = `one`, Sum, less than 1 and the
   * missing data treatment of value `missing`, then waits, refreshing its page, until it shows Studio's word for the
   * state the emulator reports for the alarm, asked directly before and after the refresh. Which state the
   * evaluation reaches for a treatment is the emulator's own and is asserted by no line.
   */
  const createAndWait = async (name: string, missing: string) => {
    expect(namesOf(await alarmDirect(ctx, port, name)), 'no alarm of that name, directly').toEqual([]);
    const form = alarmForm(page);
    await open(page, CREATE_ALARM_PATH, CREATE_ALARM);
    await form.name.fill(name, ACTION);
    await enterMetric(page, { namespace, metric: 'Orders', dimension: { name: 'Shop', value: 'one' } });
    await chooseOption(form.statistic, 'Sum');
    await chooseOption(form.period, '60');
    await chooseOption(form.comparison, 'LessThanThreshold');
    await form.threshold.fill('1', ACTION);
    await chooseOption(form.missingData, missing);
    await answered(page, 'PutMetricAlarm', () => form.create.click(ACTION));

    await expect(page, "the alarm's page, at its address").toHaveURL(addressOf(alarmPath(name)), { timeout: 20_000 });
    await expectHeading(page, name);
    await expectFlash(page, 'success', alarmCreated(name));
    await expectPairs(page, { Namespace: namespace, Metric: 'Orders', Dimensions: 'Shop = one' });
    const direct = await metricAlarmDirect(ctx, port, name);
    expect(
      {
        namespace: direct.Namespace,
        metric: direct.MetricName,
        dimensions: direct.Dimensions,
        statistic: direct.Statistic,
        comparison: direct.ComparisonOperator,
        threshold: direct.Threshold,
        missing: direct.TreatMissingData,
      },
      'the alarm, directly, with what the form sent',
    ).toEqual({
      namespace,
      metric: 'Orders',
      dimensions: [{ Name: 'Shop', Value: 'one' }],
      statistic: 'Sum',
      comparison: 'LessThanThreshold',
      threshold: 1,
      missing,
    });

    let reported: string | undefined;
    await refreshedUntil(
      page,
      alarmScreen(page).refresh,
      'DescribeAlarms',
      async () => {
        const before = (await metricAlarmDirect(ctx, port, name)).StateValue;
        await answered(page, 'DescribeAlarms', () => alarmScreen(page).refresh.click(ACTION));
        const shown = (await pagePairs(page)).drawn.State ?? null;
        reported = (await metricAlarmDirect(ctx, port, name)).StateValue;
        return before !== undefined && before === reported && shown === stateText(reported);
      },
      true,
      "the page, refreshed until it does, shows Studio's word for the state the emulator reports",
    );
    ctx.log(`${name}: the emulator reports ${String(reported)}`);
  };

  await lines.line(
    'On Create alarm turn on "Enter a metric that has no data yet", enter the namespace `<p>/later`, the metric `Orders` and the dimension `Shop` = `one`, Sum, less than 1, missing data Breaching, and create `<p>-early` → its page opens with its result; the emulator reports the alarm with the namespace, metric, dimension, statistic, comparison, threshold and treatment of missing data the form sent; the page, refreshed until it does, shows Studio\'s word for the state the emulator reports for the alarm',
    () => createAndWait(`${p}-early`, 'breaching'),
  );

  await lines.line(
    'Create `<p>-quiet` the same way with missing data Not breaching → the emulator reports the alarm with what the form sent; its page, refreshed until it does, shows Studio\'s word for the state the emulator reports for it',
    () => createAndWait(`${p}-quiet`, 'notBreaching'),
  );

  await finish(lines, seeded);
});

// ---------------------------------------------------------------------------------------------------------------

