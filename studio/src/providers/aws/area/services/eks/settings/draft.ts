import type { AuthenticationMode, LogType, ProvisionedControlPlaneTier, SupportType } from '@aws-sdk/client-eks';

import { STANDARD_TIER } from '../choices/fixed';
import type {
  ChangeConfirmation,
  CreateFragment,
  EditorSubject,
  FieldErrors,
  SectionModel,
  UpdateFragment,
} from '../contracts';
import { allowedSupportTypes, provisionedTiers, type ClusterVersion } from '../requests/versions';

export const LOG_TYPES = [
  'api',
  'audit',
  'authenticator',
  'controllerManager',
  'scheduler',
] as const satisfies readonly LogType[];

/** What the emulator says about the version in effect. `info` is absent when it lists no such version. */
interface VersionDetails {
  version: string;
  info: ClusterVersion | undefined;
}

/** A choice whose options depend on the version. */
export interface VersionChoice<T extends string> {
  value: T | undefined;
  /** The choice another version took away, and the version that offered it. A replacement is required. */
  lost?: { value: T; version: string };
}

export interface CidrRow {
  key: number;
  value: string;
}

export interface RemoteNetwork {
  key: number;
  cidrs: readonly CidrRow[];
}

/** `undefined` leaves a setting out of the request, unlike an explicit false or an empty list. */
export interface SettingsDraft {
  /** The version chosen for a new cluster. */
  version: ClusterVersion | undefined;
  /** The last details read, which can still be those of the version chosen before. */
  details: VersionDetails | undefined;
  supportType: VersionChoice<SupportType>;
  tier: VersionChoice<string>;
  authenticationMode: AuthenticationMode | undefined;
  creatorAdmin: boolean | undefined;
  /** The enabled types. */
  logTypes: readonly LogType[] | undefined;
  zonalShift: boolean | undefined;
  deletionProtection: boolean | undefined;
  nodeNetworks: readonly RemoteNetwork[];
  podNetworks: readonly RemoteNetwork[];
}

export type SettingsField = 'supportType' | 'tier' | `cidr:${number}`;

let rows = 0;

export function newCidr(value = ''): CidrRow {
  return { key: (rows += 1), value };
}

export function newNetwork(cidrs: readonly string[] = ['']): RemoteNetwork {
  return { key: (rows += 1), cidrs: cidrs.map(newCidr) };
}

export function cidrField(key: number): SettingsField {
  return `cidr:${key}`;
}

function initial(subject: EditorSubject): SettingsDraft {
  const cluster = subject.mode === 'edit' ? subject.cluster : undefined;
  const { remoteNodeNetworks = [], remotePodNetworks = [] } = cluster?.remoteNetworkConfig ?? {};
  const logging = cluster?.logging?.clusterLogging;
  return {
    version: undefined,
    details: undefined,
    supportType: { value: cluster?.upgradePolicy?.supportType },
    tier: { value: cluster?.controlPlaneScalingConfig?.tier },
    authenticationMode: cluster?.accessConfig?.authenticationMode,
    creatorAdmin: undefined,
    logTypes: logging?.flatMap(({ enabled, types }) => (enabled ? (types ?? []) : [])),
    zonalShift: cluster?.zonalShiftConfig?.enabled,
    deletionProtection: cluster?.deletionProtection,
    nodeNetworks: remoteNodeNetworks.map(({ cidrs }) => newNetwork(cidrs ?? [])),
    podNetworks: remotePodNetworks.map(({ cidrs }) => newNetwork(cidrs ?? [])),
  };
}

/** The version the settings depend on: `''` for the emulator's default, `undefined` when the cluster names none. */
export function effectiveVersion(subject: EditorSubject, draft: SettingsDraft): string | undefined {
  return subject.mode === 'edit' ? subject.cluster.version : (draft.version?.clusterVersion ?? '');
}

/** The details of the version in effect, once they have been read. */
export function currentDetails(subject: EditorSubject, draft: SettingsDraft): VersionDetails | undefined {
  return draft.details?.version === effectiveVersion(subject, draft) ? draft.details : undefined;
}

export function versionLabel(subject: EditorSubject, draft: SettingsDraft): string {
  const label = effectiveVersion(subject, draft) || currentDetails(subject, draft)?.info?.clusterVersion;
  return label ?? 'the default version';
}

function followVersion<T extends string>(
  choice: VersionChoice<T>,
  from: string,
  to: string,
  offered: (value: T) => boolean,
): VersionChoice<T> {
  const { value, lost } = choice;
  if (value !== undefined) return offered(value) ? choice : { value: undefined, lost: { value, version: from } };
  return lost?.version === to && offered(lost.value) ? { value: lost.value } : choice;
}

/**
 * Take the details read for `version`, unless another version is in effect by now. A new cluster loses the choices
 * they rule out and gets them back with the version they were made for. An edit keeps the cluster's own choices.
 */
export function withVersionDetails(
  subject: EditorSubject,
  draft: SettingsDraft,
  version: string,
  info: ClusterVersion | undefined,
): SettingsDraft {
  if (effectiveVersion(subject, draft) !== version) return draft;
  const next = { ...draft, details: { version, info } };
  if (subject.mode === 'edit') return next;

  const from = draft.details?.version ?? version;
  const supportTypes = allowedSupportTypes('create', info);
  const tiers = [STANDARD_TIER, ...provisionedTiers(info).map(({ tierName }) => tierName)];
  return {
    ...next,
    supportType: followVersion(draft.supportType, from, version, (type) => supportTypes.includes(type)),
    tier: followVersion(draft.tier, from, version, (tier) => tiers.includes(tier)),
  };
}

/** Only a mode with the API gives the creator an access entry. */
export function offersCreatorAdmin(mode: AuthenticationMode | undefined): boolean {
  return mode === 'API' || mode === 'API_AND_CONFIG_MAP';
}

const cidrsOf = (networks: readonly RemoteNetwork[]) =>
  networks.map(({ cidrs }) => ({ cidrs: cidrs.map(({ value }) => value.trim()) }));

function sameNetworks(a: readonly RemoteNetwork[], b: readonly RemoteNetwork[]): boolean {
  return JSON.stringify(cidrsOf(a)) === JSON.stringify(cidrsOf(b));
}

function remoteNetworksChanged(start: SettingsDraft, draft: SettingsDraft): boolean {
  return !sameNetworks(start.nodeNetworks, draft.nodeNetworks) || !sameNetworks(start.podNetworks, draft.podNetworks);
}

/** Both lists, since the emulator replaces the two together. */
function remoteNetworkConfig({ nodeNetworks, podNetworks }: SettingsDraft) {
  return { remoteNodeNetworks: cidrsOf(nodeNetworks), remotePodNetworks: cidrsOf(podNetworks) };
}

function logTypesChanged({ logTypes: start }: SettingsDraft, { logTypes }: SettingsDraft): boolean {
  if (start === undefined || logTypes === undefined) return start !== logTypes;
  return start.length !== logTypes.length || !start.every((type) => logTypes.includes(type));
}

/** The complete enabled set. The emulator turns off every type left out. */
function loggingOf(logTypes: readonly LogType[]) {
  return { clusterLogging: logTypes.length === 0 ? [] : [{ types: [...logTypes], enabled: true }] };
}

/** The tiers come from the emulator's catalogue, which can name one the SDK does not. */
function scalingOf(tier: string) {
  return { tier: tier as ProvisionedControlPlaneTier };
}

/** Whether a setting of `OptionalSettings` differs from the start. True as well whenever one of them has an error. */
export function optionalSettingsChanged(start: SettingsDraft, draft: SettingsDraft): boolean {
  return (
    start.authenticationMode !== draft.authenticationMode ||
    start.creatorAdmin !== draft.creatorAdmin ||
    start.zonalShift !== draft.zonalShift ||
    start.deletionProtection !== draft.deletionProtection ||
    logTypesChanged(start, draft) ||
    remoteNetworksChanged(start, draft)
  );
}

function isChanged(start: SettingsDraft, draft: SettingsDraft): boolean {
  return (
    start.version?.clusterVersion !== draft.version?.clusterVersion ||
    start.supportType.value !== draft.supportType.value ||
    start.tier.value !== draft.tier.value ||
    optionalSettingsChanged(start, draft)
  );
}

function errors(subject: EditorSubject, draft: SettingsDraft): FieldErrors<SettingsField> {
  const found: FieldErrors<SettingsField> = {};
  const label = versionLabel(subject, draft);
  const { supportType, tier } = draft;

  if (subject.mode === 'create' && currentDetails(subject, draft) === undefined) {
    // These choices came from another version and are only known to be valid once this one is read.
    const unchecked = `The details of ${label} are needed to check this choice. Wait for them or retry.`;
    if (supportType.lost || supportType.value === 'STANDARD') found.supportType = unchecked;
    if (tier.lost || (tier.value !== undefined && tier.value !== STANDARD_TIER)) found.tier = unchecked;
  } else {
    if (supportType.lost) found.supportType = `Choose a support type for ${label}.`;
    if (tier.lost) found.tier = `Choose a scaling tier for ${label}.`;
  }

  for (const { cidrs } of [...draft.nodeNetworks, ...draft.podNetworks]) {
    for (const { key, value } of cidrs) {
      if (value.trim() === '') found[cidrField(key)] = 'Enter CIDR block.';
    }
  }
  return found;
}

function createFragment(draft: SettingsDraft): CreateFragment {
  const { version, supportType, tier, authenticationMode, creatorAdmin, logTypes, zonalShift, deletionProtection } =
    draft;
  const sendsCreatorAdmin = creatorAdmin !== undefined && offersCreatorAdmin(authenticationMode);
  return {
    ...(version && { version: version.clusterVersion }),
    ...(supportType.value && { upgradePolicy: { supportType: supportType.value } }),
    ...(tier.value && { controlPlaneScalingConfig: scalingOf(tier.value) }),
    ...(authenticationMode && {
      accessConfig: {
        authenticationMode,
        ...(sendsCreatorAdmin && { bootstrapClusterCreatorAdminPermissions: creatorAdmin }),
      },
    }),
    ...(logTypes && { logging: loggingOf(logTypes) }),
    ...(zonalShift !== undefined && { zonalShiftConfig: { enabled: zonalShift } }),
    ...(deletionProtection !== undefined && { deletionProtection }),
    ...((draft.nodeNetworks.length > 0 || draft.podNetworks.length > 0) && {
      remoteNetworkConfig: remoteNetworkConfig(draft),
    }),
  };
}

function updateFragment(start: SettingsDraft, draft: SettingsDraft): UpdateFragment {
  const { supportType, tier, authenticationMode, logTypes, zonalShift, deletionProtection } = draft;
  return {
    ...(supportType.value &&
      supportType.value !== start.supportType.value && { upgradePolicy: { supportType: supportType.value } }),
    ...(tier.value && tier.value !== start.tier.value && { controlPlaneScalingConfig: scalingOf(tier.value) }),
    ...(authenticationMode &&
      authenticationMode !== start.authenticationMode && { accessConfig: { authenticationMode } }),
    ...(logTypes && logTypesChanged(start, draft) && { logging: loggingOf(logTypes) }),
    ...(zonalShift !== undefined && zonalShift !== start.zonalShift && { zonalShiftConfig: { enabled: zonalShift } }),
    ...(deletionProtection !== undefined && deletionProtection !== start.deletionProtection && { deletionProtection }),
    ...(remoteNetworksChanged(start, draft) && { remoteNetworkConfig: remoteNetworkConfig(draft) }),
  };
}

function confirmations(start: SettingsDraft, draft: SettingsDraft): readonly ChangeConfirmation[] {
  const { authenticationMode: from } = start;
  const { authenticationMode: to } = draft;
  return from && to && from !== to ? [{ kind: 'authentication', from, to }] : [];
}

export const settingsModel: SectionModel<SettingsDraft, SettingsField> = {
  initial,
  isChanged,
  errors,
  createFragment,
  updateFragment,
  confirmations,
};
