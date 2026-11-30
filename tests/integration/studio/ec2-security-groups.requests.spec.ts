// Request checks of EC2's security groups and their rules (issue 740, test-criteria.md, "Request scenarios of EC2"):
// the request functions the group screens call, each with the input its caller gives it, and the emulator asked
// directly what it holds. The page size is Studio's own, read from its module.

import { expect, test } from './support/request-check';
import { groupDirect, groupsDirect, rulesDirect } from './services/ec2/ec2';
import {
  ec2Api,
  Network,
  seeded,
  tagsDirect,
  pagesFromAFullFirst,
  type NewRule,
  type StudioRule,
} from './services/ec2/ec2-requests';

test('studio.ec2-request-security-groups', async ({ ctx, studio }) => {
  test.setTimeout(300_000);
  const network = new Network(ctx, ctx.emulatorPort);
  const { port, prefix, seed, world } = await seeded(ctx, 'rqgroups');
  const api = await ec2Api(studio);
  const vpc = await network.vpc('10.84.0.0/16', `${prefix}-vpc`);
  // 51 groups named with the prefix, two of them differing only by spaces.
  const names = [
    `${prefix}-s a`,
    `${prefix}-s  a`,
    ...Array.from({ length: 49 }, (_, index) => `${prefix}-g${String(index)}`),
  ];
  const made: Record<string, string> = {};
  for (const name of names) made[await seed.group(name, `described ${name}`, vpc)] = name;

  // A full first page and a token, then the rest.
  const listed = await pagesFromAFullFirst(
    'listSecurityGroups with the prefix',
    api.GROUPS_PAGE_SIZE,
    async (token) => {
      const page = await api.listSecurityGroups(studio.endpoint, prefix, token, studio.signal);
      return { items: page.groups, next: page.nextToken };
    },
  );
  expect(
    Object.fromEntries(listed.map((each) => [each.id, each.name])),
    'the 51 IDs once each, each name as the emulator holds it',
  ).toEqual(
    Object.fromEntries(
      (await groupsDirect(ctx, port, { 'vpc-id': vpc })).flatMap((each) =>
        each.id in made ? [[each.id, each.name]] : [],
      ),
    ),
  );
  expect(Object.fromEntries(listed.map((each) => [each.id, each.name])), 'the names of the Given').toEqual(made);

  // One of them.
  const one = Object.keys(made)[0]!;
  const direct = await groupDirect(ctx, port, one);
  const read = await api.getSecurityGroup(studio.endpoint, one, studio.signal);
  if (!read.found) throw new Error(`getSecurityGroup of ${one}: not found`);
  expect(
    { name: read.group.name, description: read.group.description, vpcId: read.group.vpcId },
    'getSecurityGroup, as the emulator reports the group',
  ).toEqual({ name: direct?.name, description: direct?.description, vpcId: direct?.vpcId });
  expect(read.group.vpcId, 'the VPC of the Given').toBe(vpc);

  // Created through Studio: in the default VPC, and in the VPC with a tag.
  const plain = await api.createSecurityGroup(
    studio.endpoint,
    { name: `${prefix}-new`, description: 'made by the check' },
    studio.signal,
  );
  expect(await groupDirect(ctx, port, plain), 'the group made with a name and a description, directly').toMatchObject({
    name: `${prefix}-new`,
    description: 'made by the check',
    vpcId: world.defaultVpc,
  });
  const tagged = await api.createSecurityGroup(
    studio.endpoint,
    { name: `${prefix}-new-in`, description: 'in the VPC', vpcId: vpc, tags: [{ key: 'Team', value: 'checks' }] },
    studio.signal,
  );
  expect(await groupDirect(ctx, port, tagged), 'the group made with the VPC, directly').toMatchObject({
    name: `${prefix}-new-in`,
    vpcId: vpc,
  });
  expect(
    await tagsDirect(ctx, port, 'DescribeSecurityGroups', 'securityGroupInfo', { 'GroupId.1': tagged }),
    'its tag, directly',
  ).toEqual({ Team: 'checks' });

  // Deleted (M7).
  await api.deleteSecurityGroup(studio.endpoint, plain, studio.signal);
  expect(
    await api.getSecurityGroup(studio.endpoint, plain, studio.signal),
    'getSecurityGroup of the deleted group',
  ).toEqual({
    found: false,
  });
  expect(
    (await groupsDirect(ctx, port, { 'vpc-id': world.defaultVpc })).map((each) => each.id),
    'the emulator holds no group of the ID in its VPC',
  ).not.toContain(plain);
});

test('studio.ec2-request-security-group-rules', async ({ ctx, studio }) => {
  const { port, prefix, seed } = await seeded(ctx, 'rqrules');
  const api = await ec2Api(studio);
  const first = await seed.group(`${prefix}-one`, 'the first');
  const second = await seed.group(`${prefix}-two`, 'the second');
  await seed.ingress(second, { protocol: 'tcp', from: 22, to: 22, cidr4: '10.9.0.0/16' });
  await seed.ingress(second, { protocol: 'tcp', from: 80, to: 80, cidr4: '10.9.0.0/16' });
  await seed.ingress(second, { protocol: 'udp', from: 53, to: 53, cidr4: '10.9.0.0/16' });

  // Three rules added to the first.
  const web: NewRule = {
    egress: false,
    protocol: 'tcp',
    fromPort: 443,
    toPort: 443,
    peer: { kind: 'ipv4', value: '10.1.0.0/16' },
    description: 'web',
    tags: [{ key: 'Team', value: 'checks' }],
  };
  const range: NewRule = {
    egress: false,
    protocol: 'udp',
    fromPort: 1000,
    toPort: 2000,
    peer: { kind: 'ipv6', value: '2001:db8::/32' },
  };
  const out: NewRule = { egress: true, protocol: 'all', peer: { kind: 'group', value: second } };
  for (const rule of [web, range, out]) await api.addSecurityGroupRule(studio.endpoint, first, rule, studio.signal);
  const direct = await rulesDirect(ctx, port, first);
  const webDirect = direct.find((each) => !each.egress && each.cidr4 === '10.1.0.0/16');
  const rangeDirect = direct.find((each) => !each.egress && each.cidr6 === '2001:db8::/32');
  const outDirect = direct.find((each) => each.egress && each.group === second);
  expect(
    [webDirect, rangeDirect].map((each) => each && [each.protocol, each.from, each.to, each.description]),
    'the two inbound rules, directly',
  ).toEqual([
    ['tcp', '443', '443', 'web'],
    ['udp', '1000', '2000', undefined],
  ]);
  expect(outDirect?.description, 'the outbound rule, directly: no description').toBeUndefined();
  expect(outDirect, 'the outbound rule to the second group, directly').toBeDefined();
  expect(
    await tagsDirect(ctx, port, 'DescribeSecurityGroupRules', 'securityGroupRuleSet', {
      'SecurityGroupRuleId.1': webDirect?.id ?? '',
    }),
    'the tag of the first rule, directly',
  ).toEqual({ Team: 'checks' });

  // Read as the page reads them (M6, M8).
  const page = await api.listSecurityGroupRules(studio.endpoint, first, undefined, studio.signal);
  const byId = (id: string | undefined): StudioRule | undefined => page.rules.find((each) => each.id === id);
  expect(byId(outDirect?.id)?.protocol, "the outbound rule's protocol as the emulator reports it").toBe(
    outDirect?.protocol,
  );
  const said = (rule: StudioRule | undefined) =>
    rule && {
      egress: rule.egress,
      peer: rule.peer,
      description: rule.description,
      protocol: api.protocolText(rule.protocol),
      ports: api.portRangeText(rule),
    };
  expect(
    [said(byId(webDirect?.id)), said(byId(rangeDirect?.id)), said(byId(outDirect?.id))],
    'listSecurityGroupRules of the first: directions, peers, descriptions and the texts of each rule',
  ).toEqual([
    { egress: false, peer: web.peer, description: 'web', protocol: 'TCP', ports: '443' },
    { egress: false, peer: range.peer, description: undefined, protocol: 'UDP', ports: '1000 - 2000' },
    { egress: true, peer: out.peer, description: undefined, protocol: 'All', ports: 'All' },
  ]);

  // The second group's rules.
  const others = await api.listSecurityGroupRules(studio.endpoint, second, undefined, studio.signal);
  const othersDirect = await rulesDirect(ctx, port, second);
  expect(others.nextToken, 'listSecurityGroupRules of the second gives no token').toBeUndefined();
  expect(
    others.rules.map((each) => [each.id, each.egress]).sort(),
    'the rules the emulator reports for the second, once each',
  ).toEqual(othersDirect.map((each) => [each.id, each.egress]).sort());
  expect(others.rules.filter((each) => !each.egress).length, 'its three inbound rules').toBe(3);

  // Deleted: an inbound and the outbound rule of the first.
  await api.deleteSecurityGroupRule(studio.endpoint, first, { id: webDirect!.id, egress: false }, studio.signal);
  await api.deleteSecurityGroupRule(studio.endpoint, first, { id: outDirect!.id, egress: true }, studio.signal);
  const left = (await rulesDirect(ctx, port, first)).map((each) => each.id);
  expect(left, 'the emulator reports neither rule').not.toContain(webDirect!.id);
  expect(left, 'the emulator reports neither rule').not.toContain(outDirect!.id);
  expect(left, 'the rule not deleted stays').toContain(rangeDirect!.id);
});
