import { CreateRepositoryCommand, type CreateRepositoryCommandInput, type Repository } from '@aws-sdk/client-ecr';

import { RequestError, UNREADABLE_ANSWER } from '../../../../../lib/aws/request';
import { sendEcr } from './client';

export const CREATE_REPOSITORY = 'CreateRepository';

export async function createRepository(
  endpoint: string,
  input: CreateRepositoryCommandInput,
  signal: AbortSignal,
): Promise<Repository & { repositoryName: string }> {
  const { repository } = await sendEcr(
    endpoint,
    CREATE_REPOSITORY,
    (client, abortSignal) => client.send(new CreateRepositoryCommand(input), { abortSignal }),
    signal,
  );
  if (repository?.repositoryName === undefined || repository.repositoryName === '') {
    throw new RequestError({ kind: 'other', operation: CREATE_REPOSITORY, code: UNREADABLE_ANSWER });
  }
  return { ...repository, repositoryName: repository.repositoryName };
}
