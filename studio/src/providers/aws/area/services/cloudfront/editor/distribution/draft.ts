import type { DistributionConfig } from '@aws-sdk/client-cloudfront';

import type { TagRow } from '../../../../lib/tag-rows';
import { checkCloudFrontTagRows } from '../../tag-fields/validation';
import {
  behaviorTargets,
  createDefaultBehaviorDraft,
  createPathBehaviorsDraft,
  defaultBehaviorOutput,
  hasPathBehaviorErrors,
  pathBehaviorsOutput,
  validateDefaultBehavior,
  validatePathBehaviors,
} from '../behaviors';
import {
  createOriginGroupsDraft,
  createOriginsDraft,
  hasOriginErrors,
  originGroupsOutput,
  originsOutput,
  validateOriginGroups,
  validateOrigins,
} from '../origins';
import { withField } from '../origins/origins-draft';
import { applySettings, createSettingsDraft, hasSettingsErrors, validateSettings } from '../settings';

export function createDraft(snapshot?: DistributionConfig) {
  return {
    origins: createOriginsDraft(snapshot?.Origins),
    groups: createOriginGroupsDraft(snapshot?.OriginGroups),
    defaultBehavior: createDefaultBehaviorDraft(snapshot?.DefaultCacheBehavior),
    pathBehaviors: createPathBehaviorsDraft(snapshot?.CacheBehaviors),
    settings: createSettingsDraft(snapshot),
    tags: [] as TagRow[],
  };
}

export type Draft = ReturnType<typeof createDraft>;

export function configuration(draft: Draft, snapshot?: DistributionConfig): DistributionConfig {
  const config = applySettings(
    {
      CallerReference: undefined,
      Comment: undefined,
      Enabled: undefined,
      ...snapshot,
      Origins: originsOutput(draft.origins),
      DefaultCacheBehavior: defaultBehaviorOutput(draft.defaultBehavior),
    },
    draft.settings,
  );
  return withField(
    withField(config, 'OriginGroups', originGroupsOutput(draft.groups)),
    'CacheBehaviors',
    pathBehaviorsOutput(draft.pathBehaviors),
  );
}

// Object keys can move when a value is cleared and restored. Array order stays significant.
export function contentKey(config: DistributionConfig, tags: readonly TagRow[]): string {
  return JSON.stringify([config, tags], (_key, value: unknown) => {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return value;
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  });
}

export function validateDraft(draft: Draft, targets: ReturnType<typeof behaviorTargets>) {
  const origins = validateOrigins(draft.origins);
  const groups = validateOriginGroups(draft.groups, draft.origins);
  const defaultBehavior = validateDefaultBehavior(draft.defaultBehavior, targets);
  const pathBehaviors = validatePathBehaviors(draft.pathBehaviors, targets, {
    editing: draft.defaultBehavior.starting !== undefined,
  });
  const settings = validateSettings(draft.settings);
  const tags = checkCloudFrontTagRows(draft.tags);
  const invalid =
    hasOriginErrors(origins) ||
    Object.keys(groups).length > 0 ||
    Object.keys(defaultBehavior).length > 0 ||
    hasPathBehaviorErrors(pathBehaviors) ||
    hasSettingsErrors(settings) ||
    tags.limitError !== undefined ||
    tags.firstInvalid !== undefined;
  return { origins, groups, defaultBehavior, pathBehaviors, settings, tags, invalid };
}

export function missingSnapshotValue(config: DistributionConfig | undefined, etag: string | undefined) {
  if (config === undefined) return 'DistributionConfig';
  if (!etag) return 'ETag';
  const fields = [
    ['CallerReference', config.CallerReference],
    ['Comment', config.Comment],
    ['Enabled', config.Enabled],
    ['PriceClass', config.PriceClass],
    ['Origins.Quantity', config.Origins?.Quantity],
    ['Origins.Items', config.Origins?.Items?.length ? config.Origins.Items : undefined],
    ['DefaultCacheBehavior.TargetOriginId', config.DefaultCacheBehavior?.TargetOriginId],
    ['DefaultCacheBehavior.ViewerProtocolPolicy', config.DefaultCacheBehavior?.ViewerProtocolPolicy],
    ['DefaultCacheBehavior.Compress', config.DefaultCacheBehavior?.Compress],
    ['DefaultCacheBehavior.SmoothStreaming', config.DefaultCacheBehavior?.SmoothStreaming],
  ] as const;
  const missing = fields.find(([, value]) => value === undefined)?.[0];
  if (missing !== undefined) return missing;
  if (config.Origins?.Items?.some(({ Id }) => Id === undefined)) return 'Origins.Items.Id';
  if (config.Origins?.Items?.some(({ DomainName }) => DomainName === undefined)) return 'Origins.Items.DomainName';
}
