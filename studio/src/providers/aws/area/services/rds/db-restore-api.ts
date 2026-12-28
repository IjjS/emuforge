import {
  DescribeCertificatesCommand,
  DescribeDBEngineVersionsCommand,
  DescribeDBParameterGroupsCommand,
  DescribeDBSubnetGroupsCommand,
  DescribeOptionGroupsCommand,
  DescribeOrderableDBInstanceOptionsCommand,
  RestoreDBInstanceFromDBSnapshotCommand,
} from '@aws-sdk/client-rds';

import type { TokenPage } from '../../components/use-token-listing';
import type { AvailabilityZone } from '../../lib/ec2-availability-zones';
import type { TagRow } from '../../lib/tag-rows';
import { dateOf, sendRds, text, withValues } from './api';
import { CHOICE_OPERATIONS, CHOICES_PAGE_SIZE, type SubnetGroupChoice } from './choices-api';
import type { DbSnapshot } from './db-snapshot-api';

// The restore of a DB snapshot to a new DB instance (issue 579): the one write, the reads its optional settings are
// chosen from, and what of those reads fits the snapshot. The emulator takes a group of another engine, a zone it does
// not list or a network its subnet group does not name, so what fits is decided here, from the returned sets alone.

export const RESTORE_OPERATIONS = {
  restore: 'RestoreDBInstanceFromDBSnapshot',
  engineVersions: CHOICE_OPERATIONS.describeDBEngineVersions,
  orderableOptions: CHOICE_OPERATIONS.describeOrderableDBInstanceOptions,
  subnetGroups: CHOICE_OPERATIONS.describeDBSubnetGroups,
  parameterGroups: 'DescribeDBParameterGroups',
  optionGroups: 'DescribeOptionGroups',
  certificates: 'DescribeCertificates',
} as const;

/** How many groups or certificates one page asks for. */
export const RESTORE_CHOICES_PAGE_SIZE = 20;

// ---------------------------------------------------------------------------------------------------------------
// The write

/** What a restore may set besides its two identities. An absent one is left out of the request. */
export interface RestoreSettings {
  subnetGroupName?: string | undefined;
  securityGroupIds?: readonly string[] | undefined;
  availabilityZone?: string | undefined;
  multiAz?: boolean | undefined;
  networkType?: string | undefined;
  publiclyAccessible?: boolean | undefined;
  customerOwnedIp?: boolean | undefined;
  parameterGroupName?: string | undefined;
  optionGroupName?: string | undefined;
  certificateId?: string | undefined;
  iamAuthentication?: boolean | undefined;
  deletionProtection?: boolean | undefined;
  copyTagsToSnapshot?: boolean | undefined;
  managePassword?: boolean | undefined;
  secretKeyArn?: string | undefined;
  tags?: readonly TagRow[] | undefined;
}

export interface DbRestore extends RestoreSettings {
  /** The new DB instance's identifier. */
  identifier: string;
  /** The DB snapshot's identifier, exactly as it was read. */
  snapshotId: string;
}

/**
 * Restores the DB snapshot to a new DB instance; answers the identifier the emulator gave the instance, `undefined`
 * when its answer names none.
 */
export async function restoreDbSnapshot(
  endpoint: string,
  values: DbRestore,
  signal: AbortSignal,
): Promise<string | undefined> {
  const { securityGroupIds = [], tags = [] } = values;
  const output = await sendRds(
    endpoint,
    RESTORE_OPERATIONS.restore,
    (client, abortSignal) =>
      client.send(
        new RestoreDBInstanceFromDBSnapshotCommand({
          DBInstanceIdentifier: values.identifier,
          DBSnapshotIdentifier: values.snapshotId,
          DBSubnetGroupName: values.subnetGroupName,
          VpcSecurityGroupIds: securityGroupIds.length === 0 ? undefined : [...securityGroupIds],
          // The two exclude each other.
          AvailabilityZone: values.multiAz === true ? undefined : values.availabilityZone,
          MultiAZ: values.multiAz,
          NetworkType: values.networkType,
          PubliclyAccessible: values.publiclyAccessible,
          EnableCustomerOwnedIp: values.customerOwnedIp,
          DBParameterGroupName: values.parameterGroupName,
          OptionGroupName: values.optionGroupName,
          CACertificateIdentifier: values.certificateId,
          EnableIAMDatabaseAuthentication: values.iamAuthentication,
          DeletionProtection: values.deletionProtection,
          CopyTagsToSnapshot: values.copyTagsToSnapshot,
          ManageMasterUserPassword: values.managePassword,
          // A key belongs to a managed password alone.
          MasterUserSecretKmsKeyId: values.managePassword === true ? values.secretKeyArn : undefined,
          Tags: tags.length === 0 ? undefined : tags.map(({ key, value }) => ({ Key: key, Value: value })),
        }),
        { abortSignal },
      ),
    signal,
  );
  return text(output.DBInstance?.DBInstanceIdentifier);
}

// ---------------------------------------------------------------------------------------------------------------
// The reads

const texts = (values: readonly unknown[] | undefined) => (values ?? []).flatMap((value) => text(value) ?? []);

function tokenPage<T>(items: T[], marker: unknown): TokenPage<T> {
  const next = text(marker);
  return next === undefined ? { items } : { items, next };
}

const paged = (marker: string | undefined, size = RESTORE_CHOICES_PAGE_SIZE) => ({
  MaxRecords: size,
  ...(marker === undefined ? {} : { Marker: marker }),
});

/** What a version says fits it. An absent set names nothing that fits. */
export interface RestoreVersion {
  /** The family its DB parameter groups are of. */
  family?: string;
  /** The major version its option groups are of. */
  major?: string;
  certificateIds: string[];
}

/** The catalogue's row of exactly `engine` and `version`; `undefined` when no page holds it. */
export async function getRestoreVersion(
  endpoint: string,
  engine: string,
  version: string,
  signal: AbortSignal,
): Promise<RestoreVersion | undefined> {
  let marker: string | undefined;
  do {
    const output = await sendRds(
      endpoint,
      RESTORE_OPERATIONS.engineVersions,
      (client, abortSignal) =>
        client.send(
          new DescribeDBEngineVersionsCommand({
            Engine: engine,
            EngineVersion: version,
            ...paged(marker, CHOICES_PAGE_SIZE),
          }),
          { abortSignal },
        ),
      signal,
    );
    const row = output.DBEngineVersions?.find((each) => each.Engine === engine && each.EngineVersion === version);
    if (row !== undefined) {
      return withValues<RestoreVersion>(
        { certificateIds: texts(row.SupportedCACertificateIdentifiers) },
        { family: text(row.DBParameterGroupFamily), major: text(row.MajorEngineVersion) },
      );
    }
    marker = text(output.Marker);
  } while (marker !== undefined);
  return undefined;
}

/** One orderable option of an engine version, as far as a restore's placement depends on it. */
export interface RestoreOption {
  storageType?: string;
  zones: string[];
  networkTypes: string[];
  multiAz: boolean;
}

/** One page of the orderable options of exactly `engine` and `version`. */
export async function listRestoreOptions(
  endpoint: string,
  engine: string,
  version: string,
  marker: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<RestoreOption>> {
  const output = await sendRds(
    endpoint,
    RESTORE_OPERATIONS.orderableOptions,
    (client, abortSignal) =>
      client.send(
        new DescribeOrderableDBInstanceOptionsCommand({
          Engine: engine,
          EngineVersion: version,
          ...paged(marker, CHOICES_PAGE_SIZE),
        }),
        { abortSignal },
      ),
    signal,
  );
  const items = (output.OrderableDBInstanceOptions ?? []).map((row) =>
    withValues<RestoreOption>(
      {
        zones: texts(row.AvailabilityZones?.map(({ Name }) => Name)),
        networkTypes: texts(row.SupportedNetworkTypes),
        multiAz: row.MultiAZCapable === true,
      },
      { storageType: text(row.StorageType) },
    ),
  );
  return tokenPage(items, output.Marker);
}

/** Every page of the orderable options: a row that decides can be on any of them. */
export async function readRestoreOptions(
  endpoint: string,
  engine: string,
  version: string,
  signal: AbortSignal,
): Promise<RestoreOption[]> {
  const options: RestoreOption[] = [];
  let marker: string | undefined;
  do {
    const page = await listRestoreOptions(endpoint, engine, version, marker, signal);
    options.push(...page.items);
    marker = page.next;
  } while (marker !== undefined);
  return options;
}

/** A DB subnet group with the network types it names. */
export interface RestoreSubnetGroup extends SubnetGroupChoice {
  networkTypes: string[];
}

export async function listRestoreSubnetGroups(
  endpoint: string,
  marker: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<RestoreSubnetGroup>> {
  const output = await sendRds(
    endpoint,
    RESTORE_OPERATIONS.subnetGroups,
    (client, abortSignal) => client.send(new DescribeDBSubnetGroupsCommand(paged(marker)), { abortSignal }),
    signal,
  );
  const items = (output.DBSubnetGroups ?? []).flatMap((group): RestoreSubnetGroup[] => {
    const name = text(group.DBSubnetGroupName);
    if (name === undefined) return [];
    const zones = [...new Set(texts(group.Subnets?.map((subnet) => subnet.SubnetAvailabilityZone?.Name)))].sort();
    return [
      withValues<RestoreSubnetGroup>(
        { name, zones, networkTypes: texts(group.SupportedNetworkTypes) },
        { description: text(group.DBSubnetGroupDescription), vpcId: text(group.VpcId) },
      ),
    ];
  });
  return tokenPage(items, output.Marker);
}

export interface RestoreParameterGroup {
  name: string;
  family?: string;
  description?: string;
}

/** One page of the DB parameter groups of every family; the API filters by name alone. */
export async function listRestoreParameterGroups(
  endpoint: string,
  marker: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<RestoreParameterGroup>> {
  const output = await sendRds(
    endpoint,
    RESTORE_OPERATIONS.parameterGroups,
    (client, abortSignal) => client.send(new DescribeDBParameterGroupsCommand(paged(marker)), { abortSignal }),
    signal,
  );
  const items = (output.DBParameterGroups ?? []).flatMap((group): RestoreParameterGroup[] => {
    const name = text(group.DBParameterGroupName);
    return name === undefined
      ? []
      : [
          withValues<RestoreParameterGroup>(
            { name },
            { family: text(group.DBParameterGroupFamily), description: text(group.Description) },
          ),
        ];
  });
  return tokenPage(items, output.Marker);
}

export interface RestoreOptionGroup {
  name: string;
  engine?: string;
  major?: string;
  description?: string;
}

/** One page of the option groups the API gives for `engine` and `major`. */
export async function listRestoreOptionGroups(
  endpoint: string,
  engine: string,
  major: string,
  marker: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<RestoreOptionGroup>> {
  const output = await sendRds(
    endpoint,
    RESTORE_OPERATIONS.optionGroups,
    (client, abortSignal) =>
      client.send(
        new DescribeOptionGroupsCommand({ EngineName: engine, MajorEngineVersion: major, ...paged(marker) }),
        { abortSignal },
      ),
    signal,
  );
  const items = (output.OptionGroupsList ?? []).flatMap((group): RestoreOptionGroup[] => {
    const name = text(group.OptionGroupName);
    return name === undefined
      ? []
      : [
          withValues<RestoreOptionGroup>(
            { name },
            {
              engine: text(group.EngineName),
              major: text(group.MajorEngineVersion),
              description: text(group.OptionGroupDescription),
            },
          ),
        ];
  });
  return tokenPage(items, output.Marker);
}

export interface RestoreCertificate {
  id: string;
  type?: string;
  validTill?: Date;
}

/** One page of the certificate authorities, supported by the version or not. */
export async function listRestoreCertificates(
  endpoint: string,
  marker: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<RestoreCertificate>> {
  const output = await sendRds(
    endpoint,
    RESTORE_OPERATIONS.certificates,
    (client, abortSignal) => client.send(new DescribeCertificatesCommand(paged(marker)), { abortSignal }),
    signal,
  );
  const items = (output.Certificates ?? []).flatMap((certificate): RestoreCertificate[] => {
    const id = text(certificate.CertificateIdentifier);
    return id === undefined
      ? []
      : [
          withValues<RestoreCertificate>(
            { id },
            { type: text(certificate.CertificateType), validTill: dateOf(certificate.ValidTill) },
          ),
        ];
  });
  return tokenPage(items, output.Marker);
}

// ---------------------------------------------------------------------------------------------------------------
// What fits

const distinct = (values: readonly string[]) => [...new Set(values)];

/** The zones some option lists and, with a DB subnet group, one of its subnets is in. */
export function restoreZones(options: readonly RestoreOption[], group: RestoreSubnetGroup | undefined): string[] {
  const zones = distinct(options.flatMap((option) => option.zones));
  return group === undefined ? zones : zones.filter((zone) => group.zones?.includes(zone) === true);
}

/** The network types some option lists and, with a DB subnet group, the group names too. */
export function restoreNetworkTypes(
  options: readonly RestoreOption[],
  group: RestoreSubnetGroup | undefined,
): string[] {
  const types = distinct(options.flatMap((option) => option.networkTypes));
  return group === undefined ? types : types.filter((type) => group.networkTypes.includes(type));
}

/** Whether an option of the snapshot's storage type, or any option when it names none, is Multi-AZ capable. */
export function supportsMultiAz(
  options: readonly RestoreOption[],
  { storageType }: Pick<DbSnapshot, 'storageType'>,
): boolean {
  return options.some((option) => option.multiAz && (storageType === undefined || option.storageType === storageType));
}

export function fitsZone(zone: AvailabilityZone, zones: readonly string[]): boolean {
  return zones.includes(zone.name);
}

export function fitsFamily(group: RestoreParameterGroup, family: string): boolean {
  return group.family === family;
}

export function fitsMajor(group: RestoreOptionGroup, engine: string, major: string): boolean {
  return group.engine === engine && group.major === major;
}

export function fitsVersion(certificate: RestoreCertificate, version: RestoreVersion): boolean {
  return version.certificateIds.includes(certificate.id);
}
