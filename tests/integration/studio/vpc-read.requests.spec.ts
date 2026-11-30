// Request checks of VPC's reads (issue 740, test-criteria.md, "Request scenarios of VPC", the file of `api.ts`):
// the four lists with each filter a screen gives them and the read of one resource, called as the screens call
// them, against what the emulator reports when asked directly. A second page is arranged with one more than
// Studio's own page (`PAGE_SIZE` of `api.ts`), made directly.

import { EnvError } from './support/check';
import { expect, test } from './support/request-check';
import { checkPrefix } from './support/service-screens';
import {
  everyPage,
  fill,
  idNotHeld,
  nameReader,
  record,
  seeded,
  setDnsDirect,
  twoPages,
  vpcApi,
  zonesDirect,
} from './services/vpc/vpc-requests';
import {
  gatewayDirect,
  gatewaysDirect,
  routeTableDirect,
  routeTablesOf,
  subnetDirect,
  subnetsOf,
  vpcAttributeDirect,
  vpcDirect,
  vpcsDirect,
  VpcSeeded,
} from './services/vpc/vpc';

const sorted = (ids: readonly string[]) => [...ids].sort();

test('studio.vpc-request-list-vpcs', async ({ ctx, studio }) => {
  test.setTimeout(300_000);
  const { port, prefix, seed } = seeded(ctx, 'rq-vpcs');
  const api = await vpcApi(studio);
  const nameOf = await nameReader(studio);
  const oneSpace = `${prefix}-a b`;
  const twoSpaces = `${prefix}-a  b`;
  const first = await seed.vpc(oneSpace, '10.81.0.0/16');
  const second = await seed.vpc(twoSpaces, '10.82.0.0/16');
  const bare = await seed.bareVpc('10.83.0.0/16');

  const all = await everyPage((token) => api.listVpcs(studio.endpoint, {}, token, studio.signal));
  for (const id of [first, second, bare]) {
    const listed = all.filter((vpc) => vpc.id === id);
    expect(listed.length, `listVpcs with no name holds ${id} once`).toBe(1);
    const direct = await vpcDirect(ctx, port, id);
    expect(
      { id, state: listed[0]!.state, cidr: listed[0]!.cidr, isDefault: listed[0]!.isDefault, tags: record(listed[0]!.tags) },
      `${id} as the emulator reports it`,
    ).toEqual({ id, state: direct?.state, cidr: direct?.cidr, isDefault: direct?.isDefault, tags: direct?.tags });
  }
  expect(nameOf(all.find((vpc) => vpc.id === bare)!.tags), 'the VPC with no tag Name has no name').toBeUndefined();

  const defaults = (await vpcsDirect(ctx, port)).filter((vpc) => vpc.isDefault).map((vpc) => vpc.id);
  expect(defaults.length, 'the emulator reports a default VPC').toBeGreaterThan(0);
  expect(
    sorted(all.filter((vpc) => vpc.isDefault).map((vpc) => vpc.id)),
    'the VPCs marked default are those the emulator reports as default',
  ).toEqual(sorted(defaults));
  expect(
    defaults.filter((id) => [first, second, bare].includes(id)),
    'none of the three is the default',
  ).toEqual([]);

  const named = await everyPage((token) => api.listVpcs(studio.endpoint, { name: prefix }, token, studio.signal));
  expect(sorted(named.map((vpc) => vpc.id)), 'listVpcs with the prefix gives the two named VPCs').toEqual(
    sorted([first, second]),
  );
  expect(nameOf(named.find((vpc) => vpc.id === second)!.tags), 'the two-space name keeps its two spaces').toBe(twoSpaces);
  expect(nameOf(named.find((vpc) => vpc.id === first)!.tags), 'the one-space name').toBe(oneSpace);

  const otherCase = prefix.toUpperCase();
  expect(otherCase, 'the prefix has another letter case').not.toBe(prefix);
  const cased = await everyPage((token) => api.listVpcs(studio.endpoint, { name: otherCase }, token, studio.signal));
  // The filter Studio's private `nameFilter` builds for a name (`*<text>*` on `tag:Name`), rebuilt here by hand.
  const casedDirect = await vpcsDirect(ctx, port, { 'tag:Name': `*${otherCase}*` });
  expect(
    sorted(cased.map((vpc) => vpc.id)),
    'listVpcs with the prefix in the other letter case gives what the emulator gives for that filter',
  ).toEqual(sorted(casedDirect.map((vpc) => vpc.id)));

  const pagePrefix = checkPrefix(ctx, 'rq-vpcpage');
  const paged = new VpcSeeded(ctx, port, pagePrefix);
  const many = await fill(api.PAGE_SIZE + 1, (index) =>
    paged.vpc(`${pagePrefix}-${String(index).padStart(2, '0')}`, `10.${String(100 + index)}.0.0/16`),
  );
  const pages = await twoPages('listVpcs with the second text', api.PAGE_SIZE, (token) =>
    api.listVpcs(studio.endpoint, { name: pagePrefix }, token, studio.signal),
  );
  expect(sorted(pages.map((vpc) => vpc.id)), 'the two pages hold the VPCs made, once each').toEqual(sorted(many));
});

test('studio.vpc-request-read-a-vpc', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-vpc');
  const api = await vpcApi(studio);
  const nameOf = await nameReader(studio);
  const name = `${prefix}-read`;
  const id = await seed.vpc(name, '10.84.0.0/16', { Purpose: `Read ${prefix}` });

  const read = await api.getVpc(studio.endpoint, id, studio.signal);
  expect(read.found, 'getVpc finds the VPC').toBe(true);
  if (!read.found) return;
  const direct = await vpcDirect(ctx, port, id);
  expect(
    { state: read.value.state, cidr: read.value.cidr, isDefault: read.value.isDefault, tags: record(read.value.tags) },
    'the VPC as the emulator reports it',
  ).toEqual({ state: direct?.state, cidr: direct?.cidr, isDefault: direct?.isDefault, tags: direct?.tags });
  expect(nameOf(read.value.tags), 'its name').toBe(name);
  expect(record(read.value.tags), 'both tags').toEqual({ Name: name, Purpose: `Read ${prefix}` });

  for (const setting of ['enableDnsSupport', 'enableDnsHostnames'] as const) {
    expect(await api.getDnsSetting(studio.endpoint, id, setting, studio.signal), `getDnsSetting ${setting}`).toBe(
      await vpcAttributeDirect(ctx, port, id, setting),
    );
  }
  const before = await vpcAttributeDirect(ctx, port, id, 'enableDnsHostnames');
  await setDnsDirect(ctx, port, id, 'enableDnsHostnames', !before);
  expect(await vpcAttributeDirect(ctx, port, id, 'enableDnsHostnames'), 'the emulator reports the changed setting').toBe(
    !before,
  );
  expect(
    await api.getDnsSetting(studio.endpoint, id, 'enableDnsHostnames', studio.signal),
    'getDnsSetting gives the changed value',
  ).toBe(!before);

  const none = idNotHeld(id);
  if ((await vpcDirect(ctx, port, none)) !== null) throw new EnvError(`the emulator holds ${none}`);
  expect(await api.getVpc(studio.endpoint, none, studio.signal), 'getVpc of an ID not held').toEqual({ found: false });
});

test('studio.vpc-request-list-and-read-subnets', async ({ ctx, studio }) => {
  test.setTimeout(300_000);
  const { port, prefix, seed } = seeded(ctx, 'rq-subnets');
  const api = await vpcApi(studio);
  const nameOf = await nameReader(studio);
  const zones = await zonesDirect(ctx, port);
  const zone = zones[zones.length - 1];
  if (zone === undefined || zone === '') throw new EnvError('the emulator lists no Availability Zone');
  const vpc = await seed.vpc(`${prefix}-v`, '10.85.0.0/16');
  const other = await seed.vpc(`${prefix}-w`, '10.86.0.0/16');
  const otherSubnet = await seed.subnet(other, undefined, '10.86.1.0/24');
  const oneSpace = `${prefix}-s x`;
  const twoSpaces = `${prefix}-s  x`;
  const made = await fill(api.PAGE_SIZE + 1, (index) => {
    const block = `10.85.${String(index + 1)}.0/24`;
    if (index === 0) return seed.subnet(vpc, oneSpace, block);
    if (index === 1) return seed.subnet(vpc, twoSpaces, block);
    if (index === 2) return seed.subnet(vpc, undefined, block, zone);
    return seed.subnet(vpc, undefined, block);
  });
  const zoned = made[2]!;

  const pages = await twoPages('listSubnets of the VPC', api.PAGE_SIZE, (token) =>
    api.listSubnets(studio.endpoint, { vpcId: vpc }, token, studio.signal),
  );
  expect(sorted(pages.map((subnet) => subnet.id)), 'the two pages hold the subnets of the VPC, once each').toEqual(
    sorted(made),
  );
  expect(
    pages.some((subnet) => subnet.id === otherSubnet),
    "not the second VPC's subnet",
  ).toBe(false);

  const named = await everyPage((token) => api.listSubnets(studio.endpoint, { name: prefix }, token, studio.signal));
  expect(sorted(named.map((subnet) => subnet.id)), 'listSubnets with the prefix gives the two named subnets').toEqual(
    sorted([made[0]!, made[1]!]),
  );
  for (const subnet of named) {
    expect(nameOf(subnet.tags), `the name of ${subnet.id} as the emulator holds it`).toBe(
      (await subnetDirect(ctx, port, subnet.id))?.tags.Name,
    );
  }
  expect(nameOf(named.find((subnet) => subnet.id === made[1])!.tags), 'the two-space name').toBe(twoSpaces);

  const read = await api.getSubnet(studio.endpoint, zoned, studio.signal);
  expect(read.found, 'getSubnet finds the zoned subnet').toBe(true);
  if (!read.found) return;
  const direct = await subnetDirect(ctx, port, zoned);
  expect(direct?.zone, 'the emulator reports the subnet in the zone chosen').toBe(zone);
  expect(
    {
      arn: read.value.arn,
      state: read.value.state,
      vpcId: read.value.vpcId,
      cidr: read.value.cidr,
      zone: read.value.zone,
      freeAddresses: read.value.freeAddresses,
      isDefault: read.value.isDefault,
      publicAddresses: read.value.publicAddresses,
    },
    'the subnet as the emulator reports it',
  ).toEqual({
    arn: direct?.arn,
    state: direct?.state,
    vpcId: direct?.vpcId,
    cidr: direct?.cidr,
    zone: direct?.zone,
    freeAddresses: Number(direct?.free),
    isDefault: direct?.isDefault,
    publicAddresses: direct?.publicOnLaunch,
  });

  const none = idNotHeld(otherSubnet);
  if ((await subnetDirect(ctx, port, none)) !== null) throw new EnvError(`the emulator holds ${none}`);
  expect(await api.getSubnet(studio.endpoint, none, studio.signal), 'getSubnet of an ID not held').toEqual({
    found: false,
  });
  expect((await subnetsOf(ctx, port, vpc)).length, 'the emulator holds the subnets made').toBe(made.length);
});

test('studio.vpc-request-list-and-read-route-tables', async ({ ctx, studio }) => {
  test.setTimeout(300_000);
  const { port, prefix, seed } = seeded(ctx, 'rq-tables');
  const api = await vpcApi(studio);
  const vpc = await seed.vpc(`${prefix}-v`, '10.87.0.0/16');
  const table = await seed.routeTable(vpc, `${prefix}-rt`);
  const associated = await seed.subnet(vpc, undefined, '10.87.1.0/24');
  const free = await seed.subnet(vpc, undefined, '10.87.2.0/24');
  const association = await seed.associate(table, associated);
  const gateway = await seed.gateway(`${prefix}-igw`);
  await seed.attach(gateway, vpc);
  await seed.route(table, '0.0.0.0/0', gateway);

  const directTables = await routeTablesOf(ctx, port, vpc);
  const mainTable = directTables.find((each) => each.main);
  if (mainTable === undefined) throw new EnvError('the emulator reports no main route table of the VPC');
  const list = (filters: Parameters<typeof api.listRouteTables>[1]) =>
    everyPage((token) => api.listRouteTables(studio.endpoint, filters, token, studio.signal));

  const ofVpc = await list({ vpcId: vpc });
  expect(sorted(ofVpc.map((each) => each.id)), "listRouteTables of the VPC: the made table and the VPC's main one").toEqual(
    sorted([table, mainTable.id]),
  );
  expect(
    ofVpc.map((each) => ({ id: each.id, main: each.main })).sort((a, b) => a.id.localeCompare(b.id)),
    'the table the emulator reports as main is marked main, the made one is not',
  ).toEqual(
    directTables.map((each) => ({ id: each.id, main: each.main })).sort((a, b) => a.id.localeCompare(b.id)),
  );
  expect(ofVpc.find((each) => each.id === table)?.main, 'the made table is not main').toBe(false);

  expect((await list({ name: prefix })).map((each) => each.id), 'with the prefix as name: the made table alone').toEqual([
    table,
  ]);
  expect((await list({ subnetId: associated })).map((each) => each.id), "with the first subnet: the made table").toEqual([
    table,
  ]);
  expect((await list({ subnetId: free })).map((each) => each.id), 'with the second subnet: none').toEqual([]);
  expect((await list({ vpcId: vpc, main: true })).map((each) => each.id), 'with the VPC and main: the main table').toEqual([
    mainTable.id,
  ]);

  const read = await api.getRouteTable(studio.endpoint, table, studio.signal);
  expect(read.found, 'getRouteTable finds the made table').toBe(true);
  if (!read.found) return;
  const direct = await routeTableDirect(ctx, port, table);
  expect(read.value.vpcId, 'its VPC').toBe(vpc);
  expect(
    read.value.routes.map((route) => ({
      destination: route.destination?.value,
      target: route.target,
      state: route.state,
    })),
    'its routes as the emulator reports them, in its order',
  ).toEqual(direct?.routes);
  expect(
    read.value.routes.some((route) => route.target === gateway),
    'the route to the internet gateway is among them',
  ).toBe(true);
  expect(read.value.associations, 'its association as the emulator reports it').toEqual(
    direct?.associations.map((each) => ({ id: each.id, subnetId: each.subnetId, main: each.main })),
  );
  expect(read.value.associations, 'the association of the first subnet').toEqual([
    { id: association, subnetId: associated, main: false },
  ]);

  const none = idNotHeld(table);
  if ((await routeTableDirect(ctx, port, none)) !== null) throw new EnvError(`the emulator holds ${none}`);
  expect(await api.getRouteTable(studio.endpoint, none, studio.signal), 'getRouteTable of an ID not held').toEqual({
    found: false,
  });

  const full = await seed.vpc(`${prefix}-many`, '10.88.0.0/16');
  await fill(api.PAGE_SIZE + 1, (index) => seed.routeTable(full, `${prefix}-many-${String(index).padStart(2, '0')}`));
  const first = await api.listRouteTables(studio.endpoint, { vpcId: full }, undefined, studio.signal);
  expect(first.items.length, 'the first page of the tables of a VPC holds a page').toBe(api.PAGE_SIZE);
  expect(first.nextToken, 'and gives a token').toBeTruthy();
  // The pages after the first, read from the token the first page gave.
  const every = [
    ...first.items,
    ...(await everyPage((token) =>
      api.listRouteTables(studio.endpoint, { vpcId: full }, token ?? first.nextToken, studio.signal),
    )),
  ];
  expect(sorted(every.map((each) => each.id)), 'the pages hold every table of the VPC once').toEqual(
    sorted((await routeTablesOf(ctx, port, full)).map((each) => each.id)),
  );
});

test('studio.vpc-request-list-and-read-internet-gateways', async ({ ctx, studio }) => {
  test.setTimeout(300_000);
  const { port, prefix, seed } = seeded(ctx, 'rq-gateways');
  const api = await vpcApi(studio);
  const vpc = await seed.vpc(`${prefix}-v`, '10.89.0.0/16');
  const made = await fill(api.PAGE_SIZE + 1, (index) => seed.gateway(`${prefix}-igw-${String(index).padStart(2, '0')}`));
  const attached = made[0]!;
  const detached = made[1]!;
  await seed.attach(attached, vpc);

  const pages = await twoPages('listInternetGateways with the prefix', api.PAGE_SIZE, (token) =>
    api.listInternetGateways(studio.endpoint, { name: prefix }, token, studio.signal),
  );
  expect(sorted(pages.map((gateway) => gateway.id)), 'the two pages hold the gateways made, once each').toEqual(
    sorted(made),
  );

  const all = await everyPage((token) => api.listInternetGateways(studio.endpoint, {}, token, studio.signal));
  const mine = all.filter((gateway) => made.includes(gateway.id));
  expect(sorted(mine.map((gateway) => gateway.id)), 'with no filter, every page: each gateway made, once').toEqual(
    sorted(made),
  );
  expect(mine.find((gateway) => gateway.id === attached)?.vpcId, "the attached gateway with its VPC's ID").toBe(vpc);
  expect(
    mine.filter((gateway) => gateway.id !== attached).map((gateway) => gateway.vpcId),
    'each detached gateway with no VPC',
  ).toEqual(made.slice(1).map(() => undefined));

  const ofVpc = await everyPage((token) => api.listInternetGateways(studio.endpoint, { vpcId: vpc }, token, studio.signal));
  expect(ofVpc.map((gateway) => gateway.id), 'with the VPC: the attached gateway alone').toEqual([attached]);
  expect(
    (await gatewaysDirect(ctx, port, { 'attachment.vpc-id': vpc })).map((gateway) => gateway.id),
    'as the emulator reports for that VPC',
  ).toEqual([attached]);

  const readAttached = await api.getInternetGateway(studio.endpoint, attached, studio.signal);
  expect(readAttached.found, 'getInternetGateway finds the attached gateway').toBe(true);
  if (!readAttached.found) return;
  const directAttached = await gatewayDirect(ctx, port, attached);
  expect({ vpcId: readAttached.value.vpcId, tags: record(readAttached.value.tags) }, 'with its VPC and its tags').toEqual({
    vpcId: directAttached?.vpcIds[0],
    tags: directAttached?.tags,
  });
  expect(readAttached.value.vpcId, "the VPC's ID").toBe(vpc);
  const readDetached = await api.getInternetGateway(studio.endpoint, detached, studio.signal);
  expect(readDetached.found && readDetached.value.vpcId, 'a detached gateway is found with no VPC').toBeUndefined();
  expect(readDetached.found, 'a detached gateway is found').toBe(true);

  const none = idNotHeld(detached);
  if ((await gatewayDirect(ctx, port, none)) !== null) throw new EnvError(`the emulator holds ${none}`);
  expect(
    await api.getInternetGateway(studio.endpoint, none, studio.signal),
    'getInternetGateway of an ID not held',
  ).toEqual({ found: false });
});
