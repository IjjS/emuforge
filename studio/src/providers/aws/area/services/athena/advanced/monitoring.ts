import type {
  CloudWatchLoggingConfiguration,
  ManagedLoggingConfiguration,
  MonitoringConfiguration,
  S3LoggingConfiguration,
} from '@aws-sdk/client-athena';

import { locationDraft, locationInput, type LocationDraft } from '../results/location';
import { keyErrors, orNothing, replacement, rowsDraft, same, type RowErrors, type Rows } from './collections';

// Where a group's logs go. Each destination needs its own `enabled`, and without it the destination is left out, so its
// other fields count only with it.

export interface LogTypeRow {
  key: string;
  values: readonly string[];
}

export interface MonitoringDraft {
  cloudWatch: {
    enabled: boolean | undefined;
    group: string | undefined;
    /** `''` for none: the emulator takes no blank prefix. */
    prefix: string;
    types: Rows<LogTypeRow>;
  };
  managed: { enabled: boolean | undefined; key: string | undefined };
  s3: { enabled: boolean | undefined; key: string | undefined; location: LocationDraft };
}

export function monitoringDraft(saved: MonitoringConfiguration = {}): MonitoringDraft {
  const { CloudWatchLoggingConfiguration: logs, ManagedLoggingConfiguration: managed } = saved;
  const { S3LoggingConfiguration: s3 } = saved;
  return {
    cloudWatch: {
      enabled: logs?.Enabled,
      group: logs?.LogGroup,
      prefix: logs?.LogStreamNamePrefix ?? '',
      types: rowsDraft(logs?.LogTypes, (types) => Object.entries(types).map(([key, values]) => ({ key, values }))),
    },
    managed: { enabled: managed?.Enabled, key: managed?.KmsKey },
    s3: { enabled: s3?.Enabled, key: s3?.KmsKey, location: locationDraft(s3?.LogLocation) },
  };
}

export const STREAM_PREFIX_RULE = 'Up to 512 characters, without a colon or an asterisk.';

const isStreamPrefix = (text: string) => /^[^:*]{0,512}$/.test(text);

export interface MonitoringErrors {
  prefix?: string;
  types?: RowErrors;
}

/** Settings as saved are not judged, so they never block another change. */
export function monitoringErrors(draft: MonitoringDraft, saved?: MonitoringConfiguration): MonitoringErrors {
  const { enabled, prefix, types } = draft.cloudWatch;
  const start = monitoringDraft(saved).cloudWatch;
  if (enabled === undefined) return {};
  return {
    ...(prefix !== start.prefix &&
      !isStreamPrefix(prefix) && { prefix: 'Use up to 512 characters, without a colon or an asterisk.' }),
    ...(!same(types, start.types) && { types: keyErrors(types, 'log type') }),
  };
}

function cloudWatchInput({
  enabled,
  group,
  prefix,
  types,
}: MonitoringDraft['cloudWatch']): CloudWatchLoggingConfiguration | undefined {
  if (enabled === undefined) return undefined;
  return {
    Enabled: enabled,
    ...(group !== undefined && { LogGroup: group }),
    ...(prefix !== '' && { LogStreamNamePrefix: prefix }),
    ...(types.sent && { LogTypes: Object.fromEntries(types.rows.map(({ key, values }) => [key, [...values]])) }),
  };
}

function managedInput({ enabled, key }: MonitoringDraft['managed']): ManagedLoggingConfiguration | undefined {
  return enabled === undefined ? undefined : { Enabled: enabled, ...(key !== undefined && { KmsKey: key }) };
}

function s3Input(
  { enabled, key, location }: MonitoringDraft['s3'],
  saved?: string,
): S3LoggingConfiguration | undefined {
  if (enabled === undefined) return undefined;
  const LogLocation = locationInput(location, saved);
  return {
    Enabled: enabled,
    ...(key !== undefined && { KmsKey: key }),
    ...(LogLocation !== undefined && { LogLocation }),
  };
}

function destinations(draft: MonitoringDraft, saved?: MonitoringConfiguration): MonitoringConfiguration {
  const cloudWatch = cloudWatchInput(draft.cloudWatch);
  const managed = managedInput(draft.managed);
  const s3 = s3Input(draft.s3, saved?.S3LoggingConfiguration?.LogLocation);
  return {
    ...(cloudWatch && { CloudWatchLoggingConfiguration: cloudWatch }),
    ...(managed && { ManagedLoggingConfiguration: managed }),
    ...(s3 && { S3LoggingConfiguration: s3 }),
  };
}

export const monitoringConfiguration = (draft: MonitoringDraft) => orNothing(destinations(draft));

export const monitoringUpdates = (draft: MonitoringDraft, saved?: MonitoringConfiguration) =>
  replacement(destinations(draft, saved), destinations(monitoringDraft(saved), saved));
