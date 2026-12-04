import { CreateRepositoryCommand, type CreateRepositoryCommandInput, type ECRClient } from '@aws-sdk/client-ecr';
import { beforeEach, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../lib/aws/client-factory';
import { createRepository } from './create-api';

vi.mock('../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const endpoint = 'http://127.0.0.1:8306';
const send = vi.fn();
const input: CreateRepositoryCommandInput = {
  repositoryName: 'team/app',
  imageTagMutability: 'IMMUTABLE_WITH_EXCLUSION',
  imageTagMutabilityExclusionFilters: [{ filterType: 'WILDCARD', filter: 'dev-*' }],
  imageScanningConfiguration: { scanOnPush: true },
  encryptionConfiguration: { encryptionType: 'KMS' },
  tags: [{ Key: 'team', Value: 'dev' }],
};

beforeEach(() => {
  send.mockReset();
  vi.mocked(createAwsClient).mockReturnValue({ send } as unknown as ECRClient);
});

it('sends CreateRepository with the given request and returns the repository in the answer', async () => {
  const signal = new AbortController().signal;
  const repository = { repositoryName: 'team/app', imageTagMutability: 'IMMUTABLE_WITH_EXCLUSION' };
  send.mockResolvedValue({ repository });

  await expect(createRepository(endpoint, input, signal)).resolves.toEqual(repository);
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(CreateRepositoryCommand), { abortSignal: signal });
  expect(send.mock.calls[0]?.[0]).toHaveProperty('input', input);
  expect(send.mock.calls[0]?.[0]).not.toHaveProperty('input.registryId');
});

it('keeps the operation, code and message of a rejected create', async () => {
  send.mockRejectedValue({
    name: 'RepositoryAlreadyExistsException',
    message: 'The repository already exists.',
    $fault: 'client',
    $metadata: { httpStatusCode: 400 },
  });

  await expect(createRepository(endpoint, input, new AbortController().signal)).rejects.toMatchObject({
    failure: {
      kind: 'other',
      operation: 'CreateRepository',
      code: 'RepositoryAlreadyExistsException',
      message: 'The repository already exists.',
    },
  });
});
