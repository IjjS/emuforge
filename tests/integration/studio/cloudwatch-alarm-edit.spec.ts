// Editing an alarm (S4): what a save keeps, what it does when the alarm changed or went outside, and the alarms
// Studio cannot edit, in the built app in front of a real engine and emulator (test-criteria.md, issue 70).
//
// `studio.cloudwatch-edit-keeps-what-the-form-does-not-offer`.
// The file's other checks were moved to request checks and unit tests (issue 741).
//
// Each check names its alarms with its own prefix `<p>` and deletes every alarm under it when it ends
// (`CloudWatchSeeded`). What the emulator holds is read directly. Words, direct calls and readers:
// `services/cloudwatch/cloudwatch.ts`.

import { expect, startStack, test } from './support';
import { expectPairs } from './support/aws-entries';
import { ACTION, addressOf } from './support/frame';
import { Lines } from './support/lines';
import { checkPrefix } from './support/service-screens';
import {
  alarmForm,
  alarmPath,
  alarmSaved,
  alarmScreen,
  alarmWhen,
  answered,
  CloudWatchSeeded,
  EDIT_ALARM,
  editAlarmPath,
  expectShown,
  expectFlash,
  expectHeading,
  finish,
  metricAlarmDirect,
  NOT_A_TOPIC,
  openAlarm,
  openEdit,
  selectOf,
  tagsDirect,
  tokenOf,
} from './services/cloudwatch/cloudwatch';

test('studio.cloudwatch-edit-keeps-what-the-form-does-not-offer', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'cw-edit');
  const seeded = new CloudWatchSeeded(ctx, port, p);
  const action = `arn:aws:lambda:us-east-1:000000000000:function:${p}-fn`;
  const name = await seeded.metricAlarm(`${p}-edit`, {
    Threshold: 5,
    EvaluationPeriods: 3,
    Unit: 'Seconds',
    AlarmDescription: 'before',
    AlarmActions: [action],
    Tags: [{ Key: 'team', Value: 'core' }],
  });
  /** What a save must keep or change, as the emulator reports it. */
  const kept = async () => {
    const direct = await metricAlarmDirect(ctx, port, name);
    return {
      threshold: direct.Threshold,
      unit: direct.Unit,
      description: direct.AlarmDescription,
      alarmActions: direct.AlarmActions,
      datapoints: direct.DatapointsToAlarm ?? null,
      missing: direct.TreatMissingData ?? null,
      tags: await tagsDirect(ctx, port, direct.AlarmArn),
    };
  };
  const before = {
    threshold: 5,
    unit: 'Seconds',
    description: 'before',
    alarmActions: [action],
    datapoints: null,
    missing: null,
    tags: [{ Key: 'team', Value: 'core' }],
  };

  await lines.line(
    'Open it, press "Edit" → the form shows the name as text, the alarm\'s values, "3 out of 3", "Missing", and the action listed with "Not a topic in the emulator"',
    async () => {
      expect(await kept(), 'the alarm before the edit, directly').toEqual(before);
      const direct = await metricAlarmDirect(ctx, port, name);
      expect(
        { period: direct.Period, actionsEnabled: direct.ActionsEnabled },
        'the period and the actions of the alarm, directly',
      ).toEqual({ period: 60, actionsEnabled: true });
      const form = alarmForm(page);
      await openAlarm(page, name);
      await alarmScreen(page).edit.click(ACTION);
      await expect(page, 'the edit form, at its address').toHaveURL(addressOf(editAlarmPath(name)));
      await expectHeading(page, EDIT_ALARM);
      await expect(form.threshold, "the alarm's threshold").toHaveValue('5', { timeout: 15_000 });

      await expect(form.form.getByText(name, { exact: true }), 'the name as text').toBeVisible();
      await expect(form.main.getByRole('textbox', { name: 'Name', exact: true }), 'no field takes a name').toHaveCount(0);
      await expect(form.description, "the alarm's description").toHaveValue('before');
      // The emulator lists no metric of the alarm's namespace, so the form names the metric in its text fields.
      await expect(form.noDataYet, '"Enter a metric that has no data yet" is on').toBeChecked();
      await expect(form.namespaceText, "the alarm's namespace").toHaveValue(seeded.namespace);
      await expect(form.metricNameText, "the alarm's metric").toHaveValue('Errors');
      await expect(form.periods, "the alarm's evaluation periods").toHaveValue('3');
      await expect(form.datapoints, 'the data points to alarm the alarm does not hold').toHaveValue('3');
      await expect(form.form.getByText(alarmWhen(3, 3), { exact: true }), `"${alarmWhen(3, 3)}"`).toBeVisible();
      await expectShown(selectOf(form.missingData), ['Missing'], 'the missing data treatment');
      await expectShown(selectOf(form.statistic), ['Sum'], "the alarm's statistic");
      await expectShown(selectOf(form.period), ['1 minute'], "the alarm's period of 60 seconds");
      await expect(form.enableActions, "the alarm's actions are on").toBeChecked();
      await expectShown(selectOf(form.comparison), ['Greater than'], "the alarm's comparison");
      const token = tokenOf(form.inAlarm, 1);
      await expectShown(token.description, [action], 'the action listed under "In alarm"');
      await expectShown(token.tags, [NOT_A_TOPIC], 'what the form says of an action that is no topic');
    },
  );

  await lines.line(
    'Change the threshold to 7 and save → the alarm\'s page opens with "Alarm `<p>-edit` saved." and shows 7; the emulator reports the threshold 7, the unit `Seconds`, the description `before`, that alarm action, no data points to alarm, no treatment of missing data, and the tag `team` = `core`',
    async () => {
      const form = alarmForm(page);
      await openEdit(page, name, '5');
      await form.threshold.fill('7', ACTION);
      await answered(page, 'PutMetricAlarm', () => form.save.click(ACTION));

      await expect(page, "the alarm's page, at its address").toHaveURL(addressOf(alarmPath(name)), { timeout: 20_000 });
      await expectHeading(page, name);
      await expectFlash(page, 'success', alarmSaved(name));
      await expectPairs(page, { Threshold: '7' });
      expect(await kept(), 'the alarm after the save, directly').toEqual({ ...before, threshold: 7 });
    },
  );

  await finish(lines, seeded);
});

// ---------------------------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------------------------------

