import {
  CreateDBSnapshotCommand,
  DeleteDBSnapshotCommand,
  DescribeDBSnapshotsCommand,
  type DBSnapshot as SdkSnapshot,
} from '@aws-sdk/client-rds';

import type { TokenPage } from '../../components/use-token-listing';
import type { TagRow } from '../../lib/tag-rows';
import { dateOf, numberOf, sendRds, text, withValues } from './api';

// The calls of the DB snapshot screens (issue 579). An identifier is kept exactly as the emulator gives it: two that
// differ only by case are two DB snapshots, and an automated one's holds colons.

export const DB_SNAPSHOT_OPERATIONS = {
  list: 'DescribeDBSnapshots',
  create: 'CreateDBSnapshot',
  delete: 'DeleteDBSnapshot',
} as const;

/** How many DB snapshots one page of the list asks for. */
export const DB_SNAPSHOTS_PAGE_SIZE = 20;

/** A DB snapshot of a DB instance. A value the answer lacks is absent. */
export interface DbSnapshot {
  id: string;
  /** `Status` as the API names it; empty when the answer gave none. */
  status: string;
  arn?: string;
  /** `manual` or `automated`, as the API names it. */
  type?: string;
  /** The DB instance it was taken from, which may no longer exist. */
  sourceId?: string;
  /** How much of it is done, in percent. */
  progress?: number;
  createdAt?: Date;
  engine?: string;
  engineVersion?: string;
  storageType?: string;
  /** In GiB. */
  allocatedStorage?: number;
}

/** A DB snapshot of an answer; `undefined` without an identifier. */
export function dbSnapshotOf(raw: SdkSnapshot): DbSnapshot | undefined {
  const id = text(raw.DBSnapshotIdentifier);
  if (id === undefined) return undefined;
  return withValues<DbSnapshot>(
    { id, status: text(raw.Status) ?? '' },
    {
      arn: text(raw.DBSnapshotArn),
      type: text(raw.SnapshotType),
      sourceId: text(raw.DBInstanceIdentifier),
      progress: numberOf(raw.PercentProgress),
      createdAt: dateOf(raw.SnapshotCreateTime),
      engine: text(raw.Engine),
      engineVersion: text(raw.EngineVersion),
      storageType: text(raw.StorageType),
      allocatedStorage: numberOf(raw.AllocatedStorage),
    },
  );
}

/** One page of the DB snapshots of every type, whoever made them. */
export async function listDbSnapshots(
  endpoint: string,
  marker: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<DbSnapshot>> {
  const output = await sendRds(
    endpoint,
    DB_SNAPSHOT_OPERATIONS.list,
    (client, abortSignal) =>
      client.send(
        new DescribeDBSnapshotsCommand({
          MaxRecords: DB_SNAPSHOTS_PAGE_SIZE,
          ...(marker === undefined ? {} : { Marker: marker }),
        }),
        { abortSignal },
      ),
    signal,
  );
  const items = (output.DBSnapshots ?? []).flatMap((raw) => dbSnapshotOf(raw) ?? []);
  const next = text(output.Marker);
  return next === undefined ? { items } : { items, next };
}

/** The one DB snapshot whose identifier is exactly `id`; `undefined` when the answer holds another or none. */
export async function getDbSnapshot(
  endpoint: string,
  id: string,
  signal: AbortSignal,
): Promise<DbSnapshot | undefined> {
  const output = await sendRds(
    endpoint,
    DB_SNAPSHOT_OPERATIONS.list,
    (client, abortSignal) => client.send(new DescribeDBSnapshotsCommand({ DBSnapshotIdentifier: id }), { abortSignal }),
    signal,
  );
  return (output.DBSnapshots ?? []).flatMap((raw) => dbSnapshotOf(raw) ?? []).find((snapshot) => snapshot.id === id);
}

/** Takes the DB snapshot `id` of the DB instance `sourceId`; answers the identifier the emulator gave it. */
export async function createDbSnapshot(
  endpoint: string,
  sourceId: string,
  id: string,
  tags: readonly TagRow[],
  signal: AbortSignal,
): Promise<string> {
  const output = await sendRds(
    endpoint,
    DB_SNAPSHOT_OPERATIONS.create,
    (client, abortSignal) =>
      client.send(
        new CreateDBSnapshotCommand({
          DBInstanceIdentifier: sourceId,
          DBSnapshotIdentifier: id,
          ...(tags.length === 0 ? {} : { Tags: tags.map(({ key, value }) => ({ Key: key, Value: value })) }),
        }),
        { abortSignal },
      ),
    signal,
  );
  return text(output.DBSnapshot?.DBSnapshotIdentifier) ?? id;
}

/** Deletes the one DB snapshot `id`, manual or automated. */
export async function deleteDbSnapshot(endpoint: string, id: string, signal: AbortSignal): Promise<void> {
  await sendRds(
    endpoint,
    DB_SNAPSHOT_OPERATIONS.delete,
    (client, abortSignal) => client.send(new DeleteDBSnapshotCommand({ DBSnapshotIdentifier: id }), { abortSignal }),
    signal,
  );
}
