import {
  DeleteRepositoryCommand,
  DescribeRepositoriesCommand,
  ListTagsForResourceCommand,
  type Repository,
  type Tag,
} from '@aws-sdk/client-ecr';

import { RequestError, UNREADABLE_ANSWER } from '../../../../../lib/aws/request';
import type { TokenPage } from '../../components/use-token-listing';
import { sendEcr } from './client';

export const REPOSITORIES_PAGE_SIZE = 25;
export const DESCRIBE_REPOSITORIES = 'DescribeRepositories';
export const LIST_REPOSITORY_TAGS = 'ListTagsForResource';
export const DELETE_REPOSITORY = 'DeleteRepository';

export type RepositoryRead = { kind: 'found'; repository: Repository } | { kind: 'not-found' };

export async function listRepositories(
  endpoint: string,
  token: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<Repository>> {
  const output = await sendEcr(
    endpoint,
    DESCRIBE_REPOSITORIES,
    (client, abortSignal) =>
      client.send(
        new DescribeRepositoriesCommand({
          maxResults: REPOSITORIES_PAGE_SIZE,
          ...(token === undefined ? {} : { nextToken: token }),
        }),
        { abortSignal },
      ),
    signal,
  );
  return {
    items: output.repositories ?? [],
    ...(output.nextToken === undefined ? {} : { next: output.nextToken }),
  };
}

export async function readRepository(endpoint: string, name: string, signal: AbortSignal): Promise<RepositoryRead> {
  const output = await sendEcr(
    endpoint,
    DESCRIBE_REPOSITORIES,
    (client, abortSignal) =>
      client.send(new DescribeRepositoriesCommand({ repositoryNames: [name] }), { abortSignal }),
    signal,
  ).catch((error: unknown) => {
    if (
      !signal.aborted &&
      error instanceof RequestError &&
      error.failure.kind === 'other' &&
      error.failure.sessionRefused !== true &&
      error.failure.code === 'RepositoryNotFoundException'
    ) {
      return undefined;
    }
    throw error;
  });
  if (output === undefined) return { kind: 'not-found' };
  const repository = output.repositories?.[0];
  if (repository === undefined) {
    throw new RequestError({ kind: 'other', operation: DESCRIBE_REPOSITORIES, code: UNREADABLE_ANSWER });
  }
  return { kind: 'found', repository };
}

export async function listRepositoryTags(endpoint: string, arn: string, signal: AbortSignal): Promise<Tag[]> {
  const output = await sendEcr(
    endpoint,
    LIST_REPOSITORY_TAGS,
    (client, abortSignal) => client.send(new ListTagsForResourceCommand({ resourceArn: arn }), { abortSignal }),
    signal,
  );
  return output.tags ?? [];
}

export async function deleteRepository(endpoint: string, name: string, signal: AbortSignal): Promise<void> {
  await sendEcr(
    endpoint,
    DELETE_REPOSITORY,
    (client, abortSignal) =>
      client.send(new DeleteRepositoryCommand({ repositoryName: name, force: true }), { abortSignal }),
    signal,
  );
}
