import {
  DescribeLogGroupsCommand,
  DescribeResourcePoliciesCommand,
  PutResourcePolicyCommand,
  type ResourcePolicy,
} from '@aws-sdk/client-cloudwatch-logs';

import { sendLogs } from '../../lib/cloudwatch-logs-client';
import { sendLogsPolicyWrite } from './clients';
import type { TargetAccessIdentity } from './target-access-identity';

interface GroupPolicyUpdate {
  policyName: string;
  revisionId: string;
}

export type LogsPolicies = {
  kind: 'logs';
  policy: string | undefined;
  otherPolicies: string[];
  update: GroupPolicyUpdate | null | undefined;
};

function plainArn(arn: string): string {
  return arn.replace(/:\*$/, '');
}

type GroupRead = 'found' | 'destination-missing' | 'unknown';

async function readGroup(
  endpoint: string,
  { name, arn }: TargetAccessIdentity,
  signal: AbortSignal,
): Promise<GroupRead> {
  const seenTokens = new Set<string>();
  let nextToken: string | undefined;
  let incomplete = false;
  do {
    const page = await sendLogs(
      endpoint,
      'DescribeLogGroups',
      (client, abortSignal) =>
        client.send(new DescribeLogGroupsCommand({ logGroupNamePrefix: name, nextToken }), { abortSignal }),
      signal,
    );
    const group = page.logGroups?.find(({ logGroupName }) => logGroupName === name);
    if (group !== undefined) {
      const arns = [group.logGroupArn, group.arn].filter((value) => value !== undefined);
      return arns.length > 0 && arns.every((value) => plainArn(value) === arn) ? 'found' : 'unknown';
    }
    incomplete ||= page.logGroups === undefined || page.logGroups.some(({ logGroupName }) => !logGroupName);
    nextToken = page.nextToken;
    if (nextToken !== undefined) {
      if (nextToken === '' || seenTokens.has(nextToken)) return 'unknown';
      seenTokens.add(nextToken);
    }
  } while (nextToken !== undefined);
  return incomplete ? 'unknown' : 'destination-missing';
}

async function listPolicies(
  endpoint: string,
  policyScope: 'ACCOUNT' | 'RESOURCE',
  resourceArn: string | undefined,
  signal: AbortSignal,
): Promise<{ policies: ResourcePolicy[]; complete: boolean }> {
  const policies: ResourcePolicy[] = [];
  const seenTokens = new Set<string>();
  let nextToken: string | undefined;
  let complete = true;
  do {
    const page = await sendLogs(
      endpoint,
      'DescribeResourcePolicies',
      (client, abortSignal) =>
        client.send(new DescribeResourcePoliciesCommand({ policyScope, resourceArn, nextToken }), { abortSignal }),
      signal,
    );
    complete &&= page.resourcePolicies !== undefined;
    policies.push(...(page.resourcePolicies ?? []));
    nextToken = page.nextToken;
    if (nextToken !== undefined) {
      if (nextToken === '' || seenTokens.has(nextToken)) return { policies, complete: false };
      seenTokens.add(nextToken);
    }
  } while (nextToken !== undefined);
  return { policies, complete };
}

function groupUpdate(policy: ResourcePolicy | undefined): GroupPolicyUpdate | null | undefined {
  if (policy === undefined) return undefined;
  const { policyName, revisionId } = policy;
  return policyName && revisionId ? { policyName, revisionId } : null;
}

export async function readLogsPolicies(
  endpoint: string,
  identity: TargetAccessIdentity,
  signal: AbortSignal,
): Promise<LogsPolicies | { kind: 'destination-missing' } | { kind: 'unknown' }> {
  const group = await readGroup(endpoint, identity, signal);
  if (group !== 'found') return { kind: group };

  const account = await listPolicies(endpoint, 'ACCOUNT', undefined, signal);
  const resource = await listPolicies(endpoint, 'RESOURCE', identity.arn, signal);
  const otherPolicies = account.policies.map(({ policyScope, resourceArn, policyDocument }) =>
    (policyScope === undefined || policyScope === 'ACCOUNT') && resourceArn === undefined ? (policyDocument ?? '') : '',
  );
  const [groupPolicy] = resource.policies.filter(
    ({ policyScope, resourceArn }) =>
      (policyScope === undefined || policyScope === 'RESOURCE') &&
      resourceArn !== undefined &&
      plainArn(resourceArn) === identity.arn,
  );
  // A missing document in a returned policy, or an incomplete list, is an unreadable policy rather than an empty one.
  if (
    !account.complete ||
    !resource.complete ||
    resource.policies.length > 1 ||
    (resource.policies.length === 1 && groupPolicy === undefined)
  ) {
    otherPolicies.push('');
  }

  return {
    kind: 'logs',
    policy: groupPolicy === undefined ? undefined : (groupPolicy.policyDocument ?? ''),
    otherPolicies,
    update: groupUpdate(groupPolicy),
  };
}

export function writeLogsPolicy(
  endpoint: string,
  resourceArn: string,
  document: string,
  update: GroupPolicyUpdate | undefined,
  signal: AbortSignal,
) {
  return sendLogsPolicyWrite(
    endpoint,
    'PutResourcePolicy',
    (client, abortSignal) =>
      client.send(
        new PutResourcePolicyCommand({
          resourceArn,
          policyName: update?.policyName ?? `EmuForgeEventBridge-${crypto.randomUUID()}`,
          policyDocument: document,
          ...(update !== undefined && { expectedRevisionId: update.revisionId }),
        }),
        { abortSignal },
      ),
    signal,
  );
}
