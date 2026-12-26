import type { ControlPlanePlacementRequest, OutpostConfigRequest, SpreadLevel } from '@aws-sdk/client-eks';

import type { KmsKeyChoice } from '../../../components/kms-key-choices';
import { tagsToRecord } from '../../../components/tags';
import type { InstanceTypeChoice } from '../../../lib/instance-type-choices';
import { checkTagRows, type TagRow } from '../../../lib/tag-rows';
import type { OutpostChoice } from '../choices/outposts';
import type { PlacementGroupChoice } from '../choices/placement-groups';
import type { CreateSectionModel, FieldErrors } from '../contracts';
import { secretsEncryption, type ClusterRecord } from '../requests/clusters';

// The sections only a new cluster has: Outpost placement, tags and the key for secrets. An edit sends none of them.

export interface PlacementDraft {
  /** Turned off, the choices below stay in the draft and nothing of them is sent. */
  enabled: boolean;
  outpost: OutpostChoice | undefined;
  controlPlaneInstanceType: InstanceTypeChoice | undefined;
  placementGroup: PlacementGroupChoice | undefined;
  controlPlaneSpread: SpreadLevel | undefined;
  etcdInstanceType: InstanceTypeChoice | undefined;
  etcdSpread: SpreadLevel | undefined;
}

export type PlacementField = 'outpost' | 'controlPlaneInstanceType';

function outpostConfig(draft: PlacementDraft): OutpostConfigRequest | undefined {
  const { enabled, outpost, controlPlaneInstanceType, placementGroup, controlPlaneSpread } = draft;
  if (!enabled || outpost === undefined || controlPlaneInstanceType === undefined) return undefined;
  const controlPlanePlacement: ControlPlanePlacementRequest = {
    ...(placementGroup && { groupName: placementGroup.name }),
    ...(controlPlaneSpread && { spreadLevel: controlPlaneSpread }),
  };
  return {
    outpostArns: [outpost.arn],
    controlPlaneInstanceType: controlPlaneInstanceType.type,
    ...(Object.keys(controlPlanePlacement).length > 0 && { controlPlanePlacement }),
    ...(draft.etcdInstanceType && { etcdInstanceType: draft.etcdInstanceType.type }),
    ...(draft.etcdSpread && { etcdPlacement: { spreadLevel: draft.etcdSpread } }),
  };
}

export const placementModel = {
  initial: (): PlacementDraft => ({
    enabled: false,
    outpost: undefined,
    controlPlaneInstanceType: undefined,
    placementGroup: undefined,
    controlPlaneSpread: undefined,
    etcdInstanceType: undefined,
    etcdSpread: undefined,
  }),
  // A new cluster starts without placement, so turning it on is a change and turning it off again undoes it.
  isChanged: (initial: PlacementDraft, draft: PlacementDraft) => draft.enabled !== initial.enabled,
  errors: (_subject: unknown, draft: PlacementDraft): FieldErrors<PlacementField> =>
    draft.enabled
      ? {
          ...(draft.outpost === undefined && { outpost: 'Choose an Outpost.' }),
          ...(draft.controlPlaneInstanceType === undefined && {
            controlPlaneInstanceType: 'Choose a control plane instance type.',
          }),
        }
      : {},
  createFragment: (draft: PlacementDraft) => {
    const config = outpostConfig(draft);
    return config === undefined ? {} : { outpostConfig: config };
  },
} satisfies CreateSectionModel<PlacementDraft, PlacementField>;

export type TagsDraft = readonly TagRow[];
/** The key of the row at that index. */
export type TagsField = `key-${number}`;

/** EKS keeps keys that begin `aws:` and empty values, so only an empty or repeated key is refused. */
export function checkTags(rows: readonly TagRow[]) {
  return checkTagRows(rows, undefined, { blankRows: true });
}

/** For both makers: `RegisterCluster` takes the same `tags` member. */
export const tagsModel = {
  initial: (): TagsDraft => [],
  isChanged: (initial: TagsDraft, draft: TagsDraft) =>
    draft.length !== initial.length ||
    draft.some(({ key, value }, index) => key !== initial[index]?.key || value !== initial[index].value),
  errors: (_subject: unknown, draft: TagsDraft): FieldErrors<TagsField> =>
    Object.fromEntries(
      checkTags(draft).errors.flatMap((error, index) => (error === undefined ? [] : [[`key-${String(index)}`, error]])),
    ),
  createFragment: (draft: TagsDraft): { tags?: Record<string, string> } =>
    draft.length === 0 ? {} : { tags: tagsToRecord(checkTags(draft).tags) },
} satisfies CreateSectionModel<TagsDraft, TagsField>;

export interface EncryptionDraft {
  key: KmsKeyChoice | undefined;
}

export const encryptionModel = {
  initial: (): EncryptionDraft => ({ key: undefined }),
  isChanged: (initial: EncryptionDraft, draft: EncryptionDraft) => draft.key?.arn !== initial.key?.arn,
  errors: (): FieldErrors<never> => ({}),
  createFragment: ({ key }: EncryptionDraft) =>
    key === undefined ? {} : { encryptionConfig: secretsEncryption(key.arn) },
} satisfies CreateSectionModel<EncryptionDraft, never>;

/**
 * Whether a cluster read after an accepted association shows how it ended: with the key, or settled without one. The
 * cluster is `UPDATING` until then, and its record holds no key yet.
 */
export function showsAssociationResult({ encryptionConfig = [], status }: ClusterRecord): boolean {
  return encryptionConfig.length > 0 || status === 'ACTIVE' || status === 'FAILED';
}
