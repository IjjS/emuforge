// Creating an event bus (S2), changing its description and tags on its page (S3) and deleting it from the list (S1)
// and from its page, in the built app in front of a real engine and emulator (test-criteria.md, issue 75).
//
// `studio.events-delete-bus-from-the-list`.
// The file's other checks were moved to request checks and unit tests (issue 741).
//
// Each check names what it makes with its own prefix `<p>` and removes it when it ends (`EventsSeeded`). What the
// emulator holds afterwards is read directly. Words, direct calls and readers: `services/events/events.ts`.

import { expect, startStack, test } from './support';
import { ACTION } from './support/frame';
import { Lines } from './support/lines';
import { checkPrefix } from './support/service-screens';
import {
  answered,
  busDeleted,
  busesNamedDirect,
  busList,
  CONFIRM_BUS_NAME,
  confirmWith,
  DEFAULT_BUS_CANNOT_BE_DELETED,
  DELETE,
  dialogOf,
  EVENT_BUSES,
  EVENT_BUSES_PATH,
  EventsSeeded,
  eventually,
  expectBuses,
  expectEmpty,
  expectFlash,
  expectUnavailable,
  filterBuses,
  finish,
  NO_BUSES_MATCH,
  open,
} from './services/events/events';

// ---------------------------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------------------------------

test('studio.events-delete-bus-from-the-list', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'ec-gone');
  const seeded = new EventsSeeded(ctx, port, p);
  const name = (await seeded.bus(`${p}-gone`)).Name;

  await lines.line(
    'Select it on Event buses, press Delete, type its name and confirm → "Event bus `<p>-gone` deleted.", the row is gone; the emulator reports no bus of that name',
    async () => {
      const s = busList(page);
      await open(page, EVENT_BUSES_PATH, EVENT_BUSES);
      await filterBuses(page, name);
      await expectBuses(page, [name]);
      await s.select(name);
      await s.del.click(ACTION);
      await answered(page, 'DeleteEventBus', () => confirmWith(page, CONFIRM_BUS_NAME, name, DELETE));
      await expectFlash(page, 'success', busDeleted(name));
      await expectEmpty(s.table, NO_BUSES_MATCH);
      expect(
        await eventually(5_000, () => busesNamedDirect(ctx, port, name), (buses) => buses.length === 0),
        'the event buses of that name, directly',
      ).toEqual([]);
    },
  );

  await lines.line(
    'Select `default` → Delete cannot be pressed and says the default event bus cannot be deleted',
    async () => {
      const s = busList(page);
      await open(page, EVENT_BUSES_PATH, EVENT_BUSES);
      await filterBuses(page, 'default');
      await expectBuses(page, ['default']);
      await s.select('default');
      await expectUnavailable(s.del, DEFAULT_BUS_CANNOT_BE_DELETED);
      await expect(dialogOf(page), 'no dialog is open').toHaveCount(0);
    },
  );

  await finish(lines, seeded);
});

// ---------------------------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------------------------------

