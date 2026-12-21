// Request checks of a hosted zone's records (issue 77, test-criteria/route53.md, "Request checks"): `listRecords`
// with its predicates `isZoneOwnRecord` and `editBlock`, and `changeRecord` with the set the record dialog gives
// (`recordSet`) or the set of the row read, and the emulator asked directly what it holds. A zone's name as stored,
// its own NS and SOA record sets, a name as the emulator stores it, the members of a next page and a refusal's
// message are read from the emulator in the run; no check waits for a change's status.

import type { ResourceRecordSet } from '@aws-sdk/client-route-53';

import { expect, test } from './support/request-check';
import { create, isOwn, reported, sameName, setKey, simple, valuesOf, type Given } from './services/route53/route53';
import {
  everyRecord,
  refused,
  route53Api,
  seeded,
  zoneNameRead,
  type RecordRow,
} from './services/route53/route53-requests';

/** The most pages of `listRecords` a check follows before it gives up; a guard. */
const MOST_PAGES = 50;

/** How many record sets a direct batch of a Given holds. */
const BATCH = 40;

const rowKey = (row: RecordRow) => setKey(row.set);

/** A row as the screens read a simple record set the emulator reports. */
const simpleRow = (set: ResourceRecordSet) => ({
  name: set.Name,
  type: set.Type,
  ttl: set.TTL,
  values: valuesOf(set),
  routing: { kind: 'Simple' },
});

/** The record sets of the zone the emulator reports that are not the zone's own. */
async function others(g: Given, id: string, zoneName: string): Promise<ResourceRecordSet[]> {
  return (await g.sets(id)).filter((set) => !isOwn(set, zoneName));
}

/** `count` record sets made directly in batches, the `n`th as `set(n)` gives it. */
async function madeInBatches(g: Given, id: string, count: number, set: (n: number) => ResourceRecordSet) {
  for (let from = 0; from < count; from += BATCH) {
    const batch = Array.from({ length: Math.min(BATCH, count - from) }, (_, n) => create(set(from + n)));
    await g.change(id, batch);
  }
}

/** The members of a start `listRecords` gave, without their names, in order. */
const startValues = (start: string | undefined): unknown[] =>
  start === undefined ? [] : Object.values(JSON.parse(start) as Record<string, unknown>).sort();

test('studio.route53-request-list-records', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'rl');
  const api = await route53Api(studio);
  const made = await g.zone('rr');
  await g.change(made.id, [
    create(simple(`www.${made.name}`, 'A', 120, ['192.0.2.1', '192.0.2.2'])),
    create(simple(`note.${made.name}`, 'TXT', 300, ['"hello world"'])),
    create(simple(`*.wild.${made.name}`, 'A', 300, ['192.0.2.3'])),
  ]);
  const direct = await g.sets(made.id);
  expect(direct.length, "the Given: the emulator reports the three record sets and the zone's own two").toBe(5);

  const page = await api.listRecords(studio.endpoint, made.id, undefined, studio.signal);
  expect(page.next, 'no next page').toBeUndefined();
  expect(
    page.items.map(({ name, type, ttl, values, routing }) => ({ name, type, ttl, values, routing })),
    'the rows are the record sets the emulator reports, in its order, each with its name, type, TTL and values and the routing Simple',
  ).toEqual(direct.map(simpleRow));
  expect(page.items.map((row) => row.set), "each row's set is that record set as the emulator reports it").toEqual(direct);
  expect(
    page.items.filter((row) => row.type === 'A' && row.ttl === 120).map((row) => row.values),
    'among them www with the TTL 120 and its two values',
  ).toEqual([['192.0.2.1', '192.0.2.2']]);
  expect(
    page.items.filter((row) => row.type === 'TXT').map((row) => row.values),
    'and note with its quoted value',
  ).toEqual([['"hello world"']]);

  const zoneName = await zoneNameRead(api, studio, made.id);
  expect(
    page.items.filter((row) => api.isZoneOwnRecord(row, zoneName)).map((row) => [row.name, row.type]),
    "by isZoneOwnRecord exactly two rows are the zone's own, the NS and the SOA at the zone's name",
  ).toEqual(direct.filter((set) => isOwn(set, made.name)).map((set) => [made.name, set.Type]));
  expect(
    page.items.filter((row) => api.isZoneOwnRecord(row, zoneName)).map((row) => row.type).sort(),
    'of the types NS and SOA',
  ).toEqual(['NS', 'SOA']);
  expect(page.items.map((row) => api.editBlock(row)), 'editBlock gives no reason for any row').toEqual(
    page.items.map(() => undefined),
  );
});

test('studio.route53-request-list-records-next-page', async ({ ctx, studio }) => {
  test.setTimeout(180_000);
  const g = seeded(ctx, 'rp');
  const api = await route53Api(studio);
  const made = await g.zone('rp');
  await madeInBatches(g, made.id, 120, (n) => ({
    ...simple(`w.${made.name}`, 'TXT', 60, [`"${String(n)}"`]),
    SetIdentifier: `id-${String(n).padStart(3, '0')}`,
    Weight: 1,
  }));
  const direct = await g.sets(made.id);
  expect(direct.length, "the Given: the emulator reports the 120 record sets and the zone's own two").toBe(122);
  const directFirst = await g.setsPage(made.id);

  const first = await api.listRecords(studio.endpoint, made.id, undefined, studio.signal);
  expect(first.items.length, 'the first page has 100 rows').toBe(100);
  expect(first.next, 'and a start').toBeDefined();
  expect(
    startValues(first.next),
    'the start carries the name, the type and the identifier the emulator gave as the next when asked directly for that page',
  ).toEqual(
    [
      reported(directFirst.NextRecordName, 'NextRecordName'),
      reported(directFirst.NextRecordType, 'NextRecordType'),
      reported(directFirst.NextRecordIdentifier, 'NextRecordIdentifier'),
    ].sort(),
  );
  expect(
    (await everyRecord(api, studio, made.id, MOST_PAGES)).map(rowKey),
    'together the pages hold each record set the emulator reports exactly once, in the order it reports them in page by page',
  ).toEqual(direct.map(setKey));
});

test('studio.route53-request-list-records-next-page-by-name', async ({ ctx, studio }) => {
  test.setTimeout(180_000);
  const g = seeded(ctx, 'rn');
  const api = await route53Api(studio);
  const made = await g.zone('rn');
  await madeInBatches(g, made.id, 120, (n) =>
    simple(`n-${String(n).padStart(3, '0')}.${made.name}`, 'TXT', 60, [`"${String(n)}"`]),
  );
  const direct = await g.sets(made.id);
  expect(direct.length, "the Given: the emulator reports the 120 record sets and the zone's own two").toBe(122);
  const directFirst = await g.setsPage(made.id);
  expect(directFirst.NextRecordIdentifier, 'the Given: the emulator gives no identifier as the next').toBeUndefined();

  const rows: RecordRow[] = [];
  const starts: string[] = [];
  let start: string | undefined;
  for (let pages = 0; ; pages++) {
    if (pages >= MOST_PAGES) throw new Error(`listRecords did not end in ${String(MOST_PAGES)} pages`);
    const page = await api.listRecords(studio.endpoint, made.id, start, studio.signal);
    if (pages === 0) expect(page.items.length, 'the first page has 100 rows').toBe(100);
    rows.push(...page.items);
    if (page.next === undefined) break;
    starts.push(page.next);
    start = page.next;
  }
  expect(starts.length, 'the first page gives a start').toBeGreaterThan(0);
  expect(
    startValues(starts[0]),
    'the start the first page gave holds the name and the type the emulator gave as the next, and no identifier',
  ).toEqual(
    [reported(directFirst.NextRecordName, 'NextRecordName'), reported(directFirst.NextRecordType, 'NextRecordType')].sort(),
  );
  expect(starts.map((each) => startValues(each).length), 'no start holds an identifier').toEqual(starts.map(() => 2));
  expect(
    rows.map(rowKey),
    'together the pages hold each record set the emulator reports exactly once, in the order it reports them in page by page',
  ).toEqual(direct.map(setKey));
});

test('studio.route53-request-list-records-kinds', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'rk');
  const api = await route53Api(studio);
  const made = await g.zone('rk');
  const collection = await g.collection('loc1');
  const routed = (word: string, identifier: string, member: Partial<ResourceRecordSet>): ResourceRecordSet => ({
    ...simple(`${word}.${made.name}`, 'A', 60, ['192.0.2.1']),
    SetIdentifier: identifier,
    ...member,
  });
  await g.change(made.id, [create(simple(`target.${made.name}`, 'A', 300, ['192.0.2.9']))]);
  // Each kind, the word Studio has for it and the value the check gives the set.
  const kinds: { set: ResourceRecordSet; kind: string; value?: string }[] = [
    { set: routed('kw', 'w1', { Weight: 10 }), kind: 'Weighted', value: '10' },
    { set: routed('kl', 'l1', { Region: 'us-east-1' }), kind: 'Latency', value: 'us-east-1' },
    { set: routed('kf', 'f1', { Failover: 'PRIMARY', HealthCheckId: await g.healthCheck() }), kind: 'Failover', value: 'PRIMARY' },
    { set: routed('kg', 'g1', { GeoLocation: { CountryCode: 'US' } }), kind: 'Geolocation', value: 'US' },
    { set: routed('km', 'm1', { MultiValueAnswer: true }), kind: 'Multivalue answer' },
    {
      set: routed('kp', 'p1', { GeoProximityLocation: { AWSRegion: 'us-east-1', Bias: 5 } }),
      kind: 'Geoproximity',
      value: 'us-east-1, bias 5',
    },
    {
      set: routed('kc', 'c1', { CidrRoutingConfig: { CollectionId: collection, LocationName: 'loc1' } }),
      kind: 'CIDR',
      value: 'loc1',
    },
  ];
  const alias: ResourceRecordSet = {
    Name: `al.${made.name}`,
    Type: 'A',
    AliasTarget: { HostedZoneId: made.id, DNSName: `target.${made.name}`, EvaluateTargetHealth: false },
  };
  // One change each, as the probe made them: a set the emulator refuses fails the check here, by its name.
  for (const set of [alias, ...kinds.map((each) => each.set)]) await g.change(made.id, [create(set)]);
  const direct = await g.sets(made.id);

  const rows = await everyRecord(api, studio, made.id, MOST_PAGES);
  expect(rows.map((row) => row.set), 'the rows are the record sets the emulator reports').toEqual(direct);
  const rowOf = (set: ResourceRecordSet) => {
    const found = rows.filter((row) => sameName(row.name, set.Name) && row.type === set.Type);
    if (found.length !== 1 || found[0] === undefined) {
      throw new Error(`listRecords gave ${String(found.length)} rows of ${String(set.Name)}`);
    }
    return found[0];
  };
  for (const { set, kind, value } of kinds) {
    expect(
      rowOf(set).routing,
      `the row of ${String(set.Name)}: ${kind}, the value the check gave the set and its identifier`,
    ).toEqual({ kind, identifier: set.SetIdentifier, ...(value === undefined ? {} : { value }) });
  }
  const directAlias = reported(
    direct.find((set) => sameName(set.Name, alias.Name))?.AliasTarget,
    'alias target of the alias record set',
  );
  const aliasRow = rowOf(alias);
  expect(
    { ttl: aliasRow.ttl, dnsName: aliasRow.alias?.dnsName, hostedZoneId: aliasRow.alias?.hostedZoneId },
    'the alias row has the target name and the target zone the emulator reports and no TTL',
  ).toEqual({ ttl: undefined, dnsName: directAlias.DNSName, hostedZoneId: directAlias.HostedZoneId });
  expect(sameName(aliasRow.alias?.dnsName, `target.${made.name}`), 'which is the target the Given named').toBe(true);

  expect(api.editBlock(aliasRow), 'editBlock: "alias" for the alias row').toBe('alias');
  expect(
    kinds.map(({ set }) => api.editBlock(rowOf(set))),
    '"routing" for each of the seven routed rows',
  ).toEqual(kinds.map(() => 'routing'));

  for (const row of [aliasRow, ...kinds.map(({ set }) => rowOf(set))]) {
    // A refusal rejects here and fails the check: the set is kept as returned.
    await g.change(made.id, [{ Action: 'DELETE', ResourceRecordSet: row.set }]);
  }
  expect(
    (await others(g, made.id, made.name)).map((set) => set.Name),
    'each set, sent back unchanged in a direct DELETE, was accepted: the emulator reports the target alone',
  ).toEqual([`target.${made.name}`]);
});

test('studio.route53-request-change-record-create', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'rc');
  const api = await route53Api(studio);
  const made = await g.zone('cc');
  const zoneName = await zoneNameRead(api, studio, made.id);

  const first = api.recordSet(
    { ...api.initialRecordForm(), name: 'Api_1', type: 'A', ttl: '0', value: '192.0.2.10\n192.0.2.11' },
    zoneName,
  );
  expect(
    await api.changeRecord(studio.endpoint, made.id, 'CREATE', first, studio.signal),
    '"changed" for the A record',
  ).toEqual({ kind: 'changed' });
  expect(
    (await others(g, made.id, made.name)).map((set) => ({
      stored: sameName(set.Name, `Api_1.${made.name}`),
      type: set.Type,
      ttl: set.TTL,
      values: valuesOf(set),
    })),
    'the emulator reports one record set of the name it stores for it, type A, with the TTL 0 and exactly those two values',
  ).toEqual([{ stored: true, type: 'A', ttl: 0, values: ['192.0.2.10', '192.0.2.11'] }]);

  const second = api.recordSet(
    { ...api.initialRecordForm(), name: 'txt', type: 'TXT', ttl: '2147483647', value: '"hello world"' },
    zoneName,
  );
  expect(
    await api.changeRecord(studio.endpoint, made.id, 'CREATE', second, studio.signal),
    '"changed" for the TXT record',
  ).toEqual({ kind: 'changed' });
  expect(
    (await others(g, made.id, made.name))
      .filter((set) => set.Type === 'TXT')
      .map((set) => ({ name: set.Name, ttl: set.TTL, values: valuesOf(set) })),
    'the emulator reports it with that TTL and value',
  ).toEqual([{ name: `txt.${made.name}`, ttl: 2147483647, values: ['"hello world"'] }]);
});

test('studio.route53-request-change-record-create-at-the-apex', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'ra');
  const api = await route53Api(studio);
  const made = await g.zone('ca');
  const zoneName = await zoneNameRead(api, studio, made.id);

  const set = api.recordSet({ ...api.initialRecordForm(), name: '', type: 'TXT', value: '"apex"' }, zoneName);
  expect(await api.changeRecord(studio.endpoint, made.id, 'CREATE', set, studio.signal), '"changed"').toEqual({
    kind: 'changed',
  });
  expect(
    (await others(g, made.id, made.name)).map((each) => ({ name: each.Name, type: each.Type, values: valuesOf(each) })),
    "the emulator reports a TXT record set at the zone's name",
  ).toEqual([{ name: made.name, type: 'TXT', values: ['"apex"'] }]);
});

test('studio.route53-request-change-record-edit', async ({ ctx, studio }) => {
  const g = seeded(ctx, 're');
  const api = await route53Api(studio);
  const made = await g.zone('ce');
  await g.change(made.id, [create(simple(`www.${made.name}`, 'A', 120, ['192.0.2.1', '192.0.2.2']))]);
  const zoneName = await zoneNameRead(api, studio, made.id);
  const rows = await everyRecord(api, studio, made.id, MOST_PAGES);

  const www = rows.find((row) => row.type === 'A');
  if (www === undefined) throw new Error('listRecords gave no row for www');
  const edited = api.recordSet({ ...api.initialRecordForm(www), ttl: '300', value: '192.0.2.20' }, zoneName, www);
  expect(await api.changeRecord(studio.endpoint, made.id, 'UPSERT', edited, studio.signal), '"changed" for www').toEqual({
    kind: 'changed',
  });
  expect(
    (await others(g, made.id, made.name)).map((set) => ({ name: set.Name, type: set.Type, ttl: set.TTL, values: valuesOf(set) })),
    'the emulator reports the record set with the TTL 300 and that one value',
  ).toEqual([{ name: `www.${made.name}`, type: 'A', ttl: 300, values: ['192.0.2.20'] }]);

  const soa = rows.find((row) => row.type === 'SOA' && api.isZoneOwnRecord(row, zoneName));
  if (soa === undefined) throw new Error("listRecords gave no row for the zone's own SOA");
  const ttl = reported(soa.ttl, "TTL of the zone's SOA") + 1;
  const editedSoa = api.recordSet({ ...api.initialRecordForm(soa), ttl: String(ttl) }, zoneName, soa);
  expect(
    await api.changeRecord(studio.endpoint, made.id, 'UPSERT', editedSoa, studio.signal),
    '"changed" for the zone\'s own SOA',
  ).toEqual({ kind: 'changed' });
  expect(
    (await g.sets(made.id)).filter((set) => set.Type === 'SOA').map((set) => ({ ttl: set.TTL, values: valuesOf(set) })),
    'the emulator reports the SOA with that TTL and its values as read',
  ).toEqual([{ ttl, values: soa.values }]);
});

test('studio.route53-request-change-record-edit-keeps-health-check', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'rh');
  const api = await route53Api(studio);
  const healthCheck = await g.healthCheck();
  const made = await g.zone('ch');
  await g.change(made.id, [
    create({ ...simple(`hc.${made.name}`, 'A', 60, ['192.0.2.1']), HealthCheckId: healthCheck }),
  ]);
  const zoneName = await zoneNameRead(api, studio, made.id);

  const row = (await everyRecord(api, studio, made.id, MOST_PAGES)).find((each) => each.type === 'A');
  if (row === undefined) throw new Error('listRecords gave no row for hc');
  expect(row.healthCheckId, 'the row names the health check').toBe(healthCheck);
  const edited = api.recordSet({ ...api.initialRecordForm(row), ttl: '90' }, zoneName, row);
  expect(await api.changeRecord(studio.endpoint, made.id, 'UPSERT', edited, studio.signal), '"changed"').toEqual({
    kind: 'changed',
  });
  expect(
    (await others(g, made.id, made.name)).map((set) => ({
      name: set.Name,
      ttl: set.TTL,
      values: valuesOf(set),
      healthCheck: set.HealthCheckId,
    })),
    'the emulator reports the record set with that TTL and the same health check ID',
  ).toEqual([{ name: `hc.${made.name}`, ttl: 90, values: ['192.0.2.1'], healthCheck }]);
});

test('studio.route53-request-change-record-delete', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'rd');
  const api = await route53Api(studio);
  const made = await g.zone('cd');
  await g.change(made.id, [create(simple(`www.${made.name}`, 'A', 300, ['192.0.2.1', '192.0.2.2']))]);

  const row = (await everyRecord(api, studio, made.id, MOST_PAGES)).find((each) => each.type === 'A');
  if (row === undefined) throw new Error('listRecords gave no row for www');
  expect(await api.changeRecord(studio.endpoint, made.id, 'DELETE', row.set, studio.signal), '"changed"').toEqual({
    kind: 'changed',
  });
  expect(
    (await g.sets(made.id)).map((set) => [set.Type, isOwn(set, made.name)]),
    "the emulator reports the zone's own two record sets and no other",
  ).toEqual([
    ['NS', true],
    ['SOA', true],
  ]);
});

test('studio.route53-request-change-record-delete-routed-and-alias', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'rr');
  const api = await route53Api(studio);
  const made = await g.zone('cdr');
  await g.change(made.id, [create(simple(`target.${made.name}`, 'A', 300, ['192.0.2.9']))]);
  await g.change(made.id, [
    create({
      Name: `al.${made.name}`,
      Type: 'A',
      AliasTarget: { HostedZoneId: made.id, DNSName: `target.${made.name}`, EvaluateTargetHealth: false },
    }),
    create({ ...simple(`w.${made.name}`, 'A', 60, ['192.0.2.1']), SetIdentifier: 'one', Weight: 10 }),
  ]);
  expect((await others(g, made.id, made.name)).length, 'the Given: the emulator reports the three record sets').toBe(3);

  const rows = await everyRecord(api, studio, made.id, MOST_PAGES);
  const al = rows.find((row) => row.alias !== undefined);
  const w = rows.find((row) => row.routing.identifier === 'one');
  if (al === undefined || w === undefined) throw new Error('listRecords gave no row for al or for w');
  expect(await api.changeRecord(studio.endpoint, made.id, 'DELETE', al.set, studio.signal), '"changed" for al').toEqual({
    kind: 'changed',
  });
  expect(await api.changeRecord(studio.endpoint, made.id, 'DELETE', w.set, studio.signal), '"changed" for w').toEqual({
    kind: 'changed',
  });
  expect(
    (await others(g, made.id, made.name)).map((set) => [set.Name, valuesOf(set)]),
    'the emulator reports neither, and still reports target',
  ).toEqual([[`target.${made.name}`, ['192.0.2.9']]]);
});

test('studio.route53-request-change-record-value-refused', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'rv');
  const api = await route53Api(studio);
  const made = await g.zone('cv');
  const zoneName = await zoneNameRead(api, studio, made.id);
  const set = api.recordSet({ ...api.initialRecordForm(), name: 'bad', type: 'A', value: 'not an address' }, zoneName);
  const message = await g.refusalOf('a direct CREATE of an A record whose value is no address', () =>
    g.change(made.id, [create(set)]),
  );

  expect(
    refused(await api.changeRecord(studio.endpoint, made.id, 'CREATE', set, studio.signal)),
    'the result is "the batch is refused", with the message of the emulator\'s refusal of the same change sent directly',
  ).toEqual({ kind: 'batch-refused', message });
  expect(await others(g, made.id, made.name), 'the emulator reports no record set named bad').toEqual([]);
});

test('studio.route53-request-change-record-create-held', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'rx');
  const api = await route53Api(studio);
  const made = await g.zone('cx');
  await g.change(made.id, [create(simple(`www.${made.name}`, 'A', 300, ['192.0.2.1']))]);
  const zoneName = await zoneNameRead(api, studio, made.id);
  const set = api.recordSet({ ...api.initialRecordForm(), name: 'www', type: 'A', value: '192.0.2.9' }, zoneName);
  const message = await g.refusalOf('a direct CREATE of a record set the zone holds', () =>
    g.change(made.id, [create(set)]),
  );

  expect(
    refused(await api.changeRecord(studio.endpoint, made.id, 'CREATE', set, studio.signal)),
    'the result is "the batch is refused", with the emulator\'s message',
  ).toEqual({ kind: 'batch-refused', message });
  expect(
    (await others(g, made.id, made.name)).map((each) => [each.Name, valuesOf(each)]),
    'the emulator reports www with the values it had',
  ).toEqual([[`www.${made.name}`, ['192.0.2.1']]]);
});
