// Event buses (S1) and an event bus's page (S3) as they read what the emulator holds, in the built app in front of a
// real engine and emulator (test-criteria.md, issue 75).
//
// `studio.events-bus-page-shows-its-rules`.
// The file's other checks were moved to request checks and unit tests (issue 741).
//
// Each check names what it makes with its own prefix `<p>` and removes it when it ends (`EventsSeeded`). What the
// emulator holds is read directly. Words, direct calls and readers: `services/events/events.ts`.

import { expect, startStack, test } from './support';
import { expectPairs } from './support/aws-entries';
import { ACTION, addressOf, heading } from './support/frame';
import { Lines } from './support/lines';
import { checkPrefix } from './support/service-screens';
import {
  busDirect,
  busList,
  busPath,
  busScreen,
  CREATE_RULE,
  CREATE_RULE_PATH,
  EVENT_BUSES,
  EVENT_BUSES_PATH,
  EVENT_PATTERN,
  EventsSeeded,
  expectBusChosen,
  expectBuses,
  expectEmpty,
  expectRows,
  expectRules,
  filterBuses,
  filterRules,
  finish,
  NO_RULES_MATCH,
  open,
  rulesDirect,
  SEND_EVENTS,
  SEND_EVENTS_PATH,
  shownRule,
  stateText,
  withBus,
} from './services/events/events';

// ---------------------------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------------------------------

test('studio.events-bus-page-shows-its-rules', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'eb-shop');
  const seeded = new EventsSeeded(ctx, port, p);
  const bus = (await seeded.bus(`${p}-shop`)).Name;
  await seeded.rule(bus, 'a-orders', { pattern: '{"source":["shop"]}', description: 'Orders' });
  await seeded.rule(bus, 'b-paused', { pattern: '{"source":["shop"]}', disabled: true });
  const s = busScreen(page);

  await lines.line(
    'Open the bus from Event buses → its page shows its ARN and, under its rules, `a-orders` "Enabled" "Event pattern" "Orders" and `b-paused` "Disabled" "Event pattern", as the emulator reports them',
    async () => {
      const direct = await rulesDirect(ctx, port, bus);
      expect(
        direct.map((rule) => ({ name: rule.Name, state: rule.State, description: rule.Description ?? null })),
        'the two rules, directly',
      ).toEqual([
        { name: 'a-orders', state: 'ENABLED', description: 'Orders' },
        { name: 'b-paused', state: 'DISABLED', description: null },
      ]);
      await open(page, EVENT_BUSES_PATH, EVENT_BUSES);
      await filterBuses(page, bus);
      await expectBuses(page, [bus]);
      await busList(page).link(bus).click(ACTION);
      await expect(page, "the bus's page, at its address").toHaveURL(addressOf(busPath(bus)), { timeout: 15_000 });
      await expect(heading(page, bus), `the h1 "${bus}"`).toBeVisible();
      await expectPairs(page, { ARN: (await busDirect(ctx, port, bus)).Arn });
      await expectRows(
        s.rules,
        shownRule,
        direct.map((rule) => ({
          name: rule.Name,
          state: stateText(rule.State),
          trigger: rule.EventPattern === undefined ? '-' : EVENT_PATTERN,
          description: rule.Description ?? '-',
        })),
        'the rules as the emulator reports them',
      );
      await expectRows(
        s.rules,
        shownRule,
        [
          { name: 'a-orders', state: 'Enabled', trigger: 'Event pattern', description: 'Orders' },
          { name: 'b-paused', state: 'Disabled', trigger: 'Event pattern', description: '-' },
        ],
        'the rules in the words of the line',
      );
    },
  );

  await lines.line('Filter the rules by `b` → only `b-paused`; by `B` → "No rules match"', async () => {
    await open(page, busPath(bus), bus);
    await expectRules(s.rules, ['a-orders', 'b-paused']);
    await filterRules(page, s.rules, 'b');
    await expectRules(s.rules, ['b-paused']);
    await filterRules(page, s.rules, 'B');
    await expectEmpty(s.rules, NO_RULES_MATCH);
  });

  await lines.line('"Create rule" and "Send events" there each lead to their form with `<p>-shop` chosen', async () => {
    for (const [name, path] of [
      [CREATE_RULE, CREATE_RULE_PATH],
      [SEND_EVENTS, SEND_EVENTS_PATH],
    ] as const) {
      await open(page, busPath(bus), bus);
      await s.link(name).click(ACTION);
      await expect(page, `the address of "${name}" with the bus`).toHaveURL(addressOf(withBus(path, bus)), {
        timeout: 15_000,
      });
      await expect(heading(page, name), `the h1 "${name}"`).toBeVisible();
      await expectBusChosen(page, bus);
    }
  });

  await finish(lines, seeded);
});

// ---------------------------------------------------------------------------------------------------------------

