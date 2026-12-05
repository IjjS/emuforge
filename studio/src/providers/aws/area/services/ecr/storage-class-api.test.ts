import { UpdateImageStorageClassCommand, type ECRClient } from '@aws-sdk/client-ecr';
import { beforeEach, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../lib/aws/client-factory';
import { isActivating, storageClassActions, updateImageStorageClass } from './storage-class-api';

vi.mock('../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const send = vi.fn();
const endpoint = 'http://127.0.0.1:8313';
const name = 'team/app';
const digest = 'sha256:abcd';
const signal = new AbortController().signal;
const known = (value: string) => ({ kind: 'known', value });

beforeEach(() => {
  send.mockReset();
  vi.mocked(createAwsClient).mockReturnValue({ send } as unknown as ECRClient);
});

it.each([
  ['ARCHIVE', 'ARCHIVED'],
  ['STANDARD', 'ACTIVATING'],
] as const)('updates the storage class to %s and reads the status given', async (target, status) => {
  send.mockResolvedValueOnce({ imageStatus: status });
  await expect(updateImageStorageClass(endpoint, name, digest, target, signal)).resolves.toEqual(known(status));
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(UpdateImageStorageClassCommand), { abortSignal: signal });
  expect(send.mock.calls[0]?.[0]).toHaveProperty('input', {
    repositoryName: name,
    imageId: { imageDigest: digest },
    targetStorageClass: target,
  });
});

it('keeps a rejected storage class update', async () => {
  const code = 'ImageStorageClassUpdateNotSupportedException';
  send.mockRejectedValueOnce({ name: code, $fault: 'client', $metadata: { httpStatusCode: 400 } });
  await expect(updateImageStorageClass(endpoint, name, digest, 'ARCHIVE', signal)).rejects.toMatchObject({
    failure: { kind: 'other', operation: 'UpdateImageStorageClass', code },
  });
});

it.each([
  [{ kind: 'known', value: 'ACTIVE' }, false, true, false],
  [{ kind: 'known', value: 'ARCHIVED' }, false, false, true],
  [{ kind: 'known', value: 'ACTIVATING' }, true, false, false],
  [{ kind: 'given', value: 'NEW' }, false, true, true],
  [{ kind: 'given', value: 'ACTIVATING' }, false, true, true],
  [{ kind: 'given', value: undefined }, false, true, true],
] as const)('decides activation and available actions from %j', (status, activating, archive, restore) => {
  expect(isActivating(status)).toBe(activating);
  expect(storageClassActions(status)).toEqual({ archive, restore });
});
