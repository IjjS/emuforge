import {
  DescribeImageReplicationStatusCommand,
  DescribeImageSigningStatusCommand,
  type ECRClient,
} from '@aws-sdk/client-ecr';
import { beforeEach, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../lib/aws/client-factory';
import { readReplicationStatus, readSigningStatus } from './image-status-api';

vi.mock('../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const send = vi.fn();
const endpoint = 'http://127.0.0.1:8313';
const name = 'team/app';
const digest = 'sha256:abcd';
const signal = new AbortController().signal;
const known = (value: string) => ({ kind: 'known', value });
const given = (value: string | undefined) => ({ kind: 'given', value });

beforeEach(() => {
  send.mockReset();
  vi.mocked(createAwsClient).mockReturnValue({ send } as unknown as ECRClient);
});

const statuses = ['IN_PROGRESS', 'COMPLETE', 'FAILED', 'NEW'];
const classified = [known('IN_PROGRESS'), known('COMPLETE'), known('FAILED'), given('NEW')];

it('reads signing statuses for the digest, keeping the profile and failure details', async () => {
  const fields = {
    signingProfileArn: 'arn:aws:signer:us-east-1:000000000000:/signing-profiles/local',
    failureCode: 'Code',
    failureReason: 'Reason',
  };
  send.mockResolvedValueOnce({ signingStatuses: statuses.map((status) => ({ ...fields, status })) });
  await expect(readSigningStatus(endpoint, name, digest, signal)).resolves.toStrictEqual(
    classified.map((status) => ({ ...fields, status })),
  );
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(DescribeImageSigningStatusCommand), { abortSignal: signal });
  expect(send.mock.calls[0]?.[0]).toHaveProperty('input', { repositoryName: name, imageId: { imageDigest: digest } });
});

it('reads replication statuses for the digest, keeping the region, registry and failure code', async () => {
  const fields = { region: 'us-east-2', registryId: '000000000000', failureCode: 'Code' };
  send.mockResolvedValueOnce({ replicationStatuses: statuses.map((status) => ({ ...fields, status })) });
  await expect(readReplicationStatus(endpoint, name, digest, signal)).resolves.toStrictEqual(
    classified.map((status) => ({ ...fields, status })),
  );
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(DescribeImageReplicationStatusCommand), {
    abortSignal: signal,
  });
  expect(send.mock.calls[0]?.[0]).toHaveProperty('input', { repositoryName: name, imageId: { imageDigest: digest } });
});

it.each([
  ['DescribeImageSigningStatus', readSigningStatus, 'signingStatuses'],
  ['DescribeImageReplicationStatus', readReplicationStatus, 'replicationStatuses'],
] as const)('reads no rows from empty answers and keeps refusals of %s', async (operation, read, field) => {
  const code = 'RepositoryNotFoundException';
  send
    .mockResolvedValueOnce({})
    .mockResolvedValueOnce({ [field]: [] })
    .mockRejectedValueOnce({
      name: code,
      $fault: 'client',
      $metadata: { httpStatusCode: 400 },
    });
  await expect(read(endpoint, name, digest, signal)).resolves.toEqual([]);
  await expect(read(endpoint, name, digest, signal)).resolves.toEqual([]);
  await expect(read(endpoint, name, digest, signal)).rejects.toMatchObject({
    failure: { kind: 'other', operation, code },
  });
});
