// Request checks of the choices EC2's forms read (issue 740, test-criteria.md, "Request scenarios of EC2"): the
// launch form's images, types, offerings, default VPC, key pairs and instance profiles, and the six functions of the
// three modules of the area that the fields of EC2, ECS, RDS and VPC read (`lib/ec2-network-choices.ts`,
// `lib/ec2-availability-zones.ts`, `components/security-group-choices.ts`). What each gives is compared with what the
// emulator, asked directly in the run, reports.

import { EnvError } from './support/check';
import { expect, test } from './support/request-check';
import { child, groupsDirect, items, textAt } from './services/ec2/ec2';
import {
  asked,
  ec2Api,
  everyDirect,
  everyPage,
  makeProfile,
  Network,
  seeded,
  twoPages,
  zonesDirect,
  type ChoicePage,
} from './services/ec2/ec2-requests';

/** A page of choices as a page of items, for `everyPage` and `twoPages`. */
async function paged<T>(page: Promise<ChoicePage<T>>): Promise<{ items: T[]; next: string | undefined }> {
  const { choices, nextToken } = await page;
  return { items: choices, next: nextToken };
}

/** `Name.1`, `Name.2`, … for `values`. */
function numbered(name: string, values: readonly string[]): Record<string, string> {
  return Object.fromEntries(values.map((value, index) => [`${name}.${String(index + 1)}`, value]));
}

test('studio.ec2-request-launch-choices', async ({ ctx, studio }) => {
  const { port, prefix, seed, world } = await seeded(ctx, 'rqpick');
  const api = await ec2Api(studio);
  const key = await seed.keyPair(`${prefix}-key`);
  const profile = `${prefix}-prof`;
  const profileArn = await makeProfile(ctx, port, profile);

  // Images: with no text, and with a part of the name of an image it gave.
  const imagesDirect = async (ids: readonly string[]) =>
    Object.fromEntries(
      items((await asked(ctx, port, 'DescribeImages', numbered('ImageId', ids))).root, 'imagesSet').map((node) => [
        textAt(node, 'imageId') ?? '',
        { name: textAt(node, 'name') || undefined, architecture: textAt(node, 'architecture') || undefined },
      ]),
    );
  const shown = (choices: readonly { id: string; name?: string; architecture?: string }[]) =>
    Object.fromEntries(choices.map((each) => [each.id, { name: each.name, architecture: each.architecture }]));
  const images = await api.listImageChoices(studio.endpoint, undefined, undefined, studio.signal);
  expect(images.choices.length, 'listImageChoices with no text gives images').toBeGreaterThan(0);
  expect(shown(images.choices), 'the images, as the emulator reports them').toEqual(
    await imagesDirect(images.choices.map((each) => each.id)),
  );
  const named = images.choices.find((each) => (each.name ?? '').length >= 6);
  if (named?.name === undefined) throw new EnvError('listImageChoices gives no image with a name of six characters');
  const part = named.name.slice(1, 6);
  const typed = await api.listImageChoices(studio.endpoint, part, undefined, studio.signal);
  expect(typed.choices.length, `listImageChoices with ${part} gives images`).toBeGreaterThan(0);
  expect(
    typed.choices.filter((each) => !(each.name ?? '').includes(part)),
    'only images whose name holds the text',
  ).toEqual([]);
  expect(shown(typed.choices), 'the images of the text, as the emulator reports them').toEqual(
    await imagesDirect(typed.choices.map((each) => each.id)),
  );

  // Instance types: with no text, with the token it gave when it gives one, and with the name of a type.
  const typesDirect = async (types: readonly string[]) =>
    Object.fromEntries(
      (await everyDirect(ctx, port, 'DescribeInstanceTypes', 'instanceTypeSet', numbered('InstanceType', types))).map(
        (node) => [
          textAt(node, 'instanceType') ?? '',
          {
            vcpus: Number(textAt(node, 'vCpuInfo', 'defaultVCpus')),
            memoryMiB: Number(textAt(node, 'memoryInfo', 'sizeInMiB')),
            architectures: items(child(node, 'processorInfo'), 'supportedArchitectures').map((each) => each.text),
          },
        ],
      ),
    );
  const specs = (choices: readonly { type: string; vcpus?: number; memoryMiB?: number; architectures: string[] }[]) =>
    Object.fromEntries(
      choices.map((each) => [
        each.type,
        { vcpus: each.vcpus, memoryMiB: each.memoryMiB, architectures: each.architectures },
      ]),
    );
  const firstTypes = await api.listInstanceTypeChoices(studio.endpoint, undefined, undefined, studio.signal);
  expect(firstTypes.choices.length, 'listInstanceTypeChoices with no text gives types').toBeGreaterThan(0);
  const types = [...firstTypes.choices];
  if (firstTypes.nextToken !== undefined) {
    const more = await api.listInstanceTypeChoices(studio.endpoint, undefined, firstTypes.nextToken, studio.signal);
    types.push(...more.choices);
  }
  expect(new Set(types.map((each) => each.type)).size, 'no type is given twice').toBe(types.length);
  expect(specs(types), 'the types with the specifications the emulator reports').toEqual(
    await typesDirect(types.map((each) => each.type)),
  );
  const one = types[0]!.type;
  const byName = await api.listInstanceTypeChoices(studio.endpoint, one, undefined, studio.signal);
  expect(specs(byName.choices.filter((each) => each.type === one)), `listInstanceTypeChoices with ${one}`).toEqual(
    await typesDirect([one]),
  );

  // The offerings of a zone the emulator lists.
  const zone = (await zonesDirect(ctx, port))[0]?.name;
  if (zone === undefined) throw new EnvError('the emulator lists no Availability Zone');
  const offered = await everyDirect(ctx, port, 'DescribeInstanceTypeOfferings', 'instanceTypeOfferingSet', {
    LocationType: 'availability-zone',
    'Filter.1.Name': 'location',
    'Filter.1.Value.1': zone,
  });
  expect(
    [...(await api.listInstanceTypeOfferings(studio.endpoint, zone, studio.signal))].sort(),
    `listInstanceTypeOfferings of ${zone}`,
  ).toEqual([...new Set(offered.map((node) => textAt(node, 'instanceType') ?? ''))].sort());

  // The default VPC.
  const defaultVpc = await api.getDefaultVpc(studio.endpoint, studio.signal);
  expect(
    { id: defaultVpc?.id, isDefault: defaultVpc?.isDefault },
    'getDefaultVpc gives the VPC the emulator reports as the default',
  ).toEqual({ id: world.defaultVpc, isDefault: true });

  // The key pair and the instance profile of the Given.
  expect(
    (await api.listKeyPairChoices(studio.endpoint, studio.signal)).map((each) => each.name),
    'listKeyPairChoices holds the key pair',
  ).toContain(key);
  const source = api.instanceProfileChoices(studio.endpoint);
  const profiles = await everyPage((marker) =>
    source
      .read(studio.endpoint, undefined, marker, studio.signal)
      .then((page) => ({ items: page.items, next: page.next })),
  );
  expect(
    profiles.filter((each) => each.name === profile).map((each) => each.arn),
    'the instance profile choices hold the profile with the ARN the emulator reports',
  ).toEqual([profileArn]);
});

test('studio.ec2-request-area-network-choices', async ({ ctx, studio }) => {
  test.setTimeout(300_000);
  const network = new Network(ctx, ctx.emulatorPort);
  const { port, prefix, seed, world } = await seeded(ctx, 'rqarea');
  const api = await ec2Api(studio);

  // 51 VPCs; in the first, 51 subnets and 51 security groups, two of them named with a text of the check's.
  const blocks = Array.from({ length: 51 }, (_, index) => `10.${String(100 + index)}.0.0/16`);
  const vpcs: string[] = [];
  for (const [index, block] of blocks.entries()) vpcs.push(await network.vpc(block, `${prefix}-v${String(index)}`));
  const vpc = vpcs[0]!;
  const subnets: string[] = [];
  for (let index = 0; index < 51; index++) subnets.push(await network.subnet(vpc, `10.100.${String(index)}.0/24`));
  const picked = [
    await seed.group(`${prefix}-pick-a`, 'picked', vpc),
    await seed.group(`${prefix}-pick-b`, 'picked', vpc),
  ];
  const groups = [...picked];
  for (let index = 0; index < 49; index++) groups.push(await seed.group(`${prefix}-g${String(index)}`, 'filler', vpc));
  const elsewhere = await seed.group(`${prefix}-else`, 'in the default VPC');

  // VPCs (A1).
  const vpcChoices = await everyPage((token) => paged(api.listVpcChoices(studio.endpoint, token, studio.signal)));
  const firstVpcs = await api.listVpcChoices(studio.endpoint, undefined, studio.signal);
  expect(firstVpcs.choices.length, 'the first page of listVpcChoices holds a page').toBe(api.CHOICES_PAGE_SIZE);
  expect(firstVpcs.nextToken, 'the first page of listVpcChoices gives a token').toBeTruthy();
  for (const [index, id] of vpcs.entries()) {
    expect(
      vpcChoices.filter((each) => each.id === id).map(({ cidr, name, isDefault }) => ({ cidr, name, isDefault })),
      `listVpcChoices holds ${id} once, with its block and name, not as the default`,
    ).toEqual([{ cidr: blocks[index], name: `${prefix}-v${String(index)}`, isDefault: false }]);
  }
  expect(
    vpcChoices.filter((each) => each.isDefault).map((each) => each.id),
    'the VPC the emulator reports as the default is the one marked default',
  ).toEqual([world.defaultVpc]);

  // Subnets.
  const subnetsDirect = Object.fromEntries(
    (
      await everyDirect(ctx, port, 'DescribeSubnets', 'subnetSet', {
        'Filter.1.Name': 'vpc-id',
        'Filter.1.Value.1': vpc,
      })
    ).map((node) => [
      textAt(node, 'subnetId') ?? '',
      { zone: textAt(node, 'availabilityZone'), cidr: textAt(node, 'cidrBlock') },
    ]),
  );
  const subnetChoices = await twoPages('listSubnetChoices of the VPC', api.CHOICES_PAGE_SIZE, (token) =>
    paged(api.listSubnetChoices(studio.endpoint, token, studio.signal, vpc)),
  );
  expect(
    Object.fromEntries(subnetChoices.map((each) => [each.id, { zone: each.zone, cidr: each.cidr }])),
    'the subnets of the VPC with the zone and block the emulator reports',
  ).toEqual(subnetsDirect);
  expect(Object.keys(subnetsDirect).sort(), 'the emulator holds the 51 subnets of the Given').toEqual(
    [...subnets].sort(),
  );
  const everySubnet = (
    await everyPage((token) => paged(api.listSubnetChoices(studio.endpoint, token, studio.signal)))
  ).map((each) => each.id);
  expect(everySubnet, 'with no VPC: a subnet of that VPC').toContain(subnets[0]);
  expect(everySubnet, 'with no VPC: a subnet of the default VPC').toContain(Object.values(world.subnet)[0]);

  // Security groups.
  const groupsOfVpc = (await groupsDirect(ctx, port, { 'vpc-id': vpc })).map((each) => each.id).sort();
  const firstGroups = await api.listSecurityGroupChoices(studio.endpoint, { vpcId: vpc }, undefined, studio.signal);
  expect(firstGroups.choices.length, 'the first page of the groups of the VPC holds a page').toBe(
    api.SECURITY_GROUPS_PAGE_SIZE,
  );
  expect(firstGroups.nextToken, 'and gives a token').toBeTruthy();
  const restGroups = await api.listSecurityGroupChoices(
    studio.endpoint,
    { vpcId: vpc },
    firstGroups.nextToken,
    studio.signal,
  );
  expect(restGroups.nextToken, 'the second page gives no token').toBeUndefined();
  expect(
    [...firstGroups.choices, ...restGroups.choices].map((each) => each.id).sort(),
    'the two pages hold the groups the emulator reports for the VPC, once each',
  ).toEqual(groupsOfVpc);
  for (const id of groups) expect(groupsOfVpc, `the emulator holds ${id} in the VPC`).toContain(id);
  const byText = await api.listSecurityGroupChoices(
    studio.endpoint,
    { vpcId: vpc, name: `${prefix}-pick` },
    undefined,
    studio.signal,
  );
  expect(byText.choices.map((each) => each.id).sort(), 'with the VPC and the text as name: the two').toEqual(
    [...picked].sort(),
  );
  const everyGroup = await everyPage((token) =>
    paged(api.listSecurityGroupChoices(studio.endpoint, {}, token, studio.signal)),
  );
  expect(
    everyGroup.filter((each) => each.id === elsewhere).map((each) => each.vpcId),
    'with no VPC: a group of another VPC too',
  ).toEqual([world.defaultVpc]);

  // By ID.
  const three = [groups[0]!, groups[10]!, elsewhere];
  const reported = await groupsDirect(ctx, port, { 'group-id': three });
  expect(
    (await api.readSecurityGroupsById(studio.endpoint, three, studio.signal))
      .map((each) => ({ id: each.id, name: each.name, vpcId: each.vpcId }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    'readSecurityGroupsById with three IDs: those three, as the emulator reports them',
  ).toEqual(
    reported
      .map((each) => ({ id: each.id, name: each.name, vpcId: each.vpcId }))
      .sort((a, b) => a.id.localeCompare(b.id)),
  );
  expect(reported.length, 'the emulator reports the three').toBe(3);
  const sent = studio.requests.length;
  expect(await api.readSecurityGroupsById(studio.endpoint, [], studio.signal), 'with no ID: none').toEqual([]);
  expect(studio.requests.length, 'with no ID nothing is asked').toBe(sent);

  // Availability Zones.
  const zones = await zonesDirect(ctx, port);
  expect(
    [...(await api.listAvailabilityZones(studio.endpoint, studio.signal))].sort(),
    'listAvailabilityZones',
  ).toEqual(zones.map((each) => each.name).sort());
  expect(
    Object.fromEntries(
      (await api.listAvailabilityZoneDetails(studio.endpoint, studio.signal)).map((each) => [each.name, each.id]),
    ),
    'listAvailabilityZoneDetails: each with the zone ID the emulator reports',
  ).toEqual(Object.fromEntries(zones.map((each) => [each.name, each.id])));
});
