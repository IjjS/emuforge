import { EnvError, expect, type Ctx } from '../../support/check';
import { items, textAt, type Xml } from './ec2';
import { asked, everyDirect } from './ec2-requests';

export function required(node: Xml | undefined, ...path: string[]): string {
  const value = textAt(node, ...path);
  if (!value) throw new EnvError(`missing ${path.join('.')} in direct EC2 answer`);
  return value;
}

export function tags(node: Xml) {
  return items(node, 'tagSet')
    .map((t) => ({ key: required(t, 'key'), value: textAt(t, 'value') ?? '' }))
    .sort((a, b) => a.key.localeCompare(b.key));
}

export const groupFilter = (id: string) => ({ 'Filter.1.Name': 'group-id', 'Filter.1.Value.1': id });

const fields = {
  ipv4: ['IpRanges', 'CidrIp'],
  ipv6: ['Ipv6Ranges', 'CidrIpv6'],
  group: ['Groups', 'GroupId'],
  'prefix-list': ['PrefixListIds', 'PrefixListId'],
} as const;

export type Peer = { kind: keyof typeof fields; value: string };
export type Permission = {
  protocol: string;
  fromPort?: number;
  toPort?: number;
  egress: boolean;
  peer: Peer;
  description?: string;
};

export const inbound: Permission = {
  protocol: 'tcp',
  fromPort: 8000,
  toPort: 8010,
  egress: false,
  peer: { kind: 'ipv4', value: '10.1.0.0/16' },
  description: 'original range',
};

export async function authorize(ctx: Ctx, port: number, id: string, rule: Permission) {
  const [list, field] = fields[rule.peer.kind];
  const base = 'IpPermissions.1';
  const peer = `${base}.${list}.1`;
  const params: Record<string, string> = {
    GroupId: id,
    [`${base}.IpProtocol`]: rule.protocol,
    [`${peer}.${field}`]: rule.peer.value,
    'TagSpecification.1.ResourceType': 'security-group-rule',
    'TagSpecification.1.Tag.1.Key': 'keep',
    'TagSpecification.1.Tag.1.Value': 'rule tag',
  };
  if (rule.fromPort !== undefined) params[`${base}.FromPort`] = String(rule.fromPort);
  if (rule.toPort !== undefined) params[`${base}.ToPort`] = String(rule.toPort);
  if (rule.description !== undefined) params[`${peer}.Description`] = rule.description;
  const answer = await asked(
    ctx,
    port,
    rule.egress ? 'AuthorizeSecurityGroupEgress' : 'AuthorizeSecurityGroupIngress',
    params,
  );
  return required(items(answer.root, 'securityGroupRuleSet')[0], 'securityGroupRuleId');
}

export function ruleOf(node: Xml) {
  const peers = {
    ipv4: textAt(node, 'cidrIpv4'),
    ipv6: textAt(node, 'cidrIpv6'),
    group: textAt(node, 'referencedGroupInfo', 'groupId'),
    'prefix-list': textAt(node, 'prefixListId'),
  };
  const present = Object.entries(peers).filter(([, v]) => v);
  expect(present).toHaveLength(1);
  const [kind, value] = present[0]!;
  const bound = (key: string) => (textAt(node, key) ? Number(textAt(node, key)) : undefined);
  return {
    id: required(node, 'securityGroupRuleId'),
    egress: required(node, 'isEgress') === 'true',
    protocol: required(node, 'ipProtocol'),
    fromPort: bound('fromPort'),
    toPort: bound('toPort'),
    peer: { kind, value } as Peer,
    description: textAt(node, 'description'),
    tags: tags(node),
  };
}

export async function snapshot(ctx: Ctx, port: number, group: string) {
  const nodes = await everyDirect(ctx, port, 'DescribeSecurityGroupRules', 'securityGroupRuleSet', groupFilter(group));
  return nodes.map(ruleOf).sort((a, b) => a.id.localeCompare(b.id));
}

export async function beforeEdit(ctx: Ctx, port: number, group: string, id: string) {
  const rules = await snapshot(ctx, port, group);
  const target = rules.find((r) => r.id === id);
  if (!target || rules.length < 2 || !target.tags.length) throw new EnvError('expected a tagged rule and a sibling');
  return { rules, target };
}

// Register before owning groups so that no rule still references a list during cleanup.
export function prefixFactory(ctx: Ctx, port: number) {
  const ids: string[] = [];
  ctx.own({
    dispose: async () => {
      for (const PrefixListId of ids) {
        try {
          await asked(ctx, port, 'DeleteManagedPrefixList', { PrefixListId });
        } catch (error) {
          ctx.log(`cleanup ${PrefixListId}: ${String(error)}`);
        }
      }
    },
  });
  return async (PrefixListName: string, AddressFamily: string) => {
    const result = await asked(ctx, port, 'CreateManagedPrefixList', {
      PrefixListName,
      AddressFamily,
      MaxEntries: '1',
    });
    const id = required(result.root, 'prefixList', 'prefixListId');
    ids.push(id);
    return id;
  };
}

export const refusal = {
  failure: { kind: 'other', code: expect.stringMatching(/\S/), message: expect.stringMatching(/\S/) },
};

export type Stored = Permission & { id: string };
export type Replacement = Omit<Permission, 'egress'>;
export interface Rules {
  RULES_PAGE_SIZE: number;
  listSecurityGroupRules(
    endpoint: string,
    group: string,
    token: string | undefined,
    signal: AbortSignal,
  ): Promise<{ rules: Stored[]; nextToken?: string }>;
  modifySecurityGroupRule(
    endpoint: string,
    group: string,
    id: string,
    change: Replacement,
    signal: AbortSignal,
  ): Promise<void>;
}
export const base = 'providers/aws/area/services/ec2/';

export function visible({ tags: _tags, ...rule }: ReturnType<typeof ruleOf>) {
  return rule;
}
