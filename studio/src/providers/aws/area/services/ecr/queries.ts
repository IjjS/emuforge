import { useQuery } from '@tanstack/react-query';

import { noEndpoint, useTokenListing } from '../../components/use-token-listing';
import type { ImageChoice } from './images-api';
import { isRepositoryName } from './paths';
import {
  DESCRIBE_REPOSITORIES,
  listRepositories,
  listRepositoryTags,
  readRepository,
  REPOSITORIES_PAGE_SIZE,
} from './repositories-api';

export const ECR_KEYS = {
  repositories: ['ecr', 'repositories', REPOSITORIES_PAGE_SIZE],
  repository: (endpoint: string | undefined, name: string) => ['ecr', 'repository', endpoint, name],
  repositoryTags: (endpoint: string | undefined, arn: string | undefined) => ['ecr', 'repository-tags', endpoint, arn],
  repositoryPolicy: (endpoint: string | undefined, name: string) => ['ecr', 'repository-policy', endpoint, name],
  lifecyclePolicy: (endpoint: string | undefined, name: string) => ['ecr', 'lifecycle-policy', endpoint, name],
  lifecyclePreview: (
    endpoint: string | undefined,
    name: string,
    started: number,
    choice: ImageChoice,
    token: string | undefined,
  ) => ['ecr', 'lifecycle-preview', endpoint, name, started, choice, token],
} as const;

export function useRepositoriesListing(endpoint: string | undefined) {
  return useTokenListing({
    key: ECR_KEYS.repositories,
    endpoint,
    operation: DESCRIBE_REPOSITORIES,
    read: listRepositories,
  });
}

export function useRepository(endpoint: string | undefined, name: string) {
  return useQuery({
    queryKey: ECR_KEYS.repository(endpoint, name),
    queryFn: ({ signal }) => (endpoint === undefined ? noEndpoint() : readRepository(endpoint, name, signal)),
    enabled: endpoint !== undefined && isRepositoryName(name),
    refetchOnMount: 'always',
    gcTime: 0,
    retry: false,
  });
}

export function useRepositoryTags(endpoint: string | undefined, arn: string | undefined) {
  return useQuery({
    queryKey: ECR_KEYS.repositoryTags(endpoint, arn),
    queryFn: ({ signal }) => {
      if (endpoint === undefined) noEndpoint();
      if (arn === undefined) throw new Error("The repository's ARN is not known yet.");
      return listRepositoryTags(endpoint, arn, signal);
    },
    enabled: endpoint !== undefined && arn !== undefined,
    refetchOnMount: 'always',
    gcTime: 0,
    retry: false,
  });
}
