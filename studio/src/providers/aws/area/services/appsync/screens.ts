import type { ScreenNavigation, ServiceScreen } from '../../screens';
import { APPSYNC_PATH, GRAPHQL_API_PATH, GRAPHQL_APIS_PATH, GRAPHQL_APIS_TITLE } from './paths';
import { ApiDetailPage } from './pages/api-detail';
import { ApiListPage } from './pages/api-list';

const navigation: ScreenNavigation = {
  header: { text: 'AppSync', href: APPSYNC_PATH },
  activeHref: GRAPHQL_APIS_PATH,
};

export const SCREENS: readonly ServiceScreen[] = [
  {
    paths: [GRAPHQL_APIS_PATH],
    title: GRAPHQL_APIS_TITLE,
    crumbs: [{ text: GRAPHQL_APIS_TITLE }],
    navigation,
    Page: ApiListPage,
  },
  {
    paths: [GRAPHQL_API_PATH],
    title: ({ api_id }) => api_id ?? 'GraphQL API',
    crumbs: ({ api_id }) => [{ text: GRAPHQL_APIS_TITLE, href: GRAPHQL_APIS_PATH }, { text: api_id ?? 'GraphQL API' }],
    navigation,
    Page: ApiDetailPage,
  },
];
