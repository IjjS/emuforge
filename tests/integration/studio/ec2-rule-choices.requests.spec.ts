import { expect, ownEmulatorStudio, test, type StudioCode } from './support/request-check';
import { checkPrefix } from './support/service-screens';
import type { Ctx } from './support/check';
import { items, textAt, type Xml } from './services/ec2/ec2';
import { asked, Network, seeded, type ChoicePage, type GroupChoice } from './services/ec2/ec2-requests';
import {
  authorize,
  base,
  groupFilter,
  inbound,
  prefixFactory,
  required,
  ruleOf,
  visible,
  type Rules,
} from './services/ec2/rule-edits';

async function compare<T extends { id: string }>(
  ctx: Ctx,
  next: boolean,
  size: number,
  operation: string,
  set: string,
  filters: Record<string, string>,
  map: (node: Xml) => T,
  read: (token?: string) => Promise<ChoicePage<T>>,
) {
  const direct = async (token?: string) => {
    const { root } = await asked(ctx, ctx.emulatorPort, operation, {
      ...filters,
      MaxResults: String(size),
      ...(token ? { NextToken: token } : {}),
    });
    return { choices: items(root, set).map(map), nextToken: textAt(root, 'nextToken') || undefined };
  };
  const sorted = (choices: T[]) => choices.slice().sort((a, b) => a.id.localeCompare(b.id));
  const first = await direct();
  const initial = await read();
  let actual = initial,
    want = first;
  if (next) {
    expect(first.nextToken).toBeTruthy();
    expect(initial.nextToken).toBeTruthy();
    want = await direct(first.nextToken);
    actual = await read(initial.nextToken);
    const previous = new Set(first.choices.map((c) => c.id));
    expect(want.choices.some((c) => previous.has(c.id))).toBe(false);
  }
  expect(want.choices.length).toBeGreaterThan(0);
  expect(sorted(actual.choices)).toEqual(sorted(want.choices));
  expect(Boolean(actual.nextToken)).toBe(Boolean(want.nextToken));
  return want;
}

async function groups(ctx: Ctx, studio: StudioCode, next: boolean) {
  const network = new Network(ctx, ctx.emulatorPort);
  const { seed, prefix } = await seeded(ctx, next ? 'peer-next' : 'peer-first');
  const api = await studio.load<{
    SECURITY_GROUPS_PAGE_SIZE: number;
    listSecurityGroupChoices(
      e: string,
      filters: { vpcId: string },
      token: string | undefined,
      s: AbortSignal,
    ): Promise<ChoicePage<GroupChoice>>;
  }>('providers/aws/area/components/security-group-choices.ts');
  const vpcId = await network.vpc('10.33.0.0/16', prefix + '-vpc');
  const other = await network.vpc('10.34.0.0/16', prefix + '-other');
  await seed.group(prefix + '-elsewhere', 'Another VPC', other);
  const self = await seed.group(prefix + '-self', 'Editing this group', vpcId);
  const size = api.SECURITY_GROUPS_PAGE_SIZE;
  for (let i = 0; i < (next ? size + 1 : 1); i++) await seed.group(prefix + '-' + i, 'Peer ' + i, vpcId);
  const page = await compare(
    ctx,
    next,
    size,
    'DescribeSecurityGroups',
    'securityGroupInfo',
    { 'Filter.1.Name': 'vpc-id', 'Filter.1.Value.1': vpcId },
    (n) => ({
      id: required(n, 'groupId'),
      name: required(n, 'groupName'),
      description: required(n, 'groupDescription'),
      vpcId: required(n, 'vpcId'),
    }),
    (token) => api.listSecurityGroupChoices(studio.endpoint, { vpcId }, token, studio.signal),
  );
  if (!next) expect(page.choices.map((c) => c.id)).toContain(self);
}

async function prefixes(ctx: Ctx, studio: StudioCode, dedicatedPort?: number) {
  const port = dedicatedPort ?? ctx.emulatorPort;
  const make = prefixFactory(ctx, port);
  const prefix = dedicatedPort === undefined ? (await seeded(ctx, 'prefix-first')).prefix : checkPrefix(ctx, 'prefix-next');
  const { CHOICES_PAGE_SIZE: size } = await studio.load<{ CHOICES_PAGE_SIZE: number }>(
    'providers/aws/area/lib/ec2-network-choices.ts',
  );
  type List = { id: string; name?: string; family?: string; owner?: string };
  const api = await studio.load<{
    listManagedPrefixListChoices(e: string, token: string | undefined, s: AbortSignal): Promise<ChoicePage<List>>;
  }>(base + 'rule-choices-api.ts');
  const ids: string[] = [];
  for (let i = 0; i <= size; i++) ids.push(await make(prefix + '-' + i, i % 2 ? 'IPv4' : 'IPv6'));
  const choice = (n: Xml): List => ({
    id: required(n, 'prefixListId'),
    name: textAt(n, 'prefixListName') || undefined,
    family: textAt(n, 'addressFamily') || undefined,
    owner: textAt(n, 'ownerId') || undefined,
  });
  const read = (token?: string) => api.listManagedPrefixListChoices(studio.endpoint, token, studio.signal);
  if (dedicatedPort === undefined) {
    const page = await compare(ctx, false, size, 'DescribeManagedPrefixLists', 'prefixListSet', {}, choice, read);
    expect(page.nextToken).toBeTruthy();
    return;
  }

  const seen = new Set<string>();
  let token: string | undefined;
  do {
    const { root } = await asked(ctx, port, 'DescribeManagedPrefixLists', {
      MaxResults: String(size),
      ...(token ? { NextToken: token } : {}),
    });
    const page = await read(token);
    expect(page.choices).toEqual(items(root, 'prefixListSet').map(choice));
    expect(page.nextToken).toBe(textAt(root, 'nextToken') || undefined);
    if (token === undefined) expect(page.nextToken).toBeTruthy();
    for (const { id } of page.choices) {
      expect(seen.has(id), id).toBe(false);
      seen.add(id);
    }
    token = page.nextToken;
  } while (token);
  for (const id of ids) expect(seen.has(id), id).toBe(true);
}

async function rules(ctx: Ctx, studio: StudioCode, next: boolean) {
  const make = prefixFactory(ctx, ctx.emulatorPort);
  const { prefix, seed, port } = await seeded(ctx, next ? 'rules-next' : 'rules-first');
  const group = await seed.group(prefix + '-group', 'Paged rules');
  const peer = { kind: 'prefix-list' as const, value: await make(prefix + '-list', 'IPv4') };
  const api = await studio.load<Rules>(base + 'group-api.ts');
  const size = api.RULES_PAGE_SIZE;
  for (let i = 0; i < size + 3; i++) {
    await authorize(ctx, port, group, {
      ...inbound,
      egress: i % 2 === 1,
      peer,
      fromPort: 0,
      toPort: i,
      description: i % 2 ? 'range ' + i : undefined,
    });
  }
  const page = await compare(
    ctx,
    next,
    size,
    'DescribeSecurityGroupRules',
    'securityGroupRuleSet',
    groupFilter(group),
    (n) => visible(ruleOf(n)),
    async (token) => {
      const result = await api.listSecurityGroupRules(studio.endpoint, group, token, studio.signal);
      return { choices: result.rules, nextToken: result.nextToken };
    },
  );
  expect(page.choices.some((r) => r.peer.kind === 'prefix-list' && r.fromPort === 0)).toBe(true);
  if (!next) expect(page.nextToken).toBeTruthy();
}

test('studio.ec2-request-rule-peer-groups', async ({ ctx, studio }) => {
  test.setTimeout(300_000);
  await groups(ctx, studio, false);
});
test('studio.ec2-request-rule-prefix-first', async ({ ctx, studio }) => {
  test.setTimeout(300_000);
  await prefixes(ctx, studio);
});
test('studio.ec2-request-rule-read-first', async ({ ctx, studio }) => {
  test.setTimeout(300_000);
  await rules(ctx, studio, false);
});
test('studio.ec2-request-rule-prefix-next', async ({ ctx }) => {
  test.setTimeout(300_000);
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await prefixes(ctx, studio, emulatorPort);
});
test('studio.ec2-request-rule-read-next', async ({ ctx, studio }) => {
  test.setTimeout(300_000);
  await rules(ctx, studio, true);
});
test('studio.ec2-request-rule-peer-groups-next', async ({ ctx, studio }) => {
  test.setTimeout(300_000);
  await groups(ctx, studio, true);
});
