import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useLayoutEffect, useRef } from 'react';

import { creationDateText } from '../../components/format-date';
import { kmsKeyChoices, type KmsKeyChoice } from '../../components/kms-key-choices';
import type { ChoiceOption, ChoiceSource } from '../../components/use-paged-choices';
import { noEndpoint, type TokenPage } from '../../components/use-token-listing';
import {
  DESCRIBE_AVAILABILITY_ZONES,
  listAvailabilityZoneDetails,
  type AvailabilityZone,
} from '../../lib/ec2-availability-zones';
import { useChoiceRead, type ChoiceRead } from './choices-queries';
import {
  fitsFamily,
  fitsMajor,
  fitsVersion,
  fitsZone,
  getRestoreVersion,
  listRestoreCertificates,
  listRestoreOptionGroups,
  listRestoreParameterGroups,
  listRestoreSubnetGroups,
  readRestoreOptions,
  RESTORE_OPERATIONS,
  restoreDbSnapshot,
  type DbRestore,
  type RestoreCertificate,
  type RestoreOption,
  type RestoreOptionGroup,
  type RestoreParameterGroup,
  type RestoreSubnetGroup,
  type RestoreVersion,
} from './db-restore-api';
import { DB_SNAPSHOT_OPERATIONS, getDbSnapshot, type DbSnapshot } from './db-snapshot-api';
import { RDS_KEYS, useRdsRead, type RdsRead } from './queries';

// The reads and choices of "Restore DB snapshot" and its one write (issue 579). A list of what the emulator holds is
// read again each time its field opens; what a choice is narrowed by is in its key, so another parent's answer is
// another list's.

/** The DB snapshot `id`, or `null` when the answer does not hold it. */
export function useDbSnapshot(endpoint: string | undefined, id: string): RdsRead<DbSnapshot | null> {
  return useRdsRead({
    key: RDS_KEYS.snapshots('one', id),
    endpoint,
    operation: DB_SNAPSHOT_OPERATIONS.list,
    read: async (at, signal) => (await getDbSnapshot(at, id, signal)) ?? null,
  });
}

/** What the snapshot's exact engine version supports; `null` when the catalogue lacks it. */
export function useRestoreVersion(
  endpoint: string | undefined,
  { engine = '', engineVersion = '' }: DbSnapshot,
): ChoiceRead<RestoreVersion | null> {
  return useChoiceRead(
    endpoint,
    RDS_KEYS.choices('restore-version', engine, engineVersion),
    RESTORE_OPERATIONS.engineVersions,
    async (at, signal) => (await getRestoreVersion(at, engine, engineVersion, signal)) ?? null,
    engine !== '' && engineVersion !== '',
  );
}

/** Every orderable option of the snapshot's exact engine version. */
export function useRestoreOptions(
  endpoint: string | undefined,
  { engine = '', engineVersion = '' }: DbSnapshot,
): ChoiceRead<RestoreOption[]> {
  return useChoiceRead(
    endpoint,
    RDS_KEYS.choices('restore-options', engine, engineVersion),
    RESTORE_OPERATIONS.orderableOptions,
    (at, signal) => readRestoreOptions(at, engine, engineVersion, signal),
    engine !== '' && engineVersion !== '',
  );
}

const joined = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(' · ');

function option(value: string, description: string): ChoiceOption {
  return description === '' ? { value, label: value } : { value, label: value, description };
}

/** The first page from `marker` on that holds a fitting item: a field ends its list at an empty page. */
async function fittingPage<T>(
  read: (marker: string | undefined) => Promise<TokenPage<T>>,
  fits: (item: T) => boolean,
  marker: string | undefined,
): Promise<TokenPage<T>> {
  let page = await read(marker);
  let items = page.items.filter(fits);
  while (items.length === 0 && page.next !== undefined) {
    page = await read(page.next);
    items = page.items.filter(fits);
  }
  return page.next === undefined ? { items } : { items, next: page.next };
}

export function restoreSubnetGroupChoices(endpoint: string | undefined): ChoiceSource<RestoreSubnetGroup> {
  return {
    key: RDS_KEYS.choices('restore-subnet-groups'),
    endpoint,
    operation: RESTORE_OPERATIONS.subnetGroups,
    readAgainOnOpen: true,
    read: (at, _text, marker, signal) => listRestoreSubnetGroups(at, marker, signal),
    optionOf: ({ name, vpcId, zones = [], description }) => option(name, joined(vpcId, zones.join(', '), description)),
  };
}

/** The Availability Zones among `zones`, with the ID and the state EC2 gives each. */
export function restoreZoneChoices(
  endpoint: string | undefined,
  zones: readonly string[],
): ChoiceSource<AvailabilityZone> {
  return {
    key: RDS_KEYS.choices('restore-zones', ...zones),
    endpoint,
    operation: DESCRIBE_AVAILABILITY_ZONES,
    readAgainOnOpen: true,
    read: async (at, _text, _token, signal) => ({
      items: (await listAvailabilityZoneDetails(at, signal)).filter((zone) => fitsZone(zone, zones)),
    }),
    optionOf: ({ name, id, state }) => option(name, joined(id, state)),
  };
}

export function restoreParameterGroupChoices(
  endpoint: string | undefined,
  family: string,
): ChoiceSource<RestoreParameterGroup> {
  return {
    key: RDS_KEYS.choices('restore-parameter-groups', family),
    endpoint,
    operation: RESTORE_OPERATIONS.parameterGroups,
    readAgainOnOpen: true,
    read: (at, _text, marker, signal) =>
      fittingPage(
        (next) => listRestoreParameterGroups(at, next, signal),
        (group) => fitsFamily(group, family),
        marker,
      ),
    optionOf: ({ name, family: of, description }) => option(name, joined(of, description)),
  };
}

export function restoreOptionGroupChoices(
  endpoint: string | undefined,
  engine: string,
  major: string,
): ChoiceSource<RestoreOptionGroup> {
  return {
    key: RDS_KEYS.choices('restore-option-groups', engine, major),
    endpoint,
    operation: RESTORE_OPERATIONS.optionGroups,
    readAgainOnOpen: true,
    read: (at, _text, marker, signal) =>
      fittingPage(
        (next) => listRestoreOptionGroups(at, engine, major, next, signal),
        (group) => fitsMajor(group, engine, major),
        marker,
      ),
    optionOf: ({ name, engine: of, major: version, description }) =>
      option(name, joined([of, version].filter(Boolean).join(' '), description)),
  };
}

export function restoreCertificateChoices(
  endpoint: string | undefined,
  version: RestoreVersion,
): ChoiceSource<RestoreCertificate> {
  return {
    key: RDS_KEYS.choices('restore-certificates', ...version.certificateIds),
    endpoint,
    operation: RESTORE_OPERATIONS.certificates,
    readAgainOnOpen: true,
    read: (at, _text, marker, signal) =>
      fittingPage(
        (next) => listRestoreCertificates(at, next, signal),
        (certificate) => fitsVersion(certificate, version),
        marker,
      ),
    optionOf: ({ id, type, validTill }) =>
      option(id, joined(type, validTill === undefined ? undefined : `Expires ${creationDateText(validTill)}`)),
  };
}

/** The area's KMS keys, which it offers only while enabled; each says so. */
export function restoreKeyChoices(endpoint: string | undefined): ChoiceSource<KmsKeyChoice> {
  const source = kmsKeyChoices(endpoint);
  return {
    ...source,
    optionOf: (key) => {
      const shown = source.optionOf(key);
      return { ...shown, description: joined('Enabled', shown.description) };
    },
  };
}

type ChoicesPage<T> = Awaited<ReturnType<ChoiceSource<T>['read']>>;

/**
 * `source`, telling `onRead` what each opening has read so far and whether that is the whole list. A list narrowed by
 * a typed text says nothing of what it leaves out, so it is not told.
 */
export function useFollowedChoices<T>(
  source: ChoiceSource<T>,
  onRead: (items: readonly T[], whole: boolean) => void,
): ChoiceSource<T> {
  const items = useRef<readonly T[]>([]);
  const latest = useRef(onRead);
  useLayoutEffect(() => {
    latest.current = onRead;
  });

  const follow = async (
    read: Promise<ChoicesPage<T>>,
    before: readonly T[],
    signal: AbortSignal,
  ): Promise<ChoicesPage<T>> => {
    const page = await read;
    if (signal.aborted) return page;
    items.current = [...before, ...page.items];
    latest.current(items.current, page.next === undefined);
    const { readNext } = page;
    return readNext === undefined
      ? page
      : { ...page, readNext: (nextSignal) => follow(readNext(nextSignal), items.current, nextSignal) };
  };
  return {
    ...source,
    read: (at, text, token, signal) => {
      const read = source.read(at, text, token, signal);
      return text === '' ? follow(read, token === undefined ? [] : items.current, signal) : read;
    },
  };
}

/** Restores a DB snapshot; what lists or shows the new DB instance is read again once the restore is accepted. */
export function useRestoreDbSnapshot(
  endpoint: string | undefined,
): (values: DbRestore, signal: AbortSignal) => Promise<string | undefined> {
  const client = useQueryClient();
  return useCallback(
    async (values: DbRestore, signal: AbortSignal) => {
      const id = await restoreDbSnapshot(endpoint ?? noEndpoint(), values, signal);
      for (const queryKey of [RDS_KEYS.instances(), ...(id === undefined ? [] : [RDS_KEYS.instance(id)])]) {
        // A read that started before the answer may not hold the new instance.
        await client.cancelQueries({ queryKey });
        void client.invalidateQueries({ queryKey });
      }
      return id;
    },
    [endpoint, client],
  );
}
