import type { ScreenNavigation, ServiceScreen } from '../../screens';
import { ApiDetailPage } from './pages/api-detail';
import { ApiListPage } from './pages/api-list';
import { CreateApiPage } from './pages/create-api';
import { EditApiPage } from './pages/edit-api';
import {
  APPSYNC_PATH,
  CREATE_API_PATH,
  CREATE_API_TITLE,
  EDIT_API_PATH,
  EDIT_API_TITLE,
  GRAPHQL_API_PATH,
  GRAPHQL_APIS_PATH,
  GRAPHQL_APIS_TITLE,
  graphqlApiPath,
} from './paths';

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
    paths: [CREATE_API_PATH],
    title: CREATE_API_TITLE,
    crumbs: [{ text: GRAPHQL_APIS_TITLE, href: GRAPHQL_APIS_PATH }, { text: CREATE_API_TITLE }],
    navigation,
    Page: CreateApiPage,
  },
  {
    paths: [EDIT_API_PATH],
    title: EDIT_API_TITLE,
    crumbs: ({ api_id }) => [
      { text: GRAPHQL_APIS_TITLE, href: GRAPHQL_APIS_PATH },
      { text: api_id ?? 'GraphQL API', href: graphqlApiPath(api_id ?? '') },
      { text: EDIT_API_TITLE },
    ],
    navigation,
    Page: EditApiPage,
  },
  {
    paths: [GRAPHQL_API_PATH],
    title: ({ api_id }) => api_id ?? 'GraphQL API',
    crumbs: ({ api_id }) => [{ text: GRAPHQL_APIS_TITLE, href: GRAPHQL_APIS_PATH }, { text: api_id ?? 'GraphQL API' }],
    navigation,
    Page: ApiDetailPage,
  },
];
