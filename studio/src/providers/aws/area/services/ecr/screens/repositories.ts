import type { ScreenNavigation, ServiceScreen } from '../../../screens';
import { RepositoriesPage } from '../pages/repositories-page';
import { ECR_PATH, REPOSITORIES_PATH } from '../paths';

export const NAVIGATION: ScreenNavigation = {
  header: { text: 'ECR', href: ECR_PATH },
  activeHref: REPOSITORIES_PATH,
};

export const REPOSITORIES_SCREENS: readonly ServiceScreen[] = [
  {
    paths: [REPOSITORIES_PATH],
    title: 'Repositories',
    crumbs: [{ text: 'Repositories' }],
    navigation: NAVIGATION,
    Page: RepositoriesPage,
  },
];
