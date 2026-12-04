import type { ServiceScreen } from '../../../screens';
import { CreateRepositoryPage } from '../pages/create-repository-page';
import { EditRepositoryPage } from '../pages/edit-repository-page';
import {
  CREATE_REPOSITORY_PATH,
  EDIT_REPOSITORY_PATH,
  isRepositoryName,
  REPOSITORIES_PATH,
  repositoryName,
  repositoryPath,
} from '../paths';
import { NAVIGATION } from './repositories';

export const FORM_SCREENS: readonly ServiceScreen[] = [
  {
    paths: [CREATE_REPOSITORY_PATH],
    title: 'Create repository',
    crumbs: [{ text: 'Repositories', href: REPOSITORIES_PATH }, { text: 'Create repository' }],
    navigation: NAVIGATION,
    Page: CreateRepositoryPage,
  },
  {
    paths: [EDIT_REPOSITORY_PATH],
    title: 'Edit repository',
    crumbs: (_params, query) => {
      const name = repositoryName(query);
      return [
        { text: 'Repositories', href: REPOSITORIES_PATH },
        ...(isRepositoryName(name) ? [{ text: name, href: repositoryPath(name) }] : []),
        { text: 'Edit' },
      ];
    },
    navigation: NAVIGATION,
    Page: EditRepositoryPage,
  },
];
