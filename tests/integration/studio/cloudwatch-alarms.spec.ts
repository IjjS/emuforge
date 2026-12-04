// The Alarms list (S1), an alarm's address, a missing alarm and the service's entries, in the built app in front of
// a real engine and emulator (test-criteria.md, issue 70).
//
// `studio.cloudwatch-alarms-made-outside-are-listed`.
// The file's other checks were moved to request checks and unit tests (issue 741).
//
// Each check names its alarms with its own prefix `<p>` and deletes every alarm under it when it ends
// (`CloudWatchSeeded`). What the emulator holds is read directly. Words, direct calls and readers:
// `services/cloudwatch/cloudwatch.ts`.

import { expect, startStack, test } from './support';
import { Lines } from './support/lines';
import { checkPrefix } from './support/service-screens';
import {
  actionsText,
  alarmList,
  ALARMS,
  ALARMS_PATH,
  alarmsDirect,
  chooseState,
  CloudWatchSeeded,
  eventually,
  expectAlarms,
  expectEmpty,
  expectRows,
  finish,
  filterAlarms,
  LOG_QUERY,
  metricAlarmDirect,
  NO_ALARMS_MATCH,
  open,
  openAlarms,
  rowsOf,
  stateText,
} from './services/cloudwatch/cloudwatch';

test('studio.cloudwatch-alarms-made-outside-are-listed', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'cw-listed');
  const seeded = new CloudWatchSeeded(ctx, port, p);
  const inAlarm = await seeded.metricAlarm(`${p}-a-alarm`, { TreatMissingData: 'breaching' });
  const ok = await seeded.metricAlarm(`${p}-b-ok`, { TreatMissingData: 'notBreaching' });
  // Which state the evaluation gives each treatment is the emulator's own; the check needs two that differ.
  const stateOf = async (name: string) => (await metricAlarmDirect(ctx, port, name)).StateValue;
  const given = await eventually(
    15_000,
    async () => [await stateOf(inAlarm), await stateOf(ok)] as const,
    ([a, b]) => a !== undefined && b !== undefined && a !== b,
  );
  if (given[0] === undefined || given[1] === undefined || given[0] === given[1]) {
    throw new Error(`the emulator reports the two metric alarms in ${String(given[0])} and ${String(given[1])}, not in two states that differ`);
  }
  const rule = `ALARM("${inAlarm}")`;
  const both = await seeded.compositeAlarm(`${p}-c-both`, rule);
  const log = await seeded.logAlarm(`${p}-d-log`, `${p}/group`);

  await lines.line(
    'Open Alarms and filter by `<p>-` → four rows in the order of the names; `<p>-a-alarm` shows "Metric alarm" and its condition in one line with `Errors`, the comparison, 1 and "1 out of 1" of 1 minute; the state of each metric alarm is the word of Studio for the state the emulator reports for it; `<p>-c-both` shows "Composite alarm" and its rule; `<p>-d-log` shows "Log alarm" and its query; each row says whether its actions are on, as the emulator reports',
    async () => {
      const direct = await alarmsDirect(ctx, port, `${p}-`);
      const actions = new Map(
        [...direct.metric, ...direct.composite, ...direct.log].map((a) => [a.AlarmName, actionsText(a.ActionsEnabled)]),
      );
      expect([...actions.keys()].sort(), 'the four alarms, directly').toEqual([inAlarm, ok, both, log]);
      await openAlarms(page, `${p}-`);
      await expectRows(
        alarmList(page).table,
        (r) => ({ name: r.Name, type: r.Type, condition: r.Condition, actions: r.Actions }),
        [
          {
            name: inAlarm,
            type: 'Metric alarm',
            condition: 'Errors greater than 1 (1 out of 1 periods, 1 minute each)',
            actions: actions.get(inAlarm),
          },
          {
            name: ok,
            type: 'Metric alarm',
            condition: 'Errors greater than 1 (1 out of 1 periods, 1 minute each)',
            actions: actions.get(ok),
          },
          { name: both, type: 'Composite alarm', condition: rule, actions: actions.get(both) },
          { name: log, type: 'Log alarm', condition: LOG_QUERY, actions: actions.get(log) },
        ],
        'the four alarms with their type, condition and actions',
      );
      // An evaluation may still move a state: the rows, read again after a refresh of the list, are compared with a
      // direct read made around them, until the two agree.
      await expect
        .poll(
          async () => {
            const before = [await stateOf(inAlarm), await stateOf(ok)];
            await openAlarms(page, `${p}-`);
            const shown = (await rowsOf(alarmList(page).table)).slice(0, 2).map((r) => r.State);
            const after = [await stateOf(inAlarm), await stateOf(ok)];
            return before.join() === after.join() && shown.join() === after.map((state) => stateText(state)).join();
          },
          { message: "Studio's words for the states the emulator reports for the two metric alarms", timeout: 30_000 },
        )
        .toBe(true);
    },
  );

  await lines.line(
    'Choose, with the same filter, the state the emulator reports for `<p>-a-alarm` → it is listed and `<p>-b-ok` is not; choose the state it reports for `<p>-b-ok` → the reverse',
    async () => {
      const shown = async () => (await rowsOf(alarmList(page).table)).map((r) => r.Name);
      const expectListed = (listed: string, not: string) =>
        expect
          .poll(async () => ({ listed: (await shown()).includes(listed), not: (await shown()).includes(not) }), {
            message: `${listed} is listed and ${not} is not`,
            timeout: 15_000,
          })
          .toEqual({ listed: true, not: false });
      await openAlarms(page, `${p}-`);
      await expectAlarms(page, [inAlarm, ok, both, log]);
      const [stateOfFirst, stateOfSecond] = [await stateOf(inAlarm), await stateOf(ok)];
      expect(stateOfFirst, 'the two alarms report two states that differ').not.toBe(stateOfSecond);
      await chooseState(page, stateOfFirst ?? '');
      await expectListed(inAlarm, ok);
      await chooseState(page, stateOfSecond ?? '');
      await expectListed(ok, inAlarm);
    },
  );

  await lines.line('Filter by `<P>-A` (the prefix in upper case) with any state → "No alarms match"', async () => {
    await open(page, ALARMS_PATH, ALARMS);
    await filterAlarms(page, `${p.toUpperCase()}-A`);
    await expectEmpty(alarmList(page).table, NO_ALARMS_MATCH);
  });

  await finish(lines, seeded);
});

// ---------------------------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------------------------------

