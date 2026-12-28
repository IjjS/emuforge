import type {
  ManagedQueryResultsConfiguration,
  ManagedQueryResultsConfigurationUpdates,
  WorkGroupConfiguration,
  WorkGroupConfigurationUpdates,
} from '@aws-sdk/client-athena';

import { orNothing } from '../advanced/collections';
import { removableText, type RemovableText } from '../results/settings';

// The settings of a group that belong to neither its result location nor its advanced settings. Each one is changed on
// its own.

export type SwitchName =
  | 'EnforceWorkGroupConfiguration'
  | 'PublishCloudWatchMetricsEnabled'
  | 'RequesterPaysEnabled'
  | 'EnableMinimumEncryptionConfiguration';

export type Switches = Record<SwitchName, boolean | undefined>;

export interface ManagedDraft {
  /** Without it the key is not sent: the emulator takes no managed storage that does not say whether it is on. */
  enabled: boolean | undefined;
  key: string | undefined;
}

export interface SettingsDraft {
  managed: ManagedDraft;
  switches: Switches;
  /** The most bytes one query scans, as typed. */
  cutoff: RemovableText;
  /** `''` for none: the emulator takes no blank one. */
  additional: string;
  contentKey: string | undefined;
}

export const settingsDraft = (saved: WorkGroupConfiguration = {}): SettingsDraft => ({
  managed: {
    enabled: saved.ManagedQueryResultsConfiguration?.Enabled,
    key: saved.ManagedQueryResultsConfiguration?.EncryptionConfiguration?.KmsKey,
  },
  switches: {
    EnforceWorkGroupConfiguration: saved.EnforceWorkGroupConfiguration,
    PublishCloudWatchMetricsEnabled: saved.PublishCloudWatchMetricsEnabled,
    RequesterPaysEnabled: saved.RequesterPaysEnabled,
    EnableMinimumEncryptionConfiguration: saved.EnableMinimumEncryptionConfiguration,
  },
  cutoff: removableText(saved.BytesScannedCutoffPerQuery?.toString()),
  additional: saved.AdditionalConfiguration ?? '',
  contentKey: saved.CustomerContentEncryptionConfiguration?.KmsKey,
});

const LEAST_CUTOFF = 10_000_000;
const MOST_ADDITIONAL = 128;

const inWords = (bytes: number) => bytes.toLocaleString('en-US');

export const CUTOFF_RULE = `Whole bytes, digits only. At least ${inWords(LEAST_CUTOFF)}.`;
export const ADDITIONAL_RULE = `Up to ${String(MOST_ADDITIONAL)} characters.`;

/** The error of a typed value. Where the group holds one and it was emptied, it also says how that one is cleared. */
export function orRemove(error: string, { text }: RemovableText, saved: unknown, setting: string): string {
  return text === '' && saved !== undefined ? `${error} To clear the saved one, check Remove ${setting}.` : error;
}

export interface SettingsErrors {
  cutoff?: string;
  additional?: string;
}

function cutoffError(text: string): string | undefined {
  if (!/^\d+$/.test(text) || Number(text) < LEAST_CUTOFF) {
    return `Enter whole bytes, digits only. At least ${inWords(LEAST_CUTOFF)}.`;
  }
  // A larger number would be sent as another one.
  return Number.isSafeInteger(Number(text)) ? undefined : `Enter at most ${inWords(Number.MAX_SAFE_INTEGER)} bytes.`;
}

function additionalError(text: string): string | undefined {
  if (text === '') return 'Enter a configuration. A saved one can be replaced and not cleared.';
  return [...text].length > MOST_ADDITIONAL ? `Use up to ${String(MOST_ADDITIONAL)} characters.` : undefined;
}

/** Settings as saved are not judged, so they never block another change. */
export function settingsErrors({ cutoff, additional }: SettingsDraft, saved?: WorkGroupConfiguration): SettingsErrors {
  const start = settingsDraft(saved);
  const ofCutoff = cutoff.removed || cutoff.text === start.cutoff.text ? undefined : cutoffError(cutoff.text);
  const ofAdditional = additional === start.additional ? undefined : additionalError(additional);
  return {
    ...(ofCutoff !== undefined && {
      cutoff: orRemove(ofCutoff, cutoff, saved?.BytesScannedCutoffPerQuery, 'scan limit'),
    }),
    ...(ofAdditional !== undefined && { additional: ofAdditional }),
  };
}

function managedConfiguration({ enabled, key }: ManagedDraft): ManagedQueryResultsConfiguration | undefined {
  if (enabled === undefined) return undefined;
  return { Enabled: enabled, ...(key !== undefined && { EncryptionConfiguration: { KmsKey: key } }) };
}

export function settingsConfiguration(draft: SettingsDraft): WorkGroupConfiguration {
  const { managed, switches, cutoff, additional, contentKey } = draft;
  const ManagedQueryResultsConfiguration = managedConfiguration(managed);
  return {
    ...(ManagedQueryResultsConfiguration && { ManagedQueryResultsConfiguration }),
    ...changedSwitches(switches),
    ...(cutoff.text !== '' && { BytesScannedCutoffPerQuery: Number(cutoff.text) }),
    ...(additional !== '' && { AdditionalConfiguration: additional }),
    ...(contentKey !== undefined && { CustomerContentEncryptionConfiguration: { KmsKey: contentKey } }),
  };
}

function changedSwitches(switches: Switches, saved: Partial<Switches> = {}): Partial<Switches> {
  const names = Object.keys(switches) as SwitchName[];
  return Object.fromEntries(
    names
      .filter((name) => switches[name] !== undefined && switches[name] !== saved[name])
      .map((name) => [name, switches[name]]),
  );
}

function managedUpdates(
  { enabled, key }: ManagedDraft,
  saved: ManagedQueryResultsConfiguration | undefined,
): ManagedQueryResultsConfigurationUpdates | undefined {
  if (enabled === undefined) return undefined;
  const savedKey = saved?.EncryptionConfiguration?.KmsKey;
  return orNothing({
    ...(enabled !== saved?.Enabled && { Enabled: enabled }),
    ...(key !== undefined && key !== savedKey && { EncryptionConfiguration: { KmsKey: key } }),
    ...(key === undefined && savedKey !== undefined && { RemoveEncryptionConfiguration: true }),
  });
}

/** What differs from the saved settings. A saved one that was removed gives its flag and no value. */
export function settingsUpdates(
  draft: SettingsDraft,
  saved: WorkGroupConfiguration = {},
): WorkGroupConfigurationUpdates {
  const { managed, switches, cutoff, additional, contentKey } = draft;
  const { BytesScannedCutoffPerQuery: savedCutoff } = saved;
  const savedKey = saved.CustomerContentEncryptionConfiguration?.KmsKey;
  const ManagedQueryResultsConfigurationUpdates = managedUpdates(managed, saved.ManagedQueryResultsConfiguration);
  const isCutoffRemoved = cutoff.removed && savedCutoff !== undefined;
  const isCutoffChanged = !isCutoffRemoved && cutoff.text !== '' && Number(cutoff.text) !== savedCutoff;
  return {
    ...(ManagedQueryResultsConfigurationUpdates && { ManagedQueryResultsConfigurationUpdates }),
    ...changedSwitches(switches, saved),
    ...(isCutoffRemoved && { RemoveBytesScannedCutoffPerQuery: true }),
    ...(isCutoffChanged && { BytesScannedCutoffPerQuery: Number(cutoff.text) }),
    ...(additional !== '' && additional !== saved.AdditionalConfiguration && { AdditionalConfiguration: additional }),
    ...(contentKey !== undefined &&
      contentKey !== savedKey && { CustomerContentEncryptionConfiguration: { KmsKey: contentKey } }),
    ...(contentKey === undefined && savedKey !== undefined && { RemoveCustomerContentEncryptionConfiguration: true }),
  };
}
