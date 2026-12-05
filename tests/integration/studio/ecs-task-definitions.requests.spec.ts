// Request checks of ECS's deregister and delete of a task definition revision (issue 610, test-criteria/ecs.md): the
// request functions S9, S8 and S7 call, each with the input its caller gives it, and the emulator asked directly what
// it holds afterwards. Every status, time, code, message and reason compared is read from the emulator in the run;
// a status is compared through Studio's own `statusText`.

import { EnvError, type Ctx } from './support/check';
import { expect, test } from './support/request-check';
import { direct, ecsApi, failureOf, instantOf, seeded } from './services/ecs/ecs-requests';
import { definitionDirect, ecs, revisionsDirect, type Json } from './services/ecs/ecs';

const padded = (index: number) => String(index).padStart(2, '0');
const sorted = (values: readonly string[]) => [...values].sort();
/** The revision number of a `family:revision`. */
const numberOf = (value: string) => Number(value.slice(value.lastIndexOf(':') + 1));

/** The revision `value` as a direct `DescribeTaskDefinition` gives it; an `EnvError` when it gives none. */
async function described(ctx: Ctx, port: number, value: string): Promise<Json> {
  const found = await definitionDirect(ctx, port, value);
  if (found === null) throw new EnvError(`a direct DescribeTaskDefinition gives no revision ${value}`);
  return found;
}

test('studio.ecs-request-deregister-a-revision', async ({ ctx, studio }) => {
  test.setTimeout(180_000);
  const { port, prefix, seed } = seeded(ctx, 'rq-deregister');
  const api = await ecsApi(studio);
  const family = `${prefix}-td`;
  const older = await seed.definition(family);
  const newer = await seed.definition(family);

  await api.deregisterRevision(studio.endpoint, family, numberOf(older), studio.signal);
  const after = await described(ctx, port, older);
  expect(api.statusText(after.status as string), 'deregisterRevision: the emulator describes the revision as inactive').toBe(
    'Inactive',
  );
  const deregisteredAt = instantOf(after.deregisteredAt);
  expect(deregisteredAt, 'with a deregistration time').toBeDefined();
  expect(
    api.statusText((await described(ctx, port, newer)).status as string),
    'and the newer revision still active',
  ).toBe('Active');

  const read = await api.getRevision(studio.endpoint, family, numberOf(older), studio.signal);
  if (!read.found) throw new Error(`getRevision of ${older}: not found`);
  expect(
    { status: api.statusText(read.revision.status), deregisteredAt: read.revision.deregisteredAt?.getTime() },
    'getRevision then: inactive, deregistered at the instant the emulator reports',
  ).toEqual({ status: 'Inactive', deregisteredAt });
  expect(api.revisionAction(read.revision.status), 'revisionAction of its status').toBe('delete');
  const newerRead = await api.getRevision(studio.endpoint, family, numberOf(newer), studio.signal);
  if (!newerRead.found) throw new Error(`getRevision of ${newer}: not found`);
  expect(api.revisionAction(newerRead.revision.status), "revisionAction of the newer one's status").toBe('deregister');

  await api.deregisterRevision(studio.endpoint, family, numberOf(older), studio.signal);
  expect(
    instantOf((await described(ctx, port, older)).deregisteredAt),
    'deregisterRevision of it again: it resolves and the deregistration time is the one reported before',
  ).toBe(deregisteredAt);

  const missing = numberOf(newer) + 50;
  const failure = await failureOf(
    'deregisterRevision of a revision number the family does not have',
    api.deregisterRevision(studio.endpoint, family, missing, studio.signal),
  );
  const refused = await ecs(ctx, port, 'DeregisterTaskDefinition', { taskDefinition: `${family}:${String(missing)}` });
  if (refused.status === 200) throw new EnvError(`a direct DeregisterTaskDefinition of ${family}:${String(missing)} was accepted`);
  expect(
    { kind: failure.kind, code: failure.code, message: failure.message },
    'a failure of kind other with the code and message of the same DeregisterTaskDefinition asked directly',
  ).toEqual({ kind: 'other', code: refused.code, message: refused.message });
});

test('studio.ecs-request-delete-revisions', async ({ ctx, studio }) => {
  test.setTimeout(180_000);
  const { port, prefix, seed } = seeded(ctx, 'rq-delete');
  const api = await ecsApi(studio);
  const family = `${prefix}-td`;
  const values: string[] = [];
  for (let index = 0; index < 4; index++) values.push(await seed.definition(family));
  const [first, second, third, fourth] = values as [string, string, string, string];
  await seed.deregister(first);
  await seed.deregister(second);
  const notHeld = `${family}:${String(numberOf(fourth) + 5)}`;

  expect(
    await api.deleteRevisions(studio.endpoint, [first], studio.signal),
    'deleteRevisions with the first alone: it is deleted and nothing fails',
  ).toEqual({ deleted: [first], failures: [] });
  for (const status of ['ACTIVE', 'INACTIVE']) {
    expect(await revisionsDirect(ctx, port, family, status), `the emulator lists ${first} under no status (${status})`).not.toContain(
      first,
    );
  }
  const deleted = await described(ctx, port, first);
  expect(api.statusText(deleted.status as string), 'and describes it as delete in progress').toBe('Delete in progress');

  const deleteRequestedAt = instantOf(deleted.deleteRequestedAt);
  expect(deleteRequestedAt, 'the emulator reports a delete request time').toBeDefined();

  const read = await api.getRevision(studio.endpoint, family, numberOf(first), studio.signal);
  if (!read.found) throw new Error(`getRevision of ${first}: not found`);
  expect(
    {
      status: api.statusText(read.revision.status),
      deleteRequestedAt: read.revision.deleteRequestedAt?.getTime(),
      action: api.revisionAction(read.revision.status),
    },
    'getRevision then: found, "Delete in progress", requested at the instant the emulator reports, no action',
  ).toEqual({ status: 'Delete in progress', deleteRequestedAt, action: undefined });

  const outcome = await api.deleteRevisions(studio.endpoint, [second, third, notHeld], studio.signal);
  expect(outcome.deleted, `deleteRevisions with ${second}, ${third} and ${notHeld}: ${second} alone deleted`).toEqual([second]);
  const reasons: Record<string, string> = {};
  for (const value of [third, notHeld]) {
    const answer = await direct(ctx, port, 'DeleteTaskDefinitions', { taskDefinitions: [value] });
    const reason = ((answer.failures as Json[] | undefined) ?? [])[0]?.reason as string | undefined;
    if (reason === undefined) throw new EnvError(`a direct DeleteTaskDefinitions of ${value} gives no failure`);
    reasons[value] = reason;
  }
  expect(
    Object.fromEntries(sorted(outcome.failures.map((each) => each.value)).map((value) => [
      value,
      outcome.failures.find((each) => each.value === value)?.reason,
    ])),
    'the failures: the still active one and the one not held, each with the reason a direct delete of it gives',
  ).toEqual(reasons);
  expect(outcome.failures.length, 'each failure once').toBe(2);
  expect(await revisionsDirect(ctx, port, family, 'ACTIVE'), `the emulator still lists ${third} as active`).toContain(third);
});

test('studio.ecs-request-inactive-families', async ({ ctx, studio }) => {
  test.setTimeout(300_000);
  const { port, prefix, seed } = seeded(ctx, 'rq-inactive');
  const api = await ecsApi(studio);
  const inactive: string[] = [];
  // One past a full page of Studio's (26 at a page of 25), so the gone family below makes the second page hold two.
  for (let index = 0; index <= api.DEFINITIONS_PAGE_SIZE; index++) {
    const family = `${prefix}-f${padded(index)}`;
    await seed.deregister(await seed.definition(family));
    inactive.push(family);
  }
  const gone = `${prefix}-gone`;
  const goneValue = await seed.definition(gone);
  await seed.deregister(goneValue);
  await direct(ctx, port, 'DeleteTaskDefinitions', { taskDefinitions: [goneValue] });
  inactive.push(gone);
  const mixed = `${prefix}-mixed`;
  await seed.deregister(await seed.definition(mixed));
  await seed.definition(mixed);

  const start = `${prefix}-`;
  const page1 = await api.listFamilies(studio.endpoint, start, undefined, studio.signal, 'INACTIVE');
  expect(page1.items.length, "listFamilies under inactive with the prefix and no token: a page of Studio's size").toBe(
    api.DEFINITIONS_PAGE_SIZE,
  );
  expect(page1.nextToken, 'and a token').toBeTruthy();
  const page2 = await api.listFamilies(studio.endpoint, start, page1.nextToken, studio.signal, 'INACTIVE');
  expect(page2.nextToken, 'with that token: no token').toBeUndefined();
  expect(
    sorted([...page1.items, ...page2.items]),
    'together: the families without an active revision once each, not the family with one',
  ).toEqual(sorted(inactive));

  expect(
    await api.listFamilies(studio.endpoint, `${prefix}-none`, undefined, studio.signal, 'INACTIVE'),
    'under inactive with a prefix no family has: none',
  ).toEqual({ items: [] });

  const active = await api.listFamilies(studio.endpoint, start, undefined, studio.signal, 'ACTIVE');
  expect(
    { items: active.items, nextToken: active.nextToken },
    'under active with the prefix: the family with an active revision alone',
  ).toEqual({ items: [mixed], nextToken: undefined });
});
