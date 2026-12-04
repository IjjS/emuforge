import {
  PutImageScanningConfigurationCommand,
  PutImageTagMutabilityCommand,
  TagResourceCommand,
  UntagResourceCommand,
  type ECRClient,
} from '@aws-sdk/client-ecr';
import { beforeEach, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../lib/aws/client-factory';
import { putScanOnPush, putTagMutability, tagRepository, untagRepository } from './update-api';

vi.mock('../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const endpoint = 'http://127.0.0.1:8306';
const repositoryName = 'team/app';
const resourceArn = 'arn:aws:ecr:us-east-1:000000000000:repository/team/app';
const signal = new AbortController().signal;
const send = vi.fn();

beforeEach(() => {
  send.mockReset();
  send.mockResolvedValue({});
  vi.mocked(createAwsClient).mockReturnValue({ send } as unknown as ECRClient);
});

it.each(['MUTABLE', 'IMMUTABLE_WITH_EXCLUSION'] as const)('omits absent filters with %s', async (mutability) => {
  await putTagMutability(endpoint, repositoryName, mutability, [], signal);

  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(PutImageTagMutabilityCommand), { abortSignal: signal });
  expect(send.mock.calls[0]?.[0]).toHaveProperty('input', { repositoryName, imageTagMutability: mutability });
  expect(send.mock.calls[0]?.[0]).not.toHaveProperty('input.imageTagMutabilityExclusionFilters');
});

it('sends the filters as wildcards in order', async () => {
  await putTagMutability(endpoint, repositoryName, 'IMMUTABLE_WITH_EXCLUSION', ['dev-*', 'latest'], signal);

  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(PutImageTagMutabilityCommand), { abortSignal: signal });
  expect(send.mock.calls[0]?.[0]).toHaveProperty('input', {
    repositoryName,
    imageTagMutability: 'IMMUTABLE_WITH_EXCLUSION',
    imageTagMutabilityExclusionFilters: [
      { filterType: 'WILDCARD', filter: 'dev-*' },
      { filterType: 'WILDCARD', filter: 'latest' },
    ],
  });
});

it.each([true, false])('sends scan on push %s', async (scanOnPush) => {
  await putScanOnPush(endpoint, repositoryName, scanOnPush, signal);

  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(PutImageScanningConfigurationCommand), {
    abortSignal: signal,
  });
  expect(send.mock.calls[0]?.[0]).toHaveProperty('input', {
    repositoryName,
    imageScanningConfiguration: { scanOnPush },
  });
});

it('sends tags in order as Key and Value', async () => {
  await tagRepository(
    endpoint,
    resourceArn,
    [
      { key: 'team', value: 'dev' },
      { key: 'status', value: '' },
    ],
    signal,
  );

  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(TagResourceCommand), { abortSignal: signal });
  expect(send.mock.calls[0]?.[0]).toHaveProperty('input', {
    resourceArn,
    tags: [
      { Key: 'team', Value: 'dev' },
      { Key: 'status', Value: '' },
    ],
  });
});

it('sends removed keys, including the empty key', async () => {
  await untagRepository(endpoint, resourceArn, ['team', ''], signal);

  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(UntagResourceCommand), { abortSignal: signal });
  expect(send.mock.calls[0]?.[0]).toHaveProperty('input', { resourceArn, tagKeys: ['team', ''] });
});

it.each([
  ['PutImageTagMutability', () => putTagMutability(endpoint, repositoryName, 'IMMUTABLE', [], signal)],
  ['PutImageScanningConfiguration', () => putScanOnPush(endpoint, repositoryName, true, signal)],
  ['TagResource', () => tagRepository(endpoint, resourceArn, [{ key: 'team', value: 'dev' }], signal)],
  ['UntagResource', () => untagRepository(endpoint, resourceArn, [''], signal)],
] as const)('identifies a refused %s', async (operation, run) => {
  send.mockRejectedValue({
    name: 'InvalidParameterException',
    message: 'Invalid setting.',
    $fault: 'client',
    $metadata: { httpStatusCode: 400 },
  });

  await expect(run()).rejects.toMatchObject({
    failure: { kind: 'other', operation, code: 'InvalidParameterException', message: 'Invalid setting.' },
  });
});
