import { BatchDeleteImageCommand, DescribeImagesCommand, type ECRClient } from '@aws-sdk/client-ecr';
import { beforeEach, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../lib/aws/client-factory';
import { deleteImage, listImages } from './images-api';

vi.mock('../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const send = vi.fn();
const endpoint = 'http://127.0.0.1:8313';
const name = 'team/app';
const digest = 'sha256:' + '1'.repeat(64);
const signal = new AbortController().signal;

beforeEach(() => {
  send.mockReset();
  vi.mocked(createAwsClient).mockReturnValue({ send } as unknown as ECRClient);
});

it('describes all images with no filter or token and preserves the response fields and order', async () => {
  const first = {
    imageDigest: digest,
    imageTags: ['second', 'first'],
    imagePushedAt: new Date('2026-12-01T10:00:00Z'),
    imageSizeInBytes: 1500,
    imageManifestMediaType: 'application/vnd.oci.image.manifest.v1+json',
    imageStatus: 'ARCHIVED',
  };
  const second = { imageDigest: 'sha256:' + '2'.repeat(64), imageStatus: 'ACTIVE' };
  send.mockResolvedValueOnce({ imageDetails: [first, second], nextToken: 'next' }).mockResolvedValueOnce({});
  expect(await listImages(endpoint, name, 'all', undefined, signal)).toEqual({
    items: [first, { ...second, imageTags: [] }],
    next: 'next',
  });
  expect(send).toHaveBeenNthCalledWith(1, expect.any(DescribeImagesCommand), { abortSignal: signal });
  expect(send.mock.calls[0]?.[0]).toHaveProperty('input', { repositoryName: name, maxResults: 25 });
  expect(await listImages(endpoint, name, 'all', undefined, signal)).toEqual({ items: [] });
});

it.each([
  ['tagged', 'TAGGED'],
  ['untagged', 'UNTAGGED'],
] as const)('sends the %s filter and the supplied page token', async (choice, tagStatus) => {
  send.mockResolvedValueOnce({ imageDetails: [] });
  await listImages(endpoint, name, choice, 'next', signal);
  expect(send.mock.calls[0]?.[0]).toHaveProperty('input', {
    repositoryName: name,
    maxResults: 25,
    filter: { tagStatus },
    nextToken: 'next',
  });
});

it.each([
  [[{ imageDigest: digest }]],
  [
    [
      { imageDigest: digest, imageTag: 'one' },
      { imageDigest: digest, imageTag: 'two' },
    ],
  ],
])('deletes by digest and accepts matching deleted IDs', async (imageIds) => {
  send.mockResolvedValueOnce({ imageIds });
  expect(await deleteImage(endpoint, name, digest, signal)).toEqual({ kind: 'deleted' });
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(BatchDeleteImageCommand), { abortSignal: signal });
  expect(send.mock.calls[0]?.[0]).toHaveProperty('input', {
    repositoryName: name,
    imageIds: [{ imageDigest: digest }],
  });
});

it('reports the failure code and reason from a successful HTTP response', async () => {
  send.mockResolvedValueOnce({
    failures: [{ imageId: { imageDigest: digest }, failureCode: 'ImageNotFound', failureReason: 'Already removed' }],
  });
  expect(await deleteImage(endpoint, name, digest, signal)).toEqual({
    kind: 'refused',
    code: 'ImageNotFound',
    reason: 'Already removed',
  });
});

it('refuses when the response includes neither the requested digest nor a failure', async () => {
  send.mockResolvedValueOnce({ imageIds: [{ imageDigest: 'sha256:another' }] });
  expect(await deleteImage(endpoint, name, digest, signal)).toEqual({ kind: 'refused' });
});

it('throws a BatchDeleteImage request failure on a rejected request', async () => {
  send.mockRejectedValueOnce({
    name: 'RepositoryNotFoundException',
    message: 'Repository removed',
    $fault: 'client',
    $metadata: { httpStatusCode: 400 },
  });
  await expect(deleteImage(endpoint, name, digest, signal)).rejects.toMatchObject({
    failure: {
      kind: 'other',
      operation: 'BatchDeleteImage',
      code: 'RepositoryNotFoundException',
      message: 'Repository removed',
    },
  });
});
