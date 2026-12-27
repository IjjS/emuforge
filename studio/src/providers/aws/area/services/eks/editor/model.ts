import { computeModel, type ComputeDraft, type ComputeField } from '../compute/compute-model';
import { controlPlaneModel, type ControlPlaneDraft, type ControlPlaneField } from '../compute/control-plane-model';
import type { ChangeConfirmation, EditorSubject, FieldErrors, UpdateFragment } from '../contracts';
import {
  encryptionModel,
  placementModel,
  tagsModel,
  type EncryptionDraft,
  type PlacementDraft,
  type PlacementField,
  type TagsDraft,
  type TagsField,
} from '../labels/models';
import { networkModel, type NetworkDraft, type NetworkField } from '../network/model';
import type { CreateClusterInput } from '../requests/clusters';
import { settingsModel, type SettingsDraft, type SettingsField } from '../settings';

// The sections as one form: their drafts side by side, and their parts of a request merged into one.

/** The last three belong to a new cluster alone. An edit never shows or sends them. */
export interface EditorDraft {
  network: NetworkDraft;
  settings: SettingsDraft;
  compute: ComputeDraft;
  controlPlane: ControlPlaneDraft;
  placement: PlacementDraft;
  encryption: EncryptionDraft;
  tags: TagsDraft;
}

export type SectionKey = keyof EditorDraft;

export interface EditorErrors {
  network: FieldErrors<NetworkField>;
  settings: FieldErrors<SettingsField>;
  compute: FieldErrors<ComputeField>;
  controlPlane: FieldErrors<ControlPlaneField>;
  placement: FieldErrors<PlacementField>;
  encryption: FieldErrors<never>;
  tags: FieldErrors<TagsField>;
}

export const NO_ERRORS: EditorErrors = {
  network: {},
  settings: {},
  compute: {},
  controlPlane: {},
  placement: {},
  encryption: {},
  tags: {},
};

export function initialDraft(subject: EditorSubject): EditorDraft {
  return {
    network: networkModel.initial(subject),
    settings: settingsModel.initial(subject),
    compute: computeModel.initial(subject),
    controlPlane: controlPlaneModel.initial(subject),
    placement: placementModel.initial(),
    encryption: encryptionModel.initial(),
    tags: tagsModel.initial(),
  };
}

export function isDraftChanged(start: EditorDraft, draft: EditorDraft): boolean {
  return (
    networkModel.isChanged(start.network, draft.network) ||
    settingsModel.isChanged(start.settings, draft.settings) ||
    computeModel.isChanged(start.compute, draft.compute) ||
    controlPlaneModel.isChanged(start.controlPlane, draft.controlPlane) ||
    placementModel.isChanged(start.placement, draft.placement) ||
    encryptionModel.isChanged(start.encryption, draft.encryption) ||
    tagsModel.isChanged(start.tags, draft.tags)
  );
}

export function draftErrors(subject: EditorSubject, draft: EditorDraft): EditorErrors {
  return {
    network: networkModel.errors(subject, draft.network),
    settings: settingsModel.errors(subject, draft.settings),
    compute: computeModel.errors(subject, draft.compute),
    controlPlane: controlPlaneModel.errors(subject, draft.controlPlane),
    placement: placementModel.errors(subject, draft.placement),
    encryption: encryptionModel.errors(),
    tags: tagsModel.errors(subject, draft.tags),
  };
}

export function errorCount(errors: EditorErrors): number {
  const sections: Record<SectionKey, object> = errors;
  return Object.values(sections).reduce((count, section) => count + Object.keys(section).length, 0);
}

type Members = Readonly<Record<string, unknown>>;

function isStructure(value: unknown): value is Members {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Two sections can fill the same structure, each with members of its own. A list is one value. */
function merged(first: Members, second: Members): Members {
  const result: Record<string, unknown> = { ...first };
  for (const [member, value] of Object.entries(second)) {
    const held = result[member];
    result[member] = isStructure(held) && isStructure(value) ? merged(held, value) : value;
  }
  return result;
}

function mergeFragments<Fragment extends object>(...fragments: readonly Fragment[]): Fragment {
  return fragments.reduce<Members>((all, fragment) => merged(all, fragment as Members), {}) as Fragment;
}

export function createInput(draft: EditorDraft): CreateClusterInput {
  const fragment = mergeFragments<Partial<CreateClusterInput>>(
    networkModel.createFragment(draft.network),
    settingsModel.createFragment(draft.settings),
    computeModel.createFragment(draft.compute),
    controlPlaneModel.createFragment(draft.controlPlane),
    placementModel.createFragment(draft.placement),
    encryptionModel.createFragment(draft.encryption),
    tagsModel.createFragment(draft.tags),
  );
  const { name, roleArn, resourcesVpcConfig } = fragment;
  return { ...fragment, name, roleArn, resourcesVpcConfig };
}

/** Only what differs from the cluster as it was read. Empty when nothing does. */
export function updateChanges(start: EditorDraft, draft: EditorDraft): UpdateFragment {
  return mergeFragments<UpdateFragment>(
    networkModel.updateFragment(start.network, draft.network),
    settingsModel.updateFragment(start.settings, draft.settings),
    computeModel.updateFragment(start.compute, draft.compute),
    controlPlaneModel.updateFragment(start.controlPlane, draft.controlPlane),
  );
}

/** What an edit asks about before it is sent. */
export function draftConfirmations(start: EditorDraft, draft: EditorDraft): readonly ChangeConfirmation[] {
  return [
    ...networkModel.confirmations(start.network, draft.network),
    ...settingsModel.confirmations(start.settings, draft.settings),
  ];
}
