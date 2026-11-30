// Request checks of a function's log and metrics (issue 730, test-criteria.md, "Request scenarios of Lambda", the
// file of `monitor-api.ts`). What an invoke wrote is waited for on the emulator, asked directly, before Studio's
// code reads it.

import { expect, test } from './support/request-check';
import { waitFor } from './support/wait';
import { BASIC_EXECUTION_POLICY, invokeDirect, metricSums } from './services/lambda/lambda';
import {
  logs,
  monitorApi,
  PY_HANDLER,
  PY_RUNTIME,
  pyZip,
  REPORT_BOUND_MS,
  seeded,
  type StudioLogEvent,
} from './services/lambda/lambda-requests';

/** Writes `event["lines"]` lines, each holding `event["marker"]` and its number. */
const WRITER = pyZip(
  [
    'def handler(event, context):',
    '    for i in range(event["lines"]):',
    '        print(event["marker"] + " " + str(i))',
    '    return "ok"',
    '',
  ].join('\n'),
);

/** A function under the check's prefix that writes lines, whose role may write logs or not. */
async function writer(ctx: Parameters<typeof seeded>[0], tag: string, logging: boolean) {
  const { port, prefix, seed } = seeded(ctx, tag);
  const name = `${prefix}-fn`;
  const roleName = `${prefix}-role`;
  const role = await seed.role(roleName);
  if (logging) await seed.attach(roleName, BASIC_EXECUTION_POLICY);
  await seed.function(name, { role, runtime: PY_RUNTIME, code: { zip: WRITER, handler: PY_HANDLER } });
  const invoke = async (marker: string, lines: number) => {
    const invoked = await invokeDirect(ctx, port, name, { marker, lines });
    expect({ status: invoked.status, payload: JSON.parse(invoked.payload) }, `a direct invoke of ${name}`).toEqual({
      status: 200,
      payload: 'ok',
    });
  };
  return { port, prefix, name, invoke };
}

/** What identifies an event and what the tab shows of it, of Studio's page as of a direct one. */
const shownEvents = (events: StudioLogEvent[]) =>
  events.map((event) => ({ eventId: event.eventId, timestamp: event.timestamp, message: event.message }));

test('studio.lambda-request-monitor-reads', async ({ ctx, studio }) => {
  const { port, prefix, name, invoke } = await writer(ctx, 'rq-monitor', true);
  const api = await monitorApi(studio);
  const direct = logs(ctx, port);
  const group = api.defaultLogGroup(name);
  direct.own(group);
  const markers = [`${prefix} first invoke`, `${prefix} second invoke`];
  for (const marker of markers) await invoke(marker, 1);
  for (const marker of markers) {
    expect(
      await direct.reported(group, api.LOG_PAGE_SIZE, marker, 1),
      `the emulator reports the line of "${marker}"`,
    ).toBe(1);
  }

  const page = await api.readLogPage(studio.endpoint, group, undefined, studio.signal);
  expect(page.kind, 'readLogPage gives a page of events').toBe('events');
  if (page.kind !== 'events') return;
  const messages = page.events.map((event) => event.message ?? '');
  for (const marker of markers) {
    expect(
      messages.filter((message) => message.includes(marker)).length,
      `the page holds the line of "${marker}"`,
    ).toBe(1);
  }

  // The totals of a window that holds the invokes, once the emulator reports both invokes.
  const total = (sums: number[]): number | null => (sums.length === 0 ? null : sums.reduce((a, b) => a + b, 0));
  let end = new Date();
  const counted = await waitFor(REPORT_BOUND_MS, async () => {
    end = new Date();
    return total(await metricSums(ctx, port, name, 'Invocations', end)) === markers.length ? true : undefined;
  });
  expect(counted, 'the emulator reports the two invokes in its statistics').toBe(true);
  const window = { start: new Date(end.getTime() - 3600_000), end };
  for (const metric of ['Invocations', 'Errors'] as const) {
    expect(
      await api.readMetricTotal(studio.endpoint, name, metric, window, studio.signal),
      `readMetricTotal of ${metric}: the total a direct read of the same statistics gives`,
    ).toBe(total(await metricSums(ctx, port, name, metric, end)));
  }
});

test('studio.lambda-request-monitor-log-pages', async ({ ctx, studio }) => {
  const { port, prefix, name, invoke } = await writer(ctx, 'rq-logpages', true);
  const api = await monitorApi(studio);
  const direct = logs(ctx, port);
  const group = api.defaultLogGroup(name);
  direct.own(group);
  const size = api.LOG_PAGE_SIZE;
  const lines = size + 5;
  const marker = `${prefix} line`;
  await invoke(marker, lines);
  expect(await direct.reported(group, size, marker, lines), 'the emulator reports every line the function wrote').toBe(
    lines,
  );

  const first = await api.readLogPage(studio.endpoint, group, undefined, studio.signal);
  expect(first.kind, 'readLogPage gives a page of events').toBe('events');
  if (first.kind !== 'events') return;
  const directFirst = await direct.page(group, size);
  expect(shownEvents(first.events), 'the first page').toEqual(shownEvents(directFirst?.events ?? []));
  expect(first.next, 'the first page gives a next token').toBeTruthy();

  const second = await api.readLogPage(studio.endpoint, group, first.next, studio.signal);
  expect(second.kind, 'readLogPage with the token gives a page of events').toBe('events');
  if (second.kind !== 'events') return;
  const directSecond = await direct.page(group, size, first.next);
  expect(shownEvents(second.events), 'the second page, with the token the first gave').toEqual(shownEvents(directSecond?.events ?? []));
  expect(second.events.length, 'the second page holds an event').toBeGreaterThan(0);
  const onFirst = new Set(first.events.map((event) => event.eventId));
  expect(
    second.events.filter((event) => onFirst.has(event.eventId)),
    'no event is on both pages',
  ).toEqual([]);
});

test('studio.lambda-request-monitor-group-not-held', async ({ ctx, studio }) => {
  const { port, prefix, name, invoke } = await writer(ctx, 'rq-nogroup', false);
  const api = await monitorApi(studio);
  const direct = logs(ctx, port);
  const group = api.defaultLogGroup(name);
  direct.own(group);
  await invoke(`${prefix} unwritten`, 1);
  expect(await direct.page(group, api.LOG_PAGE_SIZE), 'the emulator, asked directly, refuses the group').toBeNull();

  const page = await api.readLogPage(studio.endpoint, group, undefined, studio.signal);
  expect(page, 'readLogPage says the group is missing').toEqual({ kind: 'missing-group' });
});
