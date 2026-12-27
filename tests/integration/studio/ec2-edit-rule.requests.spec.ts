import { expect, test, type StudioCode } from './support/request-check';
import type { Ctx } from './support/check';
import { refusalOf, textAt } from './services/ec2/ec2';
import { asked, everyDirect, seeded } from './services/ec2/ec2-requests';
import {
  authorize,
  base,
  beforeEdit,
  inbound,
  prefixFactory,
  controlPeer,
  editParams,
  required,
  snapshot,
  visible,
  type Permission,
  type Replacement,
  type Rules,
} from './services/ec2/rule-edits';

type Case =
  | 'tcp-ports'
  | 'ipv4'
  | 'ipv6'
  | 'description'
  | 'clear'
  | 'group'
  | 'self'
  | 'prefix-own-ipv4'
  | 'prefix-own-ipv6'
  | 'prefix-aws-ipv4'
  | 'prefix-aws-ipv6'
  | 'icmp-zero'
  | 'icmp-code'
  | 'icmp-all'
  | 'all'
  | 'numeric'
  | 'bad-cidr'
  | 'lost-peer'
  | 'lost-rule';

async function edit(ctx: Ctx, studio: StudioCode, scenario: Case) {
  const make = prefixFactory(ctx, ctx.emulatorPort);
  const { prefix, seed, port } = await seeded(ctx, 'edit-' + scenario);
  const group = await seed.group(prefix + '-target', 'Editing a rule');
  const api = await studio.load<Rules>(base + 'group-api.ts');
  let seedRule: Permission = { ...inbound };
  let change: Partial<Replacement> = { description: 'new text' };
  switch (scenario) {
    case 'tcp-ports':
      change = { fromPort: 9000, toPort: 9050 };
      break;
    case 'ipv4':
      change = { peer: { kind: 'ipv4', value: '10.2.3.4/16' } };
      break;
    case 'bad-cidr':
      change = { peer: { kind: 'ipv4', value: 'bad-cidr' } };
      break;
    case 'ipv6':
    case 'description':
    case 'clear':
      seedRule = {
        ...inbound,
        egress: true,
        protocol: 'udp',
        peer: { kind: 'ipv6', value: '2001:db8:1::/64' },
        description: scenario === 'clear' ? 'clear this' : undefined,
      };
      if (scenario === 'ipv6') change = { peer: { kind: 'ipv6', value: '2001:db8:2::/64' }, fromPort: 53, toPort: 54 };
      if (scenario === 'clear') change = { description: '' };
      break;
    case 'group':
    case 'self':
    case 'lost-peer': {
      seedRule.peer = { kind: 'group', value: await seed.group(prefix + '-source', 'Initial source') };
      const value = scenario === 'self' ? group : await seed.group(prefix + '-second', 'Replacement source');
      change = { peer: { kind: 'group', value }, ...(scenario === 'group' ? { fromPort: 443, toPort: 443 } : {}) };
      break;
    }
    case 'prefix-own-ipv4':
    case 'prefix-own-ipv6':
    case 'prefix-aws-ipv4':
    case 'prefix-aws-ipv6': {
      const family = scenario.endsWith('ipv4') ? 'IPv4' : 'IPv6';
      seedRule.peer = {
        kind: 'prefix-list',
        value: await make(prefix + '-start', family === 'IPv4' ? 'IPv6' : 'IPv4'),
      };
      const value = scenario.includes('own')
        ? await make(prefix + '-end', family)
        : required(
            (await everyDirect(ctx, port, 'DescribeManagedPrefixLists', 'prefixListSet')).find(
              (n) => textAt(n, 'ownerId') === 'AWS' && textAt(n, 'addressFamily') === family,
            ),
            'prefixListId',
          );
      change = { peer: { kind: 'prefix-list', value } };
      break;
    }
    case 'icmp-zero':
    case 'icmp-code':
    case 'icmp-all':
      seedRule.protocol = 'icmp';
      seedRule.fromPort = scenario === 'icmp-zero' ? -1 : 3;
      seedRule.toPort = scenario === 'icmp-zero' ? -1 : 1;
      change = { fromPort: scenario === 'icmp-all' ? -1 : 8, toPort: scenario === 'icmp-zero' ? 0 : -1 };
      break;
    case 'all':
    case 'numeric':
      seedRule = { ...inbound, protocol: scenario === 'all' ? '-1' : '47', fromPort: undefined, toPort: undefined };
      break;
    case 'lost-rule':
      break;
  }
  const id = await authorize(ctx, port, group, seedRule);
  const { target, rules } = await beforeEdit(ctx, port, group, id);
  expect(target.peer).toEqual(seedRule.peer);
  expect(target.egress).toBe(seedRule.egress);
  const { protocol, fromPort, toPort, peer, description } = target;
  const replacement: Replacement = {
    protocol,
    fromPort,
    toPort,
    peer,
    ...(description === undefined ? {} : { description }),
    ...change,
  };
  if (scenario === 'lost-peer') await asked(ctx, port, 'DeleteSecurityGroup', { GroupId: replacement.peer.value });
  if (scenario === 'lost-rule')
    await asked(ctx, port, 'RevokeSecurityGroupIngress', { GroupId: group, 'SecurityGroupRuleId.1': id });
  const save = () => api.modifySecurityGroupRule(studio.endpoint, group, id, replacement, studio.signal);
  let expected = rules;
  if (scenario === 'bad-cidr' || scenario === 'lost-peer' || scenario === 'lost-rule') {
    const reason = await refusalOf(ctx, port, 'ModifySecurityGroupRules', editParams(group, id, replacement));
    await expect(save()).rejects.toMatchObject({ failure: { kind: 'other', ...reason } });
    if (scenario === 'lost-rule') expected = rules.filter((r) => r.id !== id);
  } else {
    await save();
    const updated = { ...target, ...change };
    if (scenario === 'ipv4') updated.peer = await controlPeer(ctx, seed, replacement);
    expected = rules.map((r) => (r.id === id ? updated : r));
  }
  const direct = await snapshot(ctx, port, group);
  expect(direct).toEqual(expected);
  const shown = await api.listSecurityGroupRules(studio.endpoint, group, undefined, studio.signal);
  expect(shown.rules.slice().sort((a, b) => a.id.localeCompare(b.id))).toEqual(direct.map(visible));
}

test('studio.ec2-request-rule-edit-tcp-ports', async ({ ctx, studio }) => edit(ctx, studio, 'tcp-ports'));
test('studio.ec2-request-rule-edit-ipv4', async ({ ctx, studio }) => edit(ctx, studio, 'ipv4'));
test('studio.ec2-request-rule-edit-ipv6', async ({ ctx, studio }) => edit(ctx, studio, 'ipv6'));
test('studio.ec2-request-rule-edit-description', async ({ ctx, studio }) => edit(ctx, studio, 'description'));
test('studio.ec2-request-rule-edit-clear', async ({ ctx, studio }) => edit(ctx, studio, 'clear'));
test('studio.ec2-request-rule-edit-group', async ({ ctx, studio }) => edit(ctx, studio, 'group'));
test('studio.ec2-request-rule-edit-self', async ({ ctx, studio }) => edit(ctx, studio, 'self'));
test('studio.ec2-request-rule-edit-prefix-own-ipv4', async ({ ctx, studio }) => edit(ctx, studio, 'prefix-own-ipv4'));
test('studio.ec2-request-rule-edit-prefix-own-ipv6', async ({ ctx, studio }) => edit(ctx, studio, 'prefix-own-ipv6'));
test('studio.ec2-request-rule-edit-prefix-aws-ipv4', async ({ ctx, studio }) => edit(ctx, studio, 'prefix-aws-ipv4'));
test('studio.ec2-request-rule-edit-prefix-aws-ipv6', async ({ ctx, studio }) => edit(ctx, studio, 'prefix-aws-ipv6'));
test('studio.ec2-request-rule-edit-icmp-zero', async ({ ctx, studio }) => edit(ctx, studio, 'icmp-zero'));
test('studio.ec2-request-rule-edit-icmp-code', async ({ ctx, studio }) => edit(ctx, studio, 'icmp-code'));
test('studio.ec2-request-rule-edit-icmp-all', async ({ ctx, studio }) => edit(ctx, studio, 'icmp-all'));
test('studio.ec2-request-rule-edit-all', async ({ ctx, studio }) => edit(ctx, studio, 'all'));
test('studio.ec2-request-rule-edit-numeric', async ({ ctx, studio }) => edit(ctx, studio, 'numeric'));
test('studio.ec2-request-rule-edit-bad-cidr', async ({ ctx, studio }) => edit(ctx, studio, 'bad-cidr'));
test('studio.ec2-request-rule-edit-lost-peer', async ({ ctx, studio }) => edit(ctx, studio, 'lost-peer'));
test('studio.ec2-request-rule-edit-lost-rule', async ({ ctx, studio }) => edit(ctx, studio, 'lost-rule'));
