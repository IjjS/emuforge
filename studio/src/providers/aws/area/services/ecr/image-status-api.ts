import { DescribeImageReplicationStatusCommand, DescribeImageSigningStatusCommand } from '@aws-sdk/client-ecr';

import { classify, type Classified } from './classify';
import { sendEcr } from './client';

export const DESCRIBE_IMAGE_SIGNING_STATUS = 'DescribeImageSigningStatus';
export const DESCRIBE_IMAGE_REPLICATION_STATUS = 'DescribeImageReplicationStatus';

const STATUSES = ['IN_PROGRESS', 'COMPLETE', 'FAILED'] as const;

export type ImageTaskStatus = Classified<(typeof STATUSES)[number], string | undefined>;

export interface SigningStatusRow {
  signingProfileArn: string | undefined;
  status: ImageTaskStatus;
  failureCode: string | undefined;
  failureReason: string | undefined;
}

export interface ReplicationStatusRow {
  region: string | undefined;
  registryId: string | undefined;
  status: ImageTaskStatus;
  failureCode: string | undefined;
}

export async function readSigningStatus(
  endpoint: string,
  name: string,
  digest: string,
  signal: AbortSignal,
): Promise<SigningStatusRow[]> {
  const output = await sendEcr(
    endpoint,
    DESCRIBE_IMAGE_SIGNING_STATUS,
    (client, abortSignal) =>
      client.send(new DescribeImageSigningStatusCommand({ repositoryName: name, imageId: { imageDigest: digest } }), {
        abortSignal,
      }),
    signal,
  );
  return (output.signingStatuses ?? []).map(({ signingProfileArn, status, failureCode, failureReason }) => ({
    signingProfileArn,
    status: classify(STATUSES, status),
    failureCode,
    failureReason,
  }));
}

export async function readReplicationStatus(
  endpoint: string,
  name: string,
  digest: string,
  signal: AbortSignal,
): Promise<ReplicationStatusRow[]> {
  const output = await sendEcr(
    endpoint,
    DESCRIBE_IMAGE_REPLICATION_STATUS,
    (client, abortSignal) =>
      client.send(
        new DescribeImageReplicationStatusCommand({ repositoryName: name, imageId: { imageDigest: digest } }),
        { abortSignal },
      ),
    signal,
  );
  return (output.replicationStatuses ?? []).map(({ region, registryId, status, failureCode }) => ({
    region,
    registryId,
    status: classify(STATUSES, status),
    failureCode,
  }));
}
