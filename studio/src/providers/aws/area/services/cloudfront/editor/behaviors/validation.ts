import { MAX_FORWARD_NAMES, MAX_PATH_BEHAVIORS, MAX_SIGNERS, REPLACE_TARGET, targetStatus } from './behavior-draft';
import type { BehaviorDraft, BehaviorTargets, LambdaDraft, PathBehaviorsDraft } from './behavior-draft';

export const TTL_FIELDS = [
  { field: 'MinTTL', label: 'Minimum TTL' },
  { field: 'DefaultTTL', label: 'Default TTL' },
  { field: 'MaxTTL', label: 'Maximum TTL' },
] as const;

const CACHE_POLICY_CONFLICT = 'Remove the cache policy or clear Forwarded values and all TTLs.';

export type BehaviorErrors = Record<string, string | undefined>;

export interface PathBehaviorsErrors {
  list?: string;
  rows: Record<string, BehaviorErrors>;
}

export function validateDefaultBehavior(draft: BehaviorDraft, targets: BehaviorTargets): BehaviorErrors {
  return validateBehavior(draft, targets, draft.starting !== undefined);
}

export function validatePathBehaviors(
  draft: PathBehaviorsDraft,
  targets: BehaviorTargets,
  { editing }: { editing: boolean } = { editing: false },
): PathBehaviorsErrors {
  const rows: Record<string, BehaviorErrors> = {};
  for (const row of draft.rows) {
    const errors = validateBehavior(row, targets, editing);
    if (!row.behavior.PathPattern) errors.PathPattern = 'Enter a path pattern.';
    if (Object.keys(errors).length > 0) rows[row.key] = errors;
  }
  return {
    rows,
    ...(draft.rows.length > MAX_PATH_BEHAVIORS ? { list: 'Use at most 74 path behaviors.' } : {}),
  };
}

export function hasPathBehaviorErrors(errors: PathBehaviorsErrors): boolean {
  return errors.list !== undefined || Object.keys(errors.rows).length > 0;
}

function validateBehavior(draft: BehaviorDraft, targets: BehaviorTargets, editing: boolean): BehaviorErrors {
  const { behavior } = draft;
  const errors: BehaviorErrors = {};
  const status = targetStatus(draft, targets);
  if (status === 'unset') errors.TargetOriginId = 'Choose a target origin or origin group.';
  if (status === 'removed' || status === 'renamed') errors.TargetOriginId = REPLACE_TARGET;
  if (behavior.ViewerProtocolPolicy === undefined) errors.ViewerProtocolPolicy = 'Choose a viewer protocol policy.';
  if (editing) {
    if (behavior.Compress === undefined) errors.Compress = 'Choose a compression setting.';
    if (behavior.SmoothStreaming === undefined) errors.SmoothStreaming = 'Choose a smooth streaming setting.';
  }

  // A supplied zero TTL or a forwarding choice of false or none conflicts too, so only absence is compatible.
  if (
    behavior.CachePolicyId &&
    (behavior.ForwardedValues !== undefined || TTL_FIELDS.some(({ field }) => behavior[field] !== undefined))
  ) {
    errors.CachePolicyId = CACHE_POLICY_CONFLICT;
  }

  const changedTtls = TTL_FIELDS.some(({ field }) => behavior[field] !== draft.starting?.[field]);
  if (!behavior.CachePolicyId && behavior.MinTTL === undefined) {
    errors.MinTTL = 'Enter a minimum TTL when no cache policy is selected.';
  }
  if (changedTtls) {
    let previous: { value: number; label: string } | undefined;
    for (const { field, label } of TTL_FIELDS) {
      const value = behavior[field];
      if (value === undefined) continue;
      if (!Number.isInteger(value) || value < 0) {
        errors[field] = 'Enter a nonnegative whole number.';
      } else {
        if (previous !== undefined && previous.value > value) {
          errors[field] = `${label} must be greater than or equal to ${previous.label}.`;
        }
        previous = { value, label };
      }
    }
  }

  const forwarded = behavior.ForwardedValues;
  if (forwarded !== undefined) {
    if (forwarded.QueryString === undefined) errors.QueryString = 'Choose whether to forward query strings.';
    if (forwarded.Cookies?.Forward === undefined) errors.Cookies = 'Choose a cookie forwarding mode.';
    if (forwarded.Cookies?.Forward === 'whitelist') {
      checkList(errors, 'cookies', draft.lists.cookies, MAX_FORWARD_NAMES, 'cookie names');
    }
    checkList(errors, 'headers', draft.lists.headers, MAX_FORWARD_NAMES, 'header names');
    if (forwarded.QueryString === true) {
      checkList(errors, 'queryKeys', draft.lists.queryKeys, MAX_FORWARD_NAMES, 'query string keys');
    }
  }
  if (behavior.TrustedSigners?.Enabled === true) {
    if (draft.lists.signers.length === 0) errors.signers = 'Enter at least one trusted signer.';
    checkList(errors, 'signers', draft.lists.signers, MAX_SIGNERS, 'trusted signers');
  }
  if (behavior.TrustedKeyGroups?.Enabled === true) {
    if (draft.lists.keyGroups.length === 0) errors.keyGroups = 'Choose at least one trusted key group.';
    for (const row of draft.lists.keyGroups) {
      if (!row.value) errors[`keyGroups:${row.key}`] = 'Choose a key group.';
    }
  }

  for (const { key, value } of draft.functions) {
    if (value.FunctionARN === undefined) errors[`function:${key}`] = 'Choose a LIVE function.';
    if (value.EventType === undefined) errors[`functionEvent:${key}`] = 'Choose a CloudFront function event.';
  }
  for (const { key, value } of draft.lambda) {
    if (value.parent === undefined) errors[`lambda:${key}`] = 'Choose a Lambda function.';
    else if (value.association.LambdaFunctionARN === undefined) {
      errors[`version:${key}`] = versionReplacement(value) ?? 'Choose a published version.';
    }
    if (value.association.EventType === undefined) errors[`lambdaEvent:${key}`] = 'Choose a Lambda function event.';
  }
  return errors;
}

export function versionReplacement({ parent, association, needsVersionReplacement }: LambdaDraft) {
  if (needsVersionReplacement && parent !== undefined && association.LambdaFunctionARN === undefined) {
    return `Choose a replacement published version for ${parent}.`;
  }
}

function checkList(
  errors: BehaviorErrors,
  field: string,
  rows: readonly { key: string; value: string }[],
  limit: number,
  things: string,
) {
  if (rows.length > limit) errors[field] = `Use at most ${limit} ${things}.`;
  for (const row of rows) {
    if (row.value === '') errors[`${field}:${row.key}`] = 'Fill in this entry or remove it.';
  }
}
