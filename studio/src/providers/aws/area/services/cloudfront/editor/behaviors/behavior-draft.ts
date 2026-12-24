import type {
  CacheBehavior,
  CacheBehaviors,
  DefaultCacheBehavior,
  FunctionAssociation,
  LambdaFunctionAssociation,
} from '@aws-sdk/client-cloudfront';

import type { ChoiceOption } from '../../../../components/use-paged-choices';
import { lambdaParentArn } from '../../choices/sources';
import {
  localReferenceStatus,
  originTargetOptions,
  type OriginGroupsDraft,
  type OriginsDraft,
  type UnavailableReferences,
} from '../origins';

export const MAX_PATH_BEHAVIORS = 74;
export const MAX_FORWARD_NAMES = 10;
export const MAX_SIGNERS = 5;
export const TARGET_PARENT = 'an origin or origin group';
export const REPLACE_TARGET = 'Choose a replacement target for this behavior.';

export interface BehaviorTargets {
  options: readonly ChoiceOption[];
  currentIds: ReadonlySet<string>;
  unavailableIds: UnavailableReferences;
}

export function behaviorTargets(origins: OriginsDraft, groups: OriginGroupsDraft): BehaviorTargets {
  const options = originTargetOptions(origins, groups);
  return {
    options,
    currentIds: new Set(options.map(({ value }) => value)),
    unavailableIds: new Map([...origins.unavailableIds, ...groups.unavailableIds]),
  };
}

export interface Row<T> {
  key: string;
  value: T;
}

export function newRow<T>(value: T): Row<T> {
  return { key: crypto.randomUUID(), value };
}

function startingRows<T>(items?: T[]): Row<T>[] {
  return (items ?? []).map((value, index) => ({ key: String(index), value }));
}

export function counted<T>(items: T[]) {
  return { Quantity: items.length, Items: items };
}

export type ValueList = 'cookies' | 'headers' | 'queryKeys' | 'signers' | 'keyGroups';

export interface LambdaDraft {
  association: LambdaFunctionAssociation;
  parent: string | undefined;
  restoreStarting?: boolean;
  needsVersionReplacement?: boolean;
}

export interface BehaviorDraft<T extends DefaultCacheBehavior = DefaultCacheBehavior> {
  key: string;
  behavior: T;
  starting: T | undefined;
  lists: Record<ValueList, Row<string>[]>;
  functions: Row<FunctionAssociation>[];
  lambda: Row<LambdaDraft>[];
}

export interface PathBehaviorsDraft {
  rows: BehaviorDraft<CacheBehavior>[];
  starting: CacheBehaviors | undefined;
}

function createDraft<T extends DefaultCacheBehavior>(
  behavior: T,
  starting: T | undefined,
  key: string,
): BehaviorDraft<T> {
  return {
    key,
    behavior,
    starting,
    lists: {
      cookies: startingRows(behavior.ForwardedValues?.Cookies?.WhitelistedNames?.Items),
      headers: startingRows(behavior.ForwardedValues?.Headers?.Items),
      queryKeys: startingRows(behavior.ForwardedValues?.QueryStringCacheKeys?.Items),
      signers: startingRows(behavior.TrustedSigners?.Items),
      keyGroups: startingRows(behavior.TrustedKeyGroups?.Items),
    },
    functions: startingRows(behavior.FunctionAssociations?.Items),
    lambda: startingRows(behavior.LambdaFunctionAssociations?.Items).map(({ key, value }) => ({
      key,
      value: {
        association: value,
        parent: value.LambdaFunctionARN === undefined ? undefined : lambdaParentArn(value.LambdaFunctionARN),
      },
    })),
  };
}

function blankBehavior(): DefaultCacheBehavior {
  return { TargetOriginId: undefined, ViewerProtocolPolicy: undefined };
}

export function createDefaultBehaviorDraft(starting?: DefaultCacheBehavior): BehaviorDraft {
  return createDraft(starting ?? blankBehavior(), starting, 'default');
}

export function createPathBehaviorsDraft(starting?: CacheBehaviors): PathBehaviorsDraft {
  return {
    starting,
    rows: (starting?.Items ?? []).map((behavior, index) => createDraft(behavior, behavior, String(index))),
  };
}

export function addPathBehavior(draft: PathBehaviorsDraft): PathBehaviorsDraft {
  if (draft.rows.length >= MAX_PATH_BEHAVIORS) return draft;
  const row = createDraft({ ...blankBehavior(), PathPattern: undefined }, undefined, crypto.randomUUID());
  return { ...draft, rows: [...draft.rows, row] };
}

export function movePathBehavior(draft: PathBehaviorsDraft, index: number, offset: -1 | 1): PathBehaviorsDraft {
  const target = index + offset;
  const rows = [...draft.rows];
  const first = rows[index];
  const second = rows[target];
  if (first === undefined || second === undefined) return draft;
  rows[index] = second;
  rows[target] = first;
  return { ...draft, rows };
}

export function defaultBehaviorOutput(draft: BehaviorDraft): DefaultCacheBehavior {
  return draft.behavior;
}

export function pathBehaviorsOutput({ rows, starting }: PathBehaviorsDraft): CacheBehaviors | undefined {
  if (
    starting &&
    rows.length === (starting.Items?.length ?? 0) &&
    rows.every(({ behavior }, index) => behavior === starting.Items?.[index])
  ) {
    return starting;
  }
  return rows.length === 0 ? undefined : { ...starting, ...counted(rows.map(({ behavior }) => behavior)) };
}

export function targetStatus(draft: BehaviorDraft, targets: BehaviorTargets) {
  return localReferenceStatus(
    draft.behavior.TargetOriginId,
    draft.starting?.TargetOriginId,
    targets.currentIds,
    targets.unavailableIds,
  );
}

export function lambdaStartingVersion(draft: BehaviorDraft, key: string): string | undefined {
  const index = Number(key);
  return Number.isInteger(index)
    ? draft.starting?.LambdaFunctionAssociations?.Items?.[index]?.LambdaFunctionARN
    : undefined;
}

export function changeLambdaParent(
  value: LambdaDraft,
  parent: string | undefined,
  starting: string | undefined,
): LambdaDraft {
  if (parent === value.parent) return value;
  const startingParent = starting === undefined ? undefined : lambdaParentArn(starting);
  const returning = parent === startingParent;
  const clearedStarting = starting !== undefined && value.association.LambdaFunctionARN === starting;
  const restoreStarting = value.restoreStarting === true || clearedStarting;
  const restored = returning && restoreStarting;
  return {
    parent,
    restoreStarting: !returning && restoreStarting,
    needsVersionReplacement:
      !restored && (value.needsVersionReplacement === true || value.association.LambdaFunctionARN !== undefined),
    association: {
      ...value.association,
      LambdaFunctionARN: restored ? starting : undefined,
    },
  };
}
