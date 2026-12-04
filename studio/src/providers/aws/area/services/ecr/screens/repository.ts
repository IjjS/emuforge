import type { ScreenParams, ServiceScreen } from '../../../screens';
import { RepositoryPage } from '../pages/repository-page';
import { REPOSITORIES_PATH, REPOSITORY_DETAIL_PATH, repositoryName } from '../paths';
import { NAVIGATION } from './repositories';

function title(_params: ScreenParams, query: URLSearchParams): string {
  return repositoryName(query) || 'Repository';
}

export const REPOSITORY_SCREENS: readonly ServiceScreen[] = [
  {
    paths: [REPOSITORY_DETAIL_PATH],
    title,
    crumbs: (params, query) => [{ text: 'Repositories', href: REPOSITORIES_PATH }, { text: title(params, query) }],
    navigation: NAVIGATION,
    Page: RepositoryPage,
  },
];
