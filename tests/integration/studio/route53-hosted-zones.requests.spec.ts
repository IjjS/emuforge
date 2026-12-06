// Request checks of Route 53's hosted zones (issue 77, test-criteria/route53.md, "Request checks"): `listHostedZones`,
// `readHostedZone`, `createHostedZone`, the source `vpcChoices`, `deleteHostedZone`, `updateZoneComment`,
// `listZoneTags` and `changeZoneTags`, each with the input its screen gives it, and the emulator asked directly what
// it holds. A zone's ID, its name as stored, its name servers, a VPC's ID and block and a refusal's message are read
// from the emulator in the run; no check waits for a change's status.

import { expect, test } from './support/request-check';
import { reported, sameName, simple, create, valuesOf, zoneIdOf, isOwn } from './services/route53/route53';
import {
  byKey,
  found,
  networkChoices,
  pairs,
  refused,
  route53Api,
  seeded,
  type ZoneRow,
} from './services/route53/route53-requests';

/** The most pages of `listHostedZones` a check follows before it gives up; a guard. */
const MOST_PAGES = 400;

/** The prefix the emulator's `Id` of a zone has before the ID Studio holds (reading 1). */
const withPrefix = (id: string) => `/hostedzone/${id}`;

test('studio.route53-request-list-hosted-zones', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'ql');
  const api = await route53Api(studio);
  const made = await g.zone('rl', { comment: 'c ✓' });
  const direct = await g.zoneOf(made.id);

  let row: ZoneRow | undefined;
  let marker: string | undefined;
  for (let pages = 0; row === undefined; pages++) {
    if (pages >= MOST_PAGES) throw new Error(`listHostedZones did not give ${made.id} in ${String(MOST_PAGES)} pages`);
    const page = await api.listHostedZones(studio.endpoint, marker, studio.signal);
    expect(page.items.length, 'no page holds more than 100 rows').toBeLessThanOrEqual(100);
    row = page.items.find((item) => item.id === made.id);
    if (row === undefined && page.next === undefined) throw new Error(`listHostedZones ended without ${made.id}`);
    marker = page.next;
  }
  expect(withPrefix(row.id), 'the row has the ID the emulator reports without /hostedzone/').toBe(direct.Id);
  expect(row, 'and the name, not private, the record count and the comment the emulator reports').toEqual({
    id: made.id,
    name: reported(direct.Name, 'name'),
    private: false,
    recordCount: reported(direct.ResourceRecordSetCount, 'record count'),
    comment: reported(direct.Config?.Comment, 'comment'),
  });
  expect(row.comment, 'which the Given made').toBe('c ✓');
});

test('studio.route53-request-list-hosted-zones-next-page', async ({ ctx, studio }) => {
  test.setTimeout(180_000);
  const g = seeded(ctx, 'qg');
  const api = await route53Api(studio);
  const ids: string[] = [];
  for (let n = 0; n <= 100; n++) ids.push((await g.zone(`pg-${String(n).padStart(3, '0')}`)).id);

  const pages: { ids: string[]; next: string | undefined }[] = [];
  let marker: string | undefined;
  for (;;) {
    if (pages.length >= MOST_PAGES) throw new Error(`listHostedZones did not end in ${String(MOST_PAGES)} pages`);
    const page = await api.listHostedZones(studio.endpoint, marker, studio.signal);
    pages.push({ ids: page.items.map((item) => item.id), next: page.next });
    if (page.next === undefined) break;
    marker = page.next;
  }
  expect(pages.length, 'the first page gives a marker').toBeGreaterThan(1);
  expect(
    pages.slice(0, -1).every((page) => page.next !== undefined && page.next !== ''),
    'every page but the last gives a marker',
  ).toBe(true);
  for (const id of ids) {
    expect(pages.filter((page) => page.ids.includes(id)).length, `${id} is in exactly one page`).toBe(1);
  }
  const mine = new Set(ids);
  const direct = (await g.zones()).map((zone) => zoneIdOf(zone.Id ?? '')).filter((id) => mine.has(id));
  expect(direct.length, 'the emulator, asked directly for the whole list, reports the 101').toBe(101);
  expect(
    pages.flatMap((page) => page.ids).filter((id) => mine.has(id)),
    'taken together the pages hold the 101 in the order the emulator reports them in',
  ).toEqual(direct);
});

test('studio.route53-request-read-hosted-zone', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'qr');
  const api = await route53Api(studio);
  const made = await g.zone('rd', { comment: 'c ✓' });
  const direct = await g.read(made.id);

  expect(api.isHostedZoneId(made.id), "Studio's rule for an ID accepts the ID of the address").toBe(true);
  const zone = found(await api.readHostedZone(studio.endpoint, made.id, studio.signal), made.id);
  expect(zone, 'the zone found, with what the emulator reports, not private and with no VPC').toEqual({
    id: made.id,
    name: reported(direct.HostedZone?.Name, 'name'),
    private: false,
    recordCount: reported(direct.HostedZone?.ResourceRecordSetCount, 'record count'),
    comment: reported(direct.HostedZone?.Config?.Comment, 'comment'),
    nameServers: reported(direct.DelegationSet?.NameServers, 'name servers'),
    vpcs: [],
  });
  expect(zone.nameServers.length, 'with name servers').toBeGreaterThan(0);
});

test('studio.route53-request-read-hosted-zone-private', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'qv');
  const api = await route53Api(studio);
  const vpc = await g.defaultVpc();
  const made = await g.zone('rdp', { vpcId: vpc.VpcId });
  const direct = await g.read(made.id);
  const reportedVpcs = reported(direct.VPCs, 'VPCs');
  expect(reportedVpcs.map((each) => each.VPCId), "the Given: a private zone of the emulator's VPC").toEqual([vpc.VpcId]);

  const zone = found(await api.readHostedZone(studio.endpoint, made.id, studio.signal), made.id);
  expect(
    { private: zone.private, comment: zone.comment, vpcs: zone.vpcs },
    'found, private, with no comment, its VPCs the one VPC with the ID and the Region the emulator reports',
  ).toEqual({
    private: true,
    comment: undefined,
    vpcs: [{ id: vpc.VpcId, region: reported(reportedVpcs[0]?.VPCRegion, 'Region of the VPC') }],
  });
});

test('studio.route53-request-read-hosted-zone-not-held', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'qn');
  const api = await route53Api(studio);
  const made = await g.zone('gone');
  await g.deleteZone(made.id);

  expect(
    await api.readHostedZone(studio.endpoint, made.id, studio.signal),
    'the result is "not found", not a failure',
  ).toEqual({ found: false });
});

test('studio.route53-request-create-hosted-zone-public', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'qc');
  const api = await route53Api(studio);
  const typed = g.zoneName('cr');
  expect(await g.named(typed), 'the Given: no zone of that name').toEqual([]);

  const input = api.zoneFormInput({ ...api.INITIAL_ZONE_FORM, name: typed });
  const result = await api.createHostedZone(studio.endpoint, input, studio.signal);
  if (result.kind !== 'created') throw new Error(`createHostedZone: ${JSON.stringify(refused(result))}`);
  g.ownZone(result.id);
  expect(api.isHostedZoneId(result.id), "the result's ID is one Studio's rule for an ID accepts").toBe(true);
  const direct = await g.read(result.id);
  expect(withPrefix(result.id), 'it is the ID the emulator reports without /hostedzone/').toBe(direct.HostedZone?.Id);
  expect(
    {
      name: direct.HostedZone?.Name,
      private: direct.HostedZone?.Config?.PrivateZone === true,
      comment: direct.HostedZone?.Config?.Comment,
      vpcs: direct.VPCs ?? [],
    },
    "the emulator reports the zone of that ID with the result's name, public, with no comment and no VPC",
  ).toEqual({ name: result.name, private: false, comment: undefined, vpcs: [] });
  expect(sameName(result.name, typed), 'the name is the one entered').toBe(true);
});

test('studio.route53-request-create-hosted-zone-with-comment', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'qm');
  const api = await route53Api(studio);
  // Upper case and a dot at the end, which the form lets through.
  const typed = `${g.prefix}-CRC.test.`;
  expect(sameName(typed, g.zoneName('crc')), 'the name entered is the zone <p>-crc.test').toBe(true);
  expect(await g.named(typed), 'the Given: no zone of that name').toEqual([]);
  const input = api.zoneFormInput({ ...api.INITIAL_ZONE_FORM, name: typed, comment: 'c ✓' });

  const first = await api.createHostedZone(studio.endpoint, input, studio.signal);
  if (first.kind !== 'created') throw new Error(`createHostedZone: ${JSON.stringify(refused(first))}`);
  g.ownZone(first.id);
  const direct = await g.zoneOf(first.id);
  expect(
    { name: direct.Name, comment: direct.Config?.Comment },
    "the emulator reports the zone of the result's ID with the result's name and that comment",
  ).toEqual({ name: first.name, comment: 'c ✓' });

  const second = await api.createHostedZone(studio.endpoint, input, studio.signal);
  if (second.kind !== 'created') throw new Error(`createHostedZone, a second time: ${JSON.stringify(refused(second))}`);
  g.ownZone(second.id);
  expect(second.id, 'a second submit creates a zone with another ID').not.toBe(first.id);
  expect(
    (await g.named(typed)).map((zone) => zoneIdOf(zone.Id ?? '')).sort(),
    'the emulator reports two zones of that name',
  ).toEqual([first.id, second.id].sort());
});

test('studio.route53-request-create-hosted-zone-private', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'qp');
  const api = await route53Api(studio);
  const vpc = await g.defaultVpc();
  const page = await (await networkChoices(studio)).listVpcChoices(studio.endpoint, undefined, studio.signal);
  const choice = page.choices.find((each) => each.id === vpc.VpcId);
  if (choice === undefined) throw new Error(`the first page of listVpcChoices does not hold ${vpc.VpcId}`);
  const typed = g.zoneName('crp');
  expect(await g.named(typed), 'the Given: no zone of that name').toEqual([]);

  const input = api.zoneFormInput({ ...api.INITIAL_ZONE_FORM, name: typed, type: 'private', vpcId: choice.id });
  const result = await api.createHostedZone(studio.endpoint, input, studio.signal);
  if (result.kind !== 'created') throw new Error(`createHostedZone: ${JSON.stringify(refused(result))}`);
  g.ownZone(result.id);
  const direct = await g.read(result.id);
  // The Region the emulator reports for the VPC of a private zone made outside with the same VPC.
  const outside = await g.read((await g.zone('crp-outside', { vpcId: vpc.VpcId })).id);
  expect(
    { private: direct.HostedZone?.Config?.PrivateZone, vpcs: direct.VPCs },
    'the emulator reports the zone private, with that VPC and the Region it reports for the VPC',
  ).toEqual({ private: true, vpcs: reported(outside.VPCs, 'VPCs of the zone made outside') });
  expect(direct.VPCs?.map((each) => each.VPCId), "which is the emulator's VPC").toEqual([vpc.VpcId]);
});

test('studio.route53-request-create-hosted-zone-name-refused', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'qf');
  const api = await route53Api(studio);
  // A name the form lets through and the emulator refuses (requirement R7).
  const typed = 'local';
  ctx.log(`the Given: the emulator reports ${String((await g.zones()).length)} zones`);
  expect(await g.named(typed), 'the Given: no zone of that name').toEqual([]);
  const message = await g.refusalOf('a direct CreateHostedZone of the name local', async () => {
    const answer = await g.route53.createHostedZone({ Name: typed, CallerReference: `${g.prefix}-direct` });
    if (answer.HostedZone?.Id !== undefined) g.ownZone(zoneIdOf(answer.HostedZone.Id));
  });

  const input = api.zoneFormInput({ ...api.INITIAL_ZONE_FORM, name: typed });
  const result = await api.createHostedZone(studio.endpoint, input, studio.signal);
  if (result.kind === 'created') g.ownZone(result.id);
  expect(
    refused(result),
    'the result is "the name is refused", with the message of the emulator\'s refusal of the same name sent directly',
  ).toEqual({ kind: 'name-refused', message });
  expect(await g.named(typed), 'the emulator reports no zone of that name').toEqual([]);
});

test('studio.route53-request-create-hosted-zone-vpc-refused', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'qx');
  const api = await route53Api(studio);
  const held = new Set((await g.vpcs()).map((vpc) => vpc.VpcId));
  const sample = [...held].find((id) => id !== undefined);
  if (sample === undefined) throw new Error('a direct DescribeVpcs reports no VPC');
  // An ID of the form of the emulator's own, that no direct DescribeVpcs reports: its digits turned to `f`.
  const vpcId = sample.replace(/[0-9a-f](?=[0-9a-f]*$)/g, 'f');
  expect(held.has(vpcId), 'the Given: no direct DescribeVpcs reports that VPC').toBe(false);
  const typed = g.zoneName('crv');
  expect(await g.named(typed), 'the Given: no zone of that name').toEqual([]);
  const message = await g.refusalOf('a direct CreateHostedZone with a VPC the emulator does not hold', () =>
    g.zone('crv', { vpcId }),
  );

  const input = api.zoneFormInput({ ...api.INITIAL_ZONE_FORM, name: typed, type: 'private', vpcId });
  const result = await api.createHostedZone(studio.endpoint, input, studio.signal);
  if (result.kind === 'created') g.ownZone(result.id);
  expect(
    refused(result),
    'the result is "the VPC is refused", with the message of the emulator\'s refusal',
  ).toEqual({ kind: 'vpc-refused', message });
  expect(await g.named(typed), 'the emulator reports no zone of that name').toEqual([]);
});

test('studio.route53-request-vpc-choices', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'qo');
  const api = await route53Api(studio);
  const vpc = await g.defaultVpc();

  const source = api.vpcChoices(studio.endpoint);
  const page = await source.read(studio.endpoint, '', undefined, studio.signal);
  const choice = page.items.find((each) => each.id === vpc.VpcId);
  if (choice === undefined) throw new Error(`the field's first opening does not hold ${vpc.VpcId}`);
  const option = source.optionOf(choice);
  expect(option.value, "an option for the emulator's default VPC whose value is its ID").toBe(vpc.VpcId);
  expect(option.tags, 'with the CIDR the emulator reports among what describes it').toContain(
    reported(vpc.CidrBlock, 'CIDR of the default VPC'),
  );
  expect(option.tags, 'and "Default VPC"').toContain('Default VPC');
});

test('studio.route53-request-delete-hosted-zone', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'qd');
  const api = await route53Api(studio);
  const made = await g.zone('dl');

  const zone = found(await api.readHostedZone(studio.endpoint, made.id, studio.signal), made.id);
  expect(zone.recordCount, "the dialog's read: found, with the record count 2").toBe(2);
  expect(await api.deleteHostedZone(studio.endpoint, made.id, studio.signal), '"deleted"').toEqual({ kind: 'deleted' });
  expect(
    (await g.zones()).filter((each) => zoneIdOf(each.Id ?? '') === made.id),
    'the emulator reports no zone of that ID',
  ).toEqual([]);
});

test('studio.route53-request-delete-hosted-zone-not-empty', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'qe');
  const api = await route53Api(studio);
  const made = await g.zone('dle');
  await g.change(made.id, [create(simple(`www.${made.name}`, 'A', 300, ['192.0.2.1']))]);
  const message = await g.refusalOf('a direct DeleteHostedZone of a zone that holds a record', () =>
    g.deleteZone(made.id),
  );

  expect(
    refused(await api.deleteHostedZone(studio.endpoint, made.id, studio.signal)),
    'the result is "not empty", with the message of the emulator\'s refusal',
  ).toEqual({ kind: 'not-empty', message });
  expect((await g.zoneOf(made.id)).Name, 'the emulator still reports the zone').toBe(made.name);
  expect(
    (await g.sets(made.id)).filter((set) => !isOwn(set, made.name)).map((set) => [set.Name, set.Type, valuesOf(set)]),
    'and its record',
  ).toEqual([[`www.${made.name}`, 'A', ['192.0.2.1']]]);
});

test('studio.route53-request-delete-hosted-zone-not-held', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'qh');
  const api = await route53Api(studio);
  const made = await g.zone('gone');
  await g.deleteZone(made.id);

  const result = await api.deleteHostedZone(studio.endpoint, made.id, studio.signal);
  expect(result.kind, 'the result is "not found", not a failure').toBe('not-found');
});

test('studio.route53-request-update-zone-comment', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'qu');
  const api = await route53Api(studio);
  const made = await g.zone('cm');
  expect((await g.zoneOf(made.id)).Config?.Comment, 'the Given: a zone with no comment').toBeUndefined();

  await api.updateZoneComment(studio.endpoint, made.id, 'first ✓', studio.signal);
  expect((await g.zoneOf(made.id)).Config?.Comment, 'the emulator reports that comment').toBe('first ✓');

  const long = 'x'.repeat(256);
  await api.updateZoneComment(studio.endpoint, made.id, long, studio.signal);
  expect((await g.zoneOf(made.id)).Config?.Comment, 'the emulator reports the text of 256 characters').toBe(long);
});

test('studio.route53-request-update-zone-comment-empty', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'qy');
  const api = await route53Api(studio);
  const made = await g.zone('cme', { comment: 'old' });
  expect((await g.zoneOf(made.id)).Config?.Comment, 'the Given: a zone with the comment old').toBe('old');

  await api.updateZoneComment(studio.endpoint, made.id, '', studio.signal);
  expect((await g.zoneOf(made.id)).Config?.Comment, 'the emulator reports the zone with no comment').toBeUndefined();
});

test('studio.route53-request-list-zone-tags', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'qt');
  const api = await route53Api(studio);
  const tagged = await g.zone('tg');
  await g.tagged(tagged.id, [
    ['b', '2'],
    ['a', '1'],
    ['', 'e'],
  ]);
  const none = await g.zone('tgn');
  const direct = pairs(await g.tags(tagged.id));
  expect(byKey(direct), 'the Given: the emulator reports the three tags').toEqual([
    { key: '', value: 'e' },
    { key: 'a', value: '1' },
    { key: 'b', value: '2' },
  ]);

  const tags = await api.listZoneTags(studio.endpoint, tagged.id, studio.signal);
  expect(tags, 'the three tags with their keys and values, in the order the emulator reports them').toEqual(direct);
  expect(
    tags.filter((tag) => tag.value === 'e').map((tag) => tag.key),
    'the key of the one with the value e is an empty text',
  ).toEqual(['']);
  expect(await api.listZoneTags(studio.endpoint, none.id, studio.signal), 'an empty list for the zone with no tag').toEqual(
    [],
  );
});

test('studio.route53-request-change-zone-tags', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'qa');
  const api = await route53Api(studio);
  const made = await g.zone('tc');
  await g.tagged(made.id, [
    ['keep', '1'],
    ['change', 'old'],
    ['drop', 'x'],
  ]);

  await api.changeZoneTags(
    studio.endpoint,
    made.id,
    [
      { key: 'change', value: 'new' },
      { key: 'added', value: 'y' },
    ],
    ['drop'],
    studio.signal,
  );
  expect(byKey(pairs(await g.tags(made.id))), 'the emulator reports exactly keep = 1, change = new and added = y').toEqual([
    { key: 'added', value: 'y' },
    { key: 'change', value: 'new' },
    { key: 'keep', value: '1' },
  ]);
});

test('studio.route53-request-change-zone-tags-add-only', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'qb');
  const api = await route53Api(studio);
  const made = await g.zone('tca');
  expect(await g.tags(made.id), 'the Given: a zone with no tag').toEqual([]);

  await api.changeZoneTags(
    studio.endpoint,
    made.id,
    [
      { key: 'a', value: '1' },
      { key: 'empty', value: '' },
    ],
    [],
    studio.signal,
  );
  expect(byKey(pairs(await g.tags(made.id))), 'the emulator reports exactly those two tags').toEqual([
    { key: 'a', value: '1' },
    { key: 'empty', value: '' },
  ]);
});

test('studio.route53-request-change-zone-tags-remove-only', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'qi');
  const api = await route53Api(studio);
  const made = await g.zone('tcr');
  await g.tagged(made.id, [
    ['keep', '1'],
    ['drop', 'x'],
  ]);

  await api.changeZoneTags(studio.endpoint, made.id, [], ['drop'], studio.signal);
  expect(pairs(await g.tags(made.id)), 'the emulator reports the tag keep = 1 alone').toEqual([{ key: 'keep', value: '1' }]);
});

test('studio.route53-request-change-zone-tags-remove-empty-key', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'qk');
  const api = await route53Api(studio);
  const made = await g.zone('tce');
  await g.tagged(made.id, [
    ['keep', '1'],
    ['', 'e'],
  ]);
  expect(byKey(pairs(await g.tags(made.id))), 'the Given: the emulator reports the two tags').toEqual([
    { key: '', value: 'e' },
    { key: 'keep', value: '1' },
  ]);

  await api.changeZoneTags(studio.endpoint, made.id, [], [''], studio.signal);
  expect(pairs(await g.tags(made.id)), 'the emulator reports the tag keep = 1 alone').toEqual([{ key: 'keep', value: '1' }]);
});
