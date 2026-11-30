// Request checks of VPC's changes (issue 740, test-criteria.md, "Request scenarios of VPC", the file of the five
// change modules and `route-targets.ts`): each change called as its form or dialog calls it, and the emulator asked
// directly what it holds afterwards.

import { EnvError } from './support/check';
import { expect, test } from './support/request-check';
import {
  networkInterface,
  readBetween,
  routesDirect,
  routeTargets,
  seeded,
  targetsDirect,
  vpcApi,
  vpcChanges,
  zonesDirect,
} from './services/vpc/vpc-requests';
import {
  associationsOf,
  gatewayDirect,
  routeTableDirect,
  subnetDirect,
  vpcDirect,
} from './services/vpc/vpc';

test('studio.vpc-request-create-and-delete-a-vpc', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-mkvpc');
  const changes = await vpcChanges(studio);
  const create = async (vpc: Parameters<typeof changes.createVpc>[1]) => {
    const id = await changes.createVpc(studio.endpoint, vpc, studio.signal);
    seed.adopt(id);
    return id;
  };

  const bare = await create({ cidr: '10.90.0.0/16' });
  const bareDirect = await vpcDirect(ctx, port, bare);
  expect(bareDirect, 'a block alone: the VPC the emulator reports').toMatchObject({ id: bare, cidr: '10.90.0.0/16' });
  expect(bareDirect?.tags, 'with no tag').toEqual({});

  const name = `${prefix}-named`;
  const named = await create({ cidr: '10.91.0.0/16', name });
  expect((await vpcDirect(ctx, port, named))?.tags, 'a block and a name: the tag Name').toEqual({ Name: name });

  const tagged = await create({ cidr: '10.92.0.0/16', name: `${prefix}-tagged`, tags: [{ key: 'Purpose', value: prefix }] });
  expect(await vpcDirect(ctx, port, tagged), 'a block, a name and a tag: both tags').toMatchObject({
    cidr: '10.92.0.0/16',
    tags: { Name: `${prefix}-tagged`, Purpose: prefix },
  });

  for (const id of [bare, named, tagged]) {
    await changes.deleteVpc(studio.endpoint, id, studio.signal);
    expect(await vpcDirect(ctx, port, id), `deleteVpc of ${id}: the emulator reports no such VPC`).toBeNull();
  }
});

test('studio.vpc-request-create-change-and-delete-a-subnet', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-mksubnet');
  const api = await vpcApi(studio);
  const changes = await vpcChanges(studio);
  const zones = await zonesDirect(ctx, port);
  const zone = zones[zones.length - 1];
  if (zone === undefined || zone === '') throw new EnvError('the emulator lists no Availability Zone');
  const vpc = await seed.vpc(`${prefix}-v`, '10.93.0.0/16');

  const name = `${prefix}-s`;
  const first = await changes.createSubnet(
    studio.endpoint,
    { vpcId: vpc, cidr: '10.93.1.0/24', zone, name, tags: [{ key: 'Purpose', value: prefix }] },
    studio.signal,
  );
  expect(await subnetDirect(ctx, port, first), 'every field given: the subnet the emulator reports').toMatchObject({
    id: first,
    vpcId: vpc,
    zone,
    cidr: '10.93.1.0/24',
    tags: { Name: name, Purpose: prefix },
  });

  const second = await changes.createSubnet(studio.endpoint, { vpcId: vpc, cidr: '10.93.2.0/24' }, studio.signal);
  const bare = await subnetDirect(ctx, port, second);
  expect(bare, 'the VPC and a block alone').toMatchObject({ vpcId: vpc, cidr: '10.93.2.0/24' });
  expect(bare?.tags, 'with no tag').toEqual({});
  expect(zones, 'in a zone the emulator lists').toContain(bare?.zone);

  for (const on of [true, false]) {
    await changes.setPublicAddresses(studio.endpoint, first, on, studio.signal);
    const read = await api.getSubnet(studio.endpoint, first, studio.signal);
    expect(read.found && read.value.publicAddresses, `setPublicAddresses ${String(on)}: getSubnet gives it`).toBe(on);
    expect((await subnetDirect(ctx, port, first))?.publicOnLaunch, 'and the emulator reports the flag').toBe(on);
  }

  for (const id of [first, second]) {
    await changes.deleteSubnet(studio.endpoint, id, studio.signal);
    expect(await subnetDirect(ctx, port, id), `deleteSubnet of ${id}: the emulator reports no such subnet`).toBeNull();
  }
});

test('studio.vpc-request-create-and-delete-a-route-table', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-mktable');
  const changes = await vpcChanges(studio);
  const vpc = await seed.vpc(`${prefix}-v`, '10.94.0.0/16');

  const bare = await changes.createRouteTable(studio.endpoint, { vpcId: vpc }, studio.signal);
  const bareDirect = await routeTableDirect(ctx, port, bare);
  expect(bareDirect, 'the VPC alone: a table in it').toMatchObject({ id: bare, vpcId: vpc, main: false });
  expect(bareDirect?.tags, 'with no tag').toEqual({});

  const name = `${prefix}-rt`;
  const tagged = await changes.createRouteTable(
    studio.endpoint,
    { vpcId: vpc, name, tags: [{ key: 'Purpose', value: prefix }] },
    studio.signal,
  );
  expect(await routeTableDirect(ctx, port, tagged), 'with a name and a tag: both tags').toMatchObject({
    vpcId: vpc,
    tags: { Name: name, Purpose: prefix },
  });

  for (const id of [bare, tagged]) {
    await changes.deleteRouteTable(studio.endpoint, id, studio.signal);
    expect(await routeTableDirect(ctx, port, id), `deleteRouteTable of ${id}: no such table`).toBeNull();
  }
});

test('studio.vpc-request-routes', async ({ ctx, studio }) => {
  test.setTimeout(420_000);
  const { port, prefix, seed } = seeded(ctx, 'rq-routes');
  const api = await vpcApi(studio);
  const changes = await vpcChanges(studio);
  const vpc = await seed.vpc(`${prefix}-v`, '10.95.0.0/16');
  const table = await seed.routeTable(vpc, `${prefix}-rt`);
  const gateway = await seed.gateway(`${prefix}-igw`);
  await seed.attach(gateway, vpc);
  const subnet = await seed.subnet(vpc, `${prefix}-s`, '10.95.1.0/24');
  const targets = {
    GatewayId: gateway,
    NatGatewayId: await seed.natGateway(subnet),
    InstanceId: await seed.instance(`${prefix}-i`, subnet),
    NetworkInterfaceId: await networkInterface(ctx, port, subnet),
  };
  const destinations: Record<string, string> = {
    GatewayId: '10.140.0.0/16',
    NatGatewayId: '10.141.0.0/16',
    InstanceId: '10.142.0.0/16',
    NetworkInterfaceId: '10.143.0.0/16',
  };

  for (const [kind, id] of Object.entries(targets)) {
    const destination = destinations[kind]!;
    await changes.createRoute(studio.endpoint, { routeTableId: table, destination, target: { kind, id } }, studio.signal);
    expect(
      (await routesDirect(ctx, port, table)).find((route) => route.destination === destination)?.target,
      `createRoute ${kind}: the emulator reports the route of ${destination} to ${id}`,
    ).toBe(id);
  }

  const before = await routesDirect(ctx, port, table);
  await changes.createRoute(
    studio.endpoint,
    { routeTableId: table, destination: '10.144.7.9/16', target: { kind: 'GatewayId', id: gateway } },
    studio.signal,
  );
  const after = await routesDirect(ctx, port, table);
  const added = after.filter((route) => !before.some((old) => old.destination === route.destination));
  expect(added.length, 'a destination with host bits: the emulator reports one new route').toBe(1);
  const read = await api.getRouteTable(studio.endpoint, table, studio.signal);
  expect(
    read.found ? read.value.routes.map((route) => route.destination?.value) : undefined,
    'getRouteTable gives each destination as the emulator reports it',
  ).toEqual(after.map((route) => route.destination));

  const removed = destinations.NatGatewayId!;
  await changes.deleteRoute(studio.endpoint, table, removed, studio.signal);
  expect(
    (await routesDirect(ctx, port, table)).map((route) => route.destination),
    'deleteRoute: no route of that destination, and the others still',
  ).toEqual(after.map((route) => route.destination).filter((destination) => destination !== removed));

  await seed.detach(gateway, vpc);
  const { direct, studio: detached } = await readBetween(
    'the routes after the detach',
    () => routesDirect(ctx, port, table),
    () => api.getRouteTable(studio.endpoint, table, studio.signal),
  );
  const toGateway = direct.find((route) => route.destination === destinations.GatewayId);
  expect(toGateway?.target, 'the emulator still reports the route to the detached gateway').toBe(gateway);
  expect(
    detached.found
      ? detached.value.routes.map((route) => ({
          destination: route.destination?.value,
          target: route.target,
          state: route.state,
        }))
      : undefined,
    'getRouteTable gives each route with the state the emulator reports',
  ).toEqual(direct);
});

test('studio.vpc-request-associate-and-disassociate-a-subnet', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-associate');
  const changes = await vpcChanges(studio);
  const vpc = await seed.vpc(`${prefix}-v`, '10.96.0.0/16');
  const table = await seed.routeTable(vpc, `${prefix}-rt`);
  const subnet = await seed.subnet(vpc, `${prefix}-s`, '10.96.1.0/24');

  const association = await changes.associateSubnet(studio.endpoint, table, subnet, studio.signal);
  expect(await associationsOf(ctx, port, subnet), 'associateSubnet: the association the emulator reports').toEqual([
    { id: association, subnetId: subnet, main: false },
  ]);
  expect(
    (await routeTableDirect(ctx, port, table))?.associations.map((each) => each.id),
    'it is an association of the table',
  ).toContain(association);

  await changes.disassociateSubnet(studio.endpoint, association, studio.signal);
  expect(await associationsOf(ctx, port, subnet), 'disassociateSubnet: no association of the subnet').toEqual([]);
});

test('studio.vpc-request-internet-gateway-lifecycle', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-igw');
  const changes = await vpcChanges(studio);
  const vpc = await seed.vpc(`${prefix}-v`, '10.97.0.0/16');
  const create = async (gateway: Parameters<typeof changes.createInternetGateway>[1]) => {
    const id = await changes.createInternetGateway(studio.endpoint, gateway, studio.signal);
    seed.adoptGateway(id);
    return id;
  };

  const bare = await create({});
  expect(await gatewayDirect(ctx, port, bare), 'with nothing: a gateway with no tag and no attachment').toEqual({
    id: bare,
    vpcIds: [],
    tags: {},
  });
  const name = `${prefix}-igw`;
  const named = await create({ name, tags: [{ key: 'Purpose', value: prefix }] });
  expect((await gatewayDirect(ctx, port, named))?.tags, 'with a name and a tag: both tags').toEqual({
    Name: name,
    Purpose: prefix,
  });

  await changes.attachInternetGateway(studio.endpoint, named, vpc, studio.signal);
  expect((await gatewayDirect(ctx, port, named))?.vpcIds, 'attachInternetGateway: the attachment').toEqual([vpc]);
  await changes.detachInternetGateway(studio.endpoint, named, vpc, studio.signal);
  expect((await gatewayDirect(ctx, port, named))?.vpcIds, 'detachInternetGateway: no attachment').toEqual([]);

  for (const id of [bare, named]) {
    await changes.deleteInternetGateway(studio.endpoint, id, studio.signal);
    expect(await gatewayDirect(ctx, port, id), `deleteInternetGateway of ${id}: no such gateway`).toBeNull();
  }
});

test('studio.vpc-request-route-target-choices', async ({ ctx, studio }) => {
  test.setTimeout(420_000);
  const { port, prefix, seed } = seeded(ctx, 'rq-targets');
  const { ROUTE_TARGET_KINDS, routeTargetChoices } = await routeTargets(studio);
  const first = await seed.vpc(`${prefix}-v`, '10.98.0.0/16');
  const subnet = await seed.subnet(first, `${prefix}-s`, '10.98.1.0/24');
  const attached = await seed.gateway(`${prefix}-igw`);
  await seed.attach(attached, first);
  const made: Record<string, string> = {
    GatewayId: attached,
    NatGatewayId: await seed.natGateway(subnet),
    InstanceId: await seed.instance(`${prefix}-i`, subnet),
    NetworkInterfaceId: await networkInterface(ctx, port, subnet),
  };
  const second = await seed.vpc(`${prefix}-w`, '10.99.0.0/16');
  const otherInstance = await seed.instance(`${prefix}-j`, await seed.subnet(second, `${prefix}-t`, '10.99.1.0/24'));
  const detached = await seed.gateway(`${prefix}-free`);

  expect(Object.keys(ROUTE_TARGET_KINDS).sort(), "the kinds of Studio's table are the four the check arranges").toEqual(
    Object.keys(made).sort(),
  );
  const read = (vpcId: string, kind: string) =>
    readBetween(
      `the ${kind} targets of ${vpcId}`,
      () => targetsDirect(ctx, port, vpcId, kind),
      () => routeTargetChoices(studio.endpoint, vpcId, kind).read(studio.endpoint, '', undefined, studio.signal),
    );

  for (const kind of Object.keys(ROUTE_TARGET_KINDS)) {
    const { direct, studio: page } = await read(first, kind);
    expect(page.next, `${kind}: one page`).toBeUndefined();
    expect(
      page.items.map((item) => item.id),
      `${kind}: the IDs the emulator reports for the VPC with the same filter`,
    ).toEqual(direct.map((target) => target.id));
    expect(page.items.map((item) => item.id), `${kind}: the one the check made is among them`).toContain(made[kind]);
    for (const target of direct) {
      const description = page.items.find((item) => item.id === target.id)?.description ?? '';
      let from = 0;
      for (const value of target.values) {
        const at = description.indexOf(value, from);
        expect(at, `${kind} ${target.id}: its description "${description}" holds ${value}, in order`).toBeGreaterThanOrEqual(0);
        from = at + value.length;
      }
    }
    const mine = direct.find((target) => target.id === made[kind]);
    expect(mine?.values.length, `${kind}: the emulator reports the values of its description`).toBeGreaterThan(0);
    if (kind === 'InstanceId') {
      expect(page.items.map((item) => item.id), "not the second VPC's instance").not.toContain(otherInstance);
    }
    if (kind === 'GatewayId') {
      expect(page.items.map((item) => item.id), 'not the detached gateway').not.toContain(detached);
    }
  }

  const { studio: none } = await read(second, 'GatewayId');
  expect(none.items, 'the second VPC, internet gateways: no item').toEqual([]);
});
