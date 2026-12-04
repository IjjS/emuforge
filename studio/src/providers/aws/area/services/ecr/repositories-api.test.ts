import {
  DeleteRepositoryCommand,
  DescribeRepositoriesCommand,
  type ECRClient,
  ListTagsForResourceCommand,
} from '@aws-sdk/client-ecr';
import { beforeEach, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../lib/aws/client-factory';
import { deleteRepository, listRepositories, listRepositoryTags, readRepository } from './repositories-api';

vi.mock('../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const endpoint = 'http://127.0.0.1:8306';
const name = 'team/app';
const arn = 'arn:aws:ecr:us-east-1:000000000000:repository/team/app';
const repository = { repositoryName: name, repositoryArn: arn };
const send = vi.fn();

beforeEach(() => {
  send.mockReset();
  vi.mocked(createAwsClient).mockReturnValue({ send } as unknown as ECRClient);
});

it('describes pages of 25 and returns repositories and the next token in the supplied order', async () => {
  const repositories = [repository, { repositoryName: 'another' }];
  const signal = new AbortController().signal;
  send.mockResolvedValueOnce({ repositories, nextToken: 'next' }).mockResolvedValueOnce({});

  expect(await listRepositories(endpoint, undefined, signal)).toEqual({ items: repositories, next: 'next' });
  expect(send).toHaveBeenNthCalledWith(1, expect.any(DescribeRepositoriesCommand), { abortSignal: signal });
  expect(send.mock.calls[0]?.[0]).toHaveProperty('input', { maxResults: 25 });

  expect(await listRepositories(endpoint, 'next', signal)).toEqual({ items: [] });
  expect(send).toHaveBeenNthCalledWith(2, expect.any(DescribeRepositoriesCommand), { abortSignal: signal });
  expect(send.mock.calls[1]?.[0]).toHaveProperty('input', { maxResults: 25, nextToken: 'next' });
});

it('describes one repository by exact name and returns it when found', async () => {
  const signal = new AbortController().signal;
  send.mockResolvedValueOnce({ repositories: [repository] });

  expect(await readRepository(endpoint, name, signal)).toEqual({ kind: 'found', repository });
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(DescribeRepositoriesCommand), { abortSignal: signal });
  expect(send.mock.calls[0]?.[0]).toHaveProperty('input', { repositoryNames: [name] });
});

it('reports the service code RepositoryNotFoundException as a missing repository', async () => {
  send.mockRejectedValueOnce({
    name: 'RepositoryNotFoundException',
    $fault: 'client',
    $metadata: { httpStatusCode: 400 },
  });
  await expect(readRepository(endpoint, name, new AbortController().signal)).resolves.toEqual({ kind: 'not-found' });
});

it('reports another service code as a DescribeRepositories failure', async () => {
  send.mockRejectedValueOnce({
    name: 'ServerException',
    message: 'Could not read the repository',
    $fault: 'server',
    $metadata: { httpStatusCode: 500 },
  });
  await expect(readRepository(endpoint, name, new AbortController().signal)).rejects.toMatchObject({
    failure: {
      kind: 'other',
      operation: 'DescribeRepositories',
      code: 'ServerException',
      message: 'Could not read the repository',
    },
  });
});

it('reports an empty success for a named repository as a DescribeRepositories failure', async () => {
  send.mockResolvedValueOnce({ repositories: [] });
  await expect(readRepository(endpoint, name, new AbortController().signal)).rejects.toMatchObject({
    failure: { kind: 'other', operation: 'DescribeRepositories' },
  });
});

it('lists tags by ARN and keeps their order and empty keys', async () => {
  const signal = new AbortController().signal;
  const tags = [
    { Key: 'purpose', Value: 'development' },
    { Key: '', Value: 'empty key' },
  ];
  send.mockResolvedValueOnce({ tags }).mockResolvedValueOnce({});

  expect(await listRepositoryTags(endpoint, arn, signal)).toEqual(tags);
  expect(send).toHaveBeenNthCalledWith(1, expect.any(ListTagsForResourceCommand), { abortSignal: signal });
  expect(send.mock.calls[0]?.[0]).toHaveProperty('input', { resourceArn: arn });
  expect(await listRepositoryTags(endpoint, arn, signal)).toEqual([]);
});

it('deletes the named repository with force enabled', async () => {
  const signal = new AbortController().signal;
  send.mockResolvedValueOnce({});

  await deleteRepository(endpoint, name, signal);
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(DeleteRepositoryCommand), { abortSignal: signal });
  expect(send.mock.calls[0]?.[0]).toHaveProperty('input', { repositoryName: name, force: true });
});

it.each([
  ['listRepositories', (signal: AbortSignal) => listRepositories(endpoint, undefined, signal)],
  ['readRepository', (signal: AbortSignal) => readRepository(endpoint, name, signal)],
  ['listRepositoryTags', (signal: AbortSignal) => listRepositoryTags(endpoint, arn, signal)],
  ['deleteRepository', (signal: AbortSignal) => deleteRepository(endpoint, name, signal)],
] as const)('%s rejects a request when its signal aborts', async (_, request) => {
  send.mockReturnValueOnce(new Promise(() => {}));
  const controller = new AbortController();
  const pending = request(controller.signal);
  controller.abort();
  await expect(pending).rejects.toBe(controller.signal.reason);
  await expect(request(controller.signal)).rejects.toBe(controller.signal.reason);
  expect(send).toHaveBeenCalledOnce();
});
