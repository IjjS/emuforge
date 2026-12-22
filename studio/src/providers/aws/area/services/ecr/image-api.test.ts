import { BatchDeleteImageCommand, DescribeImagesCommand, type ECRClient } from '@aws-sdk/client-ecr';
import { beforeEach, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../lib/aws/client-factory';
import { EngineCommandSessionRefusal } from '../../../../../lib/aws/engine-session';
import { RequestError } from '../../../../../lib/aws/request';
import { readImage, removeTag } from './image-api';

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

const image = {
  imageDigest: digest,
  repositoryName: name,
  imagePushedAt: new Date(1000),
  imageSizeInBytes: 853,
  imageManifestMediaType: 'application/vnd.oci.image.manifest.v1+json',
  artifactMediaType: 'application/vnd.oci.image.config.v1+json',
};

it.each([{ imageTags: undefined }, { imageTags: ['a', 'b'] }])(
  'reads by digest with tags %j',
  async ({ imageTags }) => {
    send.mockResolvedValueOnce({ imageDetails: [{ ...image, imageTags }] });

    await expect(readImage(endpoint, name, digest, signal)).resolves.toStrictEqual({
      kind: 'found',
      image: { ...image, imageTags: imageTags ?? [], imageStatus: given(undefined) },
    });
    expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(DescribeImagesCommand), { abortSignal: signal });
    expect(send.mock.calls[0]?.[0]).toHaveProperty('input', {
      repositoryName: name,
      imageIds: [{ imageDigest: digest }],
    });
  },
);

it.each([
  ['ACTIVE', known('ACTIVE')],
  ['ARCHIVED', known('ARCHIVED')],
  ['ACTIVATING', known('ACTIVATING')],
  ['NEW', given('NEW')],
  [undefined, given(undefined)],
] as const)('classifies image status %s', async (imageStatus, expected) => {
  send.mockResolvedValueOnce({ imageDetails: [{ ...image, imageStatus }] });
  await expect(readImage(endpoint, name, digest, signal)).resolves.toMatchObject({
    image: { imageStatus: expected },
  });
});

const movedTag = 'release';
const imageNotFound = 'ImageNotFoundException';
const repositoryNotFound = 'RepositoryNotFoundException';
const describeFailure = (code: string) =>
  ({
    kind: 'other',
    operation: 'DescribeImages',
    code,
  }) as const;

it.each([
  [imageNotFound, 'image-not-found'],
  [repositoryNotFound, 'repository-not-found'],
])('reads %s as %s', async (code, kind) => {
  send.mockRejectedValueOnce(new RequestError(describeFailure(code)));
  await expect(readImage(endpoint, name, digest, signal)).resolves.toEqual({ kind });
});

it.each([
  [imageNotFound, readImage],
  [repositoryNotFound, readImage],
  [
    imageNotFound,
    (origin: string, repository: string, id: string, abort: AbortSignal) =>
      removeTag(origin, repository, id, movedTag, abort),
  ],
] as const)('keeps a guarded %s refusal', async (code, read) => {
  const failure = describeFailure(code);
  send.mockRejectedValueOnce(new EngineCommandSessionRefusal({ Code: code }));
  await expect(read(endpoint, name, digest, signal)).rejects.toMatchObject({
    failure: { ...failure, sessionRefused: true },
  });

  const controller = new AbortController();
  const reason = new RequestError(failure);
  send.mockImplementationOnce(() => {
    controller.abort(reason);
    return Promise.reject(reason);
  });
  await expect(read(endpoint, name, digest, controller.signal)).rejects.toBe(reason);
  expect(send).toHaveBeenCalledTimes(2);
});

it.each(['InvalidParameterException', 'SomethingElse'])('keeps the DescribeImages refusal %s', async (code) => {
  const failure = { ...describeFailure(code), message: 'The read was refused' };
  send.mockRejectedValueOnce(new RequestError(failure));
  await expect(readImage(endpoint, name, digest, signal)).rejects.toMatchObject({ failure });
});

it('reads an empty successful DescribeImages answer as image not found', async () => {
  send.mockResolvedValueOnce({ imageDetails: [] });
  await expect(readImage(endpoint, name, digest, signal)).resolves.toEqual({ kind: 'image-not-found' });
});

it.each(['release', 'a /é'.padEnd(128, 'x')])(
  'reads by digest before deleting the matching tag %j by itself',
  async (imageTag) => {
    send
      .mockResolvedValueOnce({ imageDetails: [{ ...image, imageTags: ['other', imageTag] }] })
      .mockResolvedValueOnce({ imageIds: [{ imageDigest: digest, imageTag }] });

    await expect(removeTag(endpoint, name, digest, imageTag, signal)).resolves.toEqual({ kind: 'removed' });
    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenNthCalledWith(1, expect.any(DescribeImagesCommand), { abortSignal: signal });
    expect(send.mock.calls[0]?.[0]).toHaveProperty('input', {
      repositoryName: name,
      imageIds: [{ imageDigest: digest }],
    });
    expect(send).toHaveBeenNthCalledWith(2, expect.any(BatchDeleteImageCommand), { abortSignal: signal });
    expect(send.mock.calls[1]?.[0]).toHaveProperty('input', {
      repositoryName: name,
      imageIds: [{ imageTag }],
    });
  },
);

it.each([
  ['missing image details', {}],
  ['no image details', { imageDetails: [] }],
  ['missing tags', { imageDetails: [image] }],
  ['no tags', { imageDetails: [{ ...image, imageTags: [] }] }],
  ['other tags', { imageDetails: [{ ...image, imageTags: ['other', 'Release', 'release-older'] }] }],
])('returns moved after a digest-only read with %s', async (_case, answer) => {
  send.mockResolvedValueOnce(answer);
  await expect(removeTag(endpoint, name, digest, movedTag, signal)).resolves.toStrictEqual({ kind: 'moved' });
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(DescribeImagesCommand), { abortSignal: signal });
  expect(send.mock.calls[0]?.[0]).toHaveProperty('input', {
    repositoryName: name,
    imageIds: [{ imageDigest: digest }],
  });
});

it('returns moved if the image no longer exists', async () => {
  send.mockRejectedValueOnce(new RequestError(describeFailure(imageNotFound)));
  await expect(removeTag(endpoint, name, digest, movedTag, signal)).resolves.toStrictEqual({ kind: 'moved' });
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(DescribeImagesCommand), { abortSignal: signal });
});

it.each(['InvalidParameterException', repositoryNotFound])(
  'keeps the lookup failure %s and sends no delete',
  async (code) => {
    const failure = { ...describeFailure(code), message: 'The tag no longer names this image' };
    send.mockRejectedValueOnce(new RequestError(failure));
    await expect(removeTag(endpoint, name, digest, movedTag, signal)).rejects.toMatchObject({ failure });
    expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(DescribeImagesCommand), { abortSignal: signal });
  },
);

it('keeps the cancellation of a lookup and sends no delete', async () => {
  const controller = new AbortController();
  send.mockResolvedValueOnce({ imageDetails: [{ ...image, imageTags: [movedTag] }] });
  const removal = removeTag(endpoint, name, digest, movedTag, controller.signal);
  controller.abort();
  await expect(removal).rejects.toBe(controller.signal.reason);
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(DescribeImagesCommand), { abortSignal: controller.signal });
});

it.each([
  [{ imageIds: [{ imageTag: 'other' }] }, undefined, undefined],
  [{ failures: [{ failureCode: 'ImageNotFound', failureReason: 'No such tag' }] }, 'ImageNotFound', 'No such tag'],
  [{}, undefined, undefined],
])('reads a delete answer without the requested tag as refused', async (answer, code, reason) => {
  send.mockResolvedValueOnce({ imageDetails: [{ ...image, imageTags: [movedTag] }] }).mockResolvedValueOnce(answer);
  await expect(removeTag(endpoint, name, digest, movedTag, signal)).resolves.toStrictEqual({
    kind: 'refused',
    code,
    reason,
  });
});

it('keeps a rejection of BatchDeleteImage', async () => {
  send.mockResolvedValueOnce({ imageDetails: [{ ...image, imageTags: [movedTag] }] }).mockRejectedValueOnce({
    name: 'ServerException',
    message: 'Could not remove the tag',
    $fault: 'server',
    $metadata: { httpStatusCode: 500 },
  });
  await expect(removeTag(endpoint, name, digest, movedTag, signal)).rejects.toMatchObject({
    failure: {
      kind: 'other',
      operation: 'BatchDeleteImage',
      code: 'ServerException',
      message: 'Could not remove the tag',
    },
  });
});
