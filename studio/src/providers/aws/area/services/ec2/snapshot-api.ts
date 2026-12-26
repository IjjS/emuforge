import {
  CreateSnapshotCommand,
  DeleteSnapshotCommand,
  DescribeSnapshotsCommand,
  type CreateSnapshotCommandInput,
} from '@aws-sdk/client-ec2';

import type { TokenPage } from '../../components/use-token-listing';
import { sendEc2, tagsOf, text, withValues, type Tag } from '../../lib/ec2-client';
import type { TagRow } from '../../lib/tag-rows';

export const SNAPSHOT_OPERATIONS = {
  describeSnapshots: 'DescribeSnapshots',
  createSnapshot: 'CreateSnapshot',
  deleteSnapshot: 'DeleteSnapshot',
} as const;

export const SNAPSHOTS_PAGE_SIZE = 25;

export interface Snapshot {
  id: string;
  volumeId?: string;
  state?: string;
  progress?: string;
  size?: number;
  startedAt?: Date;
  description?: string;
  tags: Tag[];
}

export interface NewSnapshot {
  volumeId: string;
  description?: string;
  tags?: readonly TagRow[];
}

/** One page of the account's own snapshots. The public catalogue is never asked for. */
export async function listSnapshots(
  endpoint: string,
  token: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<Snapshot>> {
  const output = await sendEc2(
    endpoint,
    SNAPSHOT_OPERATIONS.describeSnapshots,
    (client, abortSignal) =>
      client.send(
        new DescribeSnapshotsCommand({
          OwnerIds: ['self'],
          MaxResults: SNAPSHOTS_PAGE_SIZE,
          ...(token === undefined ? {} : { NextToken: token }),
        }),
        { abortSignal },
      ),
    signal,
  );
  const items = (output.Snapshots ?? []).flatMap((snapshot) => {
    const id = text(snapshot.SnapshotId);
    return id === undefined
      ? []
      : [
          withValues<Snapshot>(
            { id, tags: tagsOf(snapshot.Tags) },
            {
              volumeId: text(snapshot.VolumeId),
              state: text(snapshot.State),
              progress: text(snapshot.Progress),
              size: snapshot.VolumeSize,
              startedAt: snapshot.StartTime,
              description: text(snapshot.Description),
            },
          ),
        ];
  });
  return withValues<TokenPage<Snapshot>>({ items }, { next: text(output.NextToken) });
}

export async function createSnapshot(endpoint: string, snapshot: NewSnapshot, signal: AbortSignal): Promise<string> {
  const output = await sendEc2(
    endpoint,
    SNAPSHOT_OPERATIONS.createSnapshot,
    (client, abortSignal) =>
      client.send(
        new CreateSnapshotCommand(
          withValues<CreateSnapshotCommandInput>(
            { VolumeId: snapshot.volumeId },
            {
              Description: snapshot.description,
              TagSpecifications: snapshot.tags?.length
                ? [
                    {
                      ResourceType: 'snapshot',
                      Tags: snapshot.tags.map(({ key, value }) => ({ Key: key, Value: value })),
                    },
                  ]
                : undefined,
            },
          ),
        ),
        { abortSignal },
      ),
    signal,
  );
  const id = text(output.SnapshotId);
  if (id === undefined) throw new Error('CreateSnapshot returned no snapshot ID.');
  return id;
}

export async function deleteSnapshot(endpoint: string, id: string, signal: AbortSignal): Promise<void> {
  await sendEc2(
    endpoint,
    SNAPSHOT_OPERATIONS.deleteSnapshot,
    (client, abortSignal) => client.send(new DeleteSnapshotCommand({ SnapshotId: id }), { abortSignal }),
    signal,
  );
}
