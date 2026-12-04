// Deleting an alarm from the list (S1) and from its page (S3), and the delete the emulator refuses, in the built app
// in front of a real engine and emulator (test-criteria.md, issue 70).
//
// `studio.cloudwatch-delete-alarm-from-the-list`.
// The file's other checks were moved to request checks and unit tests (issue 741).
//
// Each check names its alarms with its own prefix `<p>` and deletes every alarm under it when it ends
// (`CloudWatchSeeded`). What the emulator holds is read directly. Words, direct calls and readers:
// `services/cloudwatch/cloudwatch.ts`.

import { expect, startStack, test } from './support';
import { ACTION } from './support/frame';
import { Lines } from './support/lines';
import { checkPrefix } from './support/service-screens';
import {
  alarmDeleted,
  alarmList,
  alarmsDirect,
  answered,
  CloudWatchSeeded,
  confirmWith,
  DELETE,
  deleteHeading,
  dialogHeader,
  dialogOf,
  eventually,
  expectShown,
  expectAlarms,
  expectFlash,
  finish,
  namesOf,
  openAlarms,
} from './services/cloudwatch/cloudwatch';

test('studio.cloudwatch-delete-alarm-from-the-list', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'cw-del');
  const seeded = new CloudWatchSeeded(ctx, port, p);
  const del = await seeded.metricAlarm(`${p}-del`, { TreatMissingData: 'ignore' });
  const stay = await seeded.metricAlarm(`${p}-stay`, { TreatMissingData: 'ignore' });

  await lines.line(
    'Filter by `<p>-`, select `<p>-del`, press "Delete", type `delete` and confirm → "Alarm `<p>-del` deleted.", the row is gone and `<p>-stay` is listed; the emulator holds `<p>-stay` and not `<p>-del`',
    async () => {
      const s = alarmList(page);
      await openAlarms(page, `${p}-`);
      await expectAlarms(page, [del, stay]);
      await s.radio(del).check(ACTION);
      await s.del.click(ACTION);
      await expectShown(dialogHeader(page), [deleteHeading(del)], 'the dialog names the alarm');
      await answered(page, 'DeleteAlarms', () => confirmWith(page, 'delete', DELETE));
      await expectFlash(page, 'success', alarmDeleted(del));
      await expect(dialogOf(page), 'the dialog after the delete').toHaveCount(0);
      await expectAlarms(page, [stay]);
      expect(
        await eventually(5_000, async () => namesOf(await alarmsDirect(ctx, port, `${p}-`)), (held) => held.length === 1),
        'the alarms under the prefix, directly',
      ).toEqual([stay]);
    },
  );

  await finish(lines, seeded);
});

// ---------------------------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------------------------------

