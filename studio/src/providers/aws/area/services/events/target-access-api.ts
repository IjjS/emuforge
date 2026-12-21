import { RequestError, type RequestFailure } from '../../../../../lib/aws/request';
import { getRule, listRuleTargets } from './rule-api';
import { readDestinationPolicy, serviceRefusedWith } from './target-access-destination';
import { classifyTargetAccess } from './target-access-identity';
import { prepareTargetGrant, readTargetPolicy, targetGrantScope } from './target-access-policy';

export interface SavedTargetAccess {
  bus: string;
  ruleName: string;
  ruleArn: string;
  targetId: string;
  targetArn: string;
}

type PermissionNeeded = { kind: 'missing'; grant: ReturnType<typeof targetGrantScope> };
type OtherAccess = {
  kind: 'allowed' | 'denied' | 'unknown' | 'destination-missing' | 'unsupported' | 'changed';
};

export type TargetAccess = PermissionNeeded | OtherAccess;

export type TargetAccessGrantResult =
  | OtherAccess
  | { kind: 'confirmed' }
  | { kind: 'refused'; failure: RequestFailure }
  | ({ kind: 'unconfirmed' } & ({ access: TargetAccess } | { failure: RequestFailure }));

type Inspection = { access: OtherAccess } | { access: PermissionNeeded; write: () => Promise<unknown> };

async function inspect(
  endpoint: string,
  { bus, ruleName, ruleArn, targetId, targetArn }: SavedTargetAccess,
  signal: AbortSignal,
): Promise<Inspection> {
  const rule = await getRule(endpoint, bus, ruleName, signal);
  if (rule.kind !== 'found' || rule.rule.Arn !== ruleArn) return { access: { kind: 'changed' } };

  try {
    const targets = await listRuleTargets(endpoint, bus, ruleName, signal);
    const saved = targets.filter(({ Id }) => Id === targetId);
    if (saved.length !== 1 || saved[0]?.Arn !== targetArn) return { access: { kind: 'changed' } };
  } catch (error) {
    if (serviceRefusedWith(error, 'ResourceNotFoundException')) return { access: { kind: 'changed' } };
    throw error;
  }

  const identity = classifyTargetAccess(ruleArn, targetArn);
  if (identity === undefined) return { access: { kind: 'unsupported' } };
  if (identity.eventBusName !== bus || identity.ruleName !== ruleName) return { access: { kind: 'changed' } };

  const destination = await readDestinationPolicy(endpoint, identity, signal);
  if (destination.kind === 'destination-missing' || destination.kind === 'unknown') {
    return { access: destination };
  }
  const otherPolicies = destination.kind === 'document' ? destination.otherPolicies : undefined;
  const verdict = readTargetPolicy(identity, [destination.policy, ...(otherPolicies ?? [])]);
  if (verdict !== 'missing') return { access: { kind: verdict } };

  const grant = prepareTargetGrant(identity, destination.policy, otherPolicies);
  const access = { kind: 'missing', grant: targetGrantScope(identity) } as const;
  if (destination.kind === 'document' && grant?.kind === 'policy') {
    return { access, write: () => destination.write(grant.document) };
  }
  if (destination.kind === 'lambda' && grant?.kind === 'lambda') {
    return { access, write: () => destination.write(grant) };
  }
  return { access: { kind: 'unknown' } };
}

export async function readTargetAccess(
  endpoint: string,
  target: SavedTargetAccess,
  signal: AbortSignal,
): Promise<TargetAccess> {
  return (await inspect(endpoint, target, signal)).access;
}

export async function allowTargetAccess(
  endpoint: string,
  target: SavedTargetAccess,
  signal: AbortSignal,
): Promise<TargetAccessGrantResult> {
  const current = await inspect(endpoint, target, signal);
  if (!('write' in current)) return current.access;

  try {
    await current.write();
  } catch (error) {
    if (error instanceof RequestError) return { kind: 'refused', failure: error.failure };
    throw error;
  }

  try {
    const access = await readTargetAccess(endpoint, target, signal);
    return access.kind === 'allowed' ? { kind: 'confirmed' } : { kind: 'unconfirmed', access };
  } catch (error) {
    if (error instanceof RequestError) return { kind: 'unconfirmed', failure: error.failure };
    throw error;
  }
}
