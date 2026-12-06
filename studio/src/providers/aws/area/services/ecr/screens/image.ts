import type { ScreenCrumbs, ScreenParams, ServiceScreen } from '../../../screens';
import { ImagePage } from '../pages/image-page';
import { IMAGE_PATH, REPOSITORIES_PATH, imageDigest, isRepositoryName, repositoryName, repositoryPath } from '../paths';
import { NAVIGATION } from './repositories';

function title(_params: ScreenParams, query: URLSearchParams): string {
  return imageDigest(query) || 'Image';
}

function crumbs(params: ScreenParams, query: URLSearchParams): ScreenCrumbs {
  const name = repositoryName(query);
  return [
    { text: 'Repositories', href: REPOSITORIES_PATH },
    ...(isRepositoryName(name) ? [{ text: name, href: repositoryPath(name) }] : []),
    { text: title(params, query) },
  ];
}

export const IMAGE_SCREEN: ServiceScreen = {
  paths: [IMAGE_PATH],
  title,
  crumbs,
  navigation: NAVIGATION,
  Page: ImagePage,
};
