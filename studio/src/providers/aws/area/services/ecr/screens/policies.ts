import type { ScreenCrumbs, ServiceScreen } from '../../../screens';
import { LifecyclePolicyPage } from '../pages/lifecycle-policy-page';
import { RepositoryPolicyPage } from '../pages/repository-policy-page';
import {
  isRepositoryName,
  LIFECYCLE_POLICY_PATH,
  REPOSITORIES_PATH,
  REPOSITORY_POLICY_PATH,
  repositoryName,
  repositoryPath,
} from '../paths';
import { NAVIGATION } from './repositories';

function crumbs(query: URLSearchParams, current: string): ScreenCrumbs {
  const name = repositoryName(query);
  return [
    { text: 'Repositories', href: REPOSITORIES_PATH },
    ...(isRepositoryName(name) ? [{ text: name, href: repositoryPath(name) }] : []),
    { text: current },
  ];
}

export const POLICY_SCREENS: readonly ServiceScreen[] = [
  {
    paths: [REPOSITORY_POLICY_PATH],
    title: 'Edit repository policy',
    crumbs: (_params, query) => crumbs(query, 'Repository policy'),
    navigation: NAVIGATION,
    Page: RepositoryPolicyPage,
  },
  {
    paths: [LIFECYCLE_POLICY_PATH],
    title: 'Edit lifecycle policy',
    crumbs: (_params, query) => crumbs(query, 'Lifecycle policy'),
    navigation: NAVIGATION,
    Page: LifecyclePolicyPage,
  },
];
