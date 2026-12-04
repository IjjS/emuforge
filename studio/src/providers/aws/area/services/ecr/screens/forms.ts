import type { ServiceScreen } from '../../../screens';
import { CreateRepositoryPage } from '../pages/create-repository-page';
import { CREATE_REPOSITORY_PATH, REPOSITORIES_PATH } from '../paths';
import { NAVIGATION } from './repositories';

export const FORM_SCREENS: readonly ServiceScreen[] = [
  {
    paths: [CREATE_REPOSITORY_PATH],
    title: 'Create repository',
    crumbs: [{ text: 'Repositories', href: REPOSITORIES_PATH }, { text: 'Create repository' }],
    navigation: NAVIGATION,
    Page: CreateRepositoryPage,
  },
];
