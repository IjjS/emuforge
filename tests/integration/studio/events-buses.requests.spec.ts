// Request checks of EventBridge's event buses (issue 741, test-criteria/events.md, "Request scenarios of
// EventBridge", the file of `bus-api.ts`, `bus-change-api.ts` and `bus-settings-api.ts`; readings EB1, EB5, EB6).
// Each check names what it makes with its own prefix and removes it when it ends (`EventsSeeded`). A message, a
// time or an ARN a line compares is read from the emulator in the run; Studio's page size is read from the request
// Studio's code sent.

import { EnvError } from './support/check';
import { expect, test } from './support/request-check';
import { sentBodies, sentNumber } from './support/sent-bodies';
import { checkPrefix } from './support/service-screens';
import {
  busApi,
  busChangeApi,
  busDirect,
  busesDirect,
  busesNamedDirect,
  busForm,
  busSettingsApi,
  eventsOk,
  EventsSeeded,
  everyPage,
  millis,
  refusalDirect,
  tags,
  tagsDirect,
  type DirectBus,
  type StudioBus,
} from './services/events/events-requests';

/** The most buses a check makes before it gives up on a second page. */
const MOST_BUSES = 200;

/** A bus as a list's row reads it, the times in milliseconds. */
const asRead = (bus: StudioBus) => ({
  name: bus.Name,
  arn: bus.Arn,
  description: bus.Description,
  created: bus.CreationTime?.getTime(),
  changed: bus.LastModifiedTime?.getTime(),
});
const asReported = (bus: DirectBus) => ({
  name: bus.Name,
  arn: bus.Arn,
  description: bus.Description,
  created: millis(bus.CreationTime),
  changed: millis(bus.LastModifiedTime),
});
const byName = <T extends { name?: string }>(rows: T[]) =>
  [...rows].sort((a, b) => ((a.name ?? '') < (b.name ?? '') ? -1 : 1));

test('studio.events-request-list-buses', async ({ ctx, studio }) => {
  const prefix = checkPrefix(ctx, 'ev-rq-buses');
  const seeded = new EventsSeeded(ctx, ctx.emulatorPort, prefix);
  const api = await busApi(studio);
  const lower = `${prefix}-bus`;
  const upper = `${prefix}-Bus`;
  await seeded.bus(lower, { description: `${prefix} described` });
  await seeded.bus(upper);

  const listed = await api.listEventBuses(studio.endpoint, prefix, undefined, studio.signal);
  const direct = await busesDirect(ctx, seeded.port, prefix);
  expect(direct.map((bus) => bus.Name).sort(), 'the emulator reports the two buses').toEqual([lower, upper].sort());
  expect(byName(listed.items.map(asRead)), 'the prefix: the two buses as the emulator reports them').toEqual(
    byName(direct.map(asReported)),
  );
  expect(
    listed.items.find((bus) => bus.Name === lower)?.Description,
    'the description given',
  ).toBe(`${prefix} described`);

  for (const name of [lower, upper]) {
    const one = await api.listEventBuses(studio.endpoint, name, undefined, studio.signal);
    expect(one.items.map((bus) => bus.Name), `the whole name ${name}: that bus alone`).toEqual([name]);
  }

  const standing = await api.listEventBuses(studio.endpoint, 'default', undefined, studio.signal);
  const standingDirect = (await busesDirect(ctx, seeded.port, 'default')).filter((bus) => bus.Name === 'default');
  expect(standingDirect.length, 'the emulator reports the bus default').toBe(1);
  expect(
    standing.items.filter((bus) => bus.Name === 'default').map(asRead),
    'default: as the emulator reports it (EB5)',
  ).toEqual(standingDirect.map(asReported));

  await seeded.removeAll();
});

test('studio.events-request-list-buses-pages', async ({ ctx, studio }) => {
  const prefix = checkPrefix(ctx, 'ev-rq-bus-pages');
  const seeded = new EventsSeeded(ctx, ctx.emulatorPort, prefix);
  const api = await busApi(studio);
  const sent = sentBodies(ctx);
  const made: string[] = [];
  const make = async () => {
    const name = `${prefix}-${String(made.length).padStart(3, '0')}`;
    await seeded.bus(name);
    made.push(name);
  };
  await make();

  await api.listEventBuses(studio.endpoint, prefix, undefined, studio.signal);
  const size = sentNumber(sent, 'ListEventBuses', 'Limit');
  ctx.log(`Studio's page size of ListEventBuses: ${String(size)}`);
  const truncated = async () =>
    (await eventsOk(ctx, seeded.port, 'ListEventBuses', { NamePrefix: prefix, Limit: size })).json.NextToken !== undefined;
  while (!(await truncated())) {
    if (made.length >= MOST_BUSES)
      throw new EnvError(`a direct ListEventBuses of ${String(size)} gives no token after ${String(MOST_BUSES)} buses`);
    await make();
  }
  // Should the emulator give a token for a list that ends with the page, one more bus is on the second page.
  await make();

  const pages = await everyPage((token) => api.listEventBuses(studio.endpoint, prefix, token, studio.signal));
  expect(pages[0]?.length, "no token: as many buses as Studio's page size").toBe(size);
  expect(pages.length, 'and a token').toBeGreaterThan(1);
  const first = new Set(pages[0]!.map((bus) => bus.Name));
  expect(
    pages[1]!.filter((bus) => first.has(bus.Name)),
    'the second page holds no bus of the first',
  ).toEqual([]);
  expect(pages[1]!.length, 'the second page holds a bus').toBeGreaterThan(0);
  expect(
    pages
      .flat()
      .map((bus) => bus.Name ?? '')
      .sort(),
    'the pages hold every bus the check made, each once',
  ).toEqual([...made].sort());

  await seeded.removeAll();
});

test('studio.events-request-read-a-bus', async ({ ctx, studio }) => {
  const prefix = checkPrefix(ctx, 'ev-rq-read-bus');
  const seeded = new EventsSeeded(ctx, ctx.emulatorPort, prefix);
  const api = await busApi(studio);
  const name = `${prefix}-held`;
  const given = { team: 'core', bare: '' };
  await seeded.bus(name, { description: `${prefix} described`, tags: given });
  const missing = `${prefix}-none`;

  const read = await api.getEventBus(studio.endpoint, name, studio.signal);
  const direct = await busDirect(ctx, seeded.port, name);
  expect(read.kind, 'the name of the bus: found').toBe('found');
  if (read.kind !== 'found') throw new Error('unreachable');
  expect(
    { name: read.bus.Name, arn: read.bus.Arn, description: read.bus.Description },
    'with the name, ARN and description the emulator reports',
  ).toEqual({ name: direct.Name, arn: direct.Arn, description: direct.Description });
  expect(read.bus.Description, 'the description given').toBe(`${prefix} described`);
  expect(read.bus.Arn, 'the emulator gave an ARN').toBeTruthy();

  expect(
    await api.listResourceTags(studio.endpoint, read.bus.Arn!, studio.signal),
    'the two tags by key, the empty value kept',
  ).toEqual(given);
  expect(await tagsDirect(ctx, seeded.port, direct.Arn), 'as the emulator reports them').toEqual(given);

  const refusal = await refusalDirect(ctx, seeded.port, 'DescribeEventBus', { Name: missing });
  expect(await api.getEventBus(studio.endpoint, missing, studio.signal), 'a name not held: not found (EB1)').toEqual({
    kind: 'not-found',
    message: refusal.message,
  });
  expect(await busesNamedDirect(ctx, seeded.port, missing), 'the emulator lists no bus of that name').toEqual([]);

  const byArn = await api.getEventBus(studio.endpoint, direct.Arn, studio.signal);
  expect(byArn.kind, 'the ARN in place of the name: found').toBe('found');
  if (byArn.kind !== 'found') throw new Error('unreachable');
  expect(byArn.bus.Name, "with the bus's name (EB6)").toBe(name);
  expect(byArn.bus.Name, 'which is not the ARN asked').not.toBe(direct.Arn);

  await seeded.removeAll();
});

test('studio.events-request-create-and-delete-a-bus', async ({ ctx, studio }) => {
  const prefix = checkPrefix(ctx, 'ev-rq-make-bus');
  const seeded = new EventsSeeded(ctx, ctx.emulatorPort, prefix);
  const change = await busChangeApi(studio);
  const form = await busForm(studio);
  const bare = `${prefix}-bare`;
  const full = `${prefix}-full`;
  expect(await busesDirect(ctx, seeded.port, prefix), 'no bus holds the names').toEqual([]);

  await change.createEventBus(studio.endpoint, form.createBusInput({ name: bare, description: '', tags: [] }), studio.signal);
  const bareDirect = await busDirect(ctx, seeded.port, bare);
  expect(bareDirect.Name, 'the emulator reports the bus').toBe(bare);
  expect(bareDirect.Description ?? '', 'with no description').toBe('');
  expect(await tagsDirect(ctx, seeded.port, bareDirect.Arn), 'and no tag').toEqual({});

  await change.createEventBus(
    studio.endpoint,
    form.createBusInput({ name: full, description: `${prefix} made`, tags: [{ key: 'team', value: 'core' }] }),
    studio.signal,
  );
  const fullDirect = await busDirect(ctx, seeded.port, full);
  expect(fullDirect.Description, 'the description given').toBe(`${prefix} made`);
  expect(await tagsDirect(ctx, seeded.port, fullDirect.Arn), 'the tag given').toEqual({ team: 'core' });

  for (const name of [bare, full]) {
    await change.deleteEventBus(studio.endpoint, name, studio.signal);
    expect(await busesNamedDirect(ctx, seeded.port, name), `deleted: the emulator lists no bus named ${name}`).toEqual([]);
  }

  await seeded.removeAll();
});

test('studio.events-request-change-a-bus', async ({ ctx, studio }) => {
  const prefix = checkPrefix(ctx, 'ev-rq-change-bus');
  const seeded = new EventsSeeded(ctx, ctx.emulatorPort, prefix);
  const api = await busApi(studio);
  const settings = await busSettingsApi(studio);
  const { tagChanges } = await tags(studio);
  const name = `${prefix}-bus`;
  let held: Record<string, string> = { a: '1', b: '2' };
  const bus = await seeded.bus(name, { description: `${prefix} first`, tags: held });
  /** Saves `after` as the Manage tags dialog does, and asserts the emulator reports exactly it. */
  const save = async (after: Record<string, string>, what: string) => {
    await settings.saveBusTags(studio.endpoint, bus.Arn, tagChanges(held, after), studio.signal);
    expect(await tagsDirect(ctx, seeded.port, bus.Arn), `${what}: the emulator reports exactly these`).toEqual(after);
    held = after;
  };

  await settings.updateBusDescription(studio.endpoint, name, `${prefix} second`, studio.signal);
  expect((await busDirect(ctx, seeded.port, name)).Description, 'another text: that description').toBe(`${prefix} second`);
  await settings.updateBusDescription(studio.endpoint, name, '', studio.signal);
  expect((await busDirect(ctx, seeded.port, name)).Description ?? '', 'the empty text: no description').toBe('');

  await save({ b: '3', c: '' }, 'a removed, b changed, c put with an empty value');
  expect(await api.listResourceTags(studio.endpoint, bus.Arn, studio.signal), 'listResourceTags gives the same').toEqual({
    b: '3',
    c: '',
  });
  await save({ b: '3' }, 'a removal alone');
  await save({ b: '3', d: '4' }, 'a put alone');

  await seeded.removeAll();
});
