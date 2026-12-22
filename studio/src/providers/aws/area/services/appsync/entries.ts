import type { EntryGroup } from '../../entries';
import { APPSYNC_PATH, GRAPHQL_APIS_PATH, GRAPHQL_APIS_TITLE } from './paths';

const APIS_PATH = `${APPSYNC_PATH}/apis`;

export const INTRODUCTION = 'Manage GraphQL APIs, their authorization settings and tags.';

export const ENTRIES: readonly EntryGroup[] = [
  {
    entries: [
      { label: GRAPHQL_APIS_TITLE, path: GRAPHQL_APIS_PATH, listedBy: 'ListGraphqlApis' },
      {
        label: 'API keys',
        path: `${APPSYNC_PATH}/api-keys`,
        listedBy: 'ListApiKeys',
        listedInside: GRAPHQL_APIS_PATH,
      },
      { label: 'APIs', path: APIS_PATH, listedBy: 'ListApis' },
      {
        label: 'Channel namespaces',
        path: `${APPSYNC_PATH}/channel-namespaces`,
        listedBy: 'ListChannelNamespaces',
        listedInside: APIS_PATH,
      },
      {
        label: 'Data sources',
        path: `${APPSYNC_PATH}/data-sources`,
        listedBy: 'ListDataSources',
        listedInside: GRAPHQL_APIS_PATH,
      },
      { label: 'Domain names', path: `${APPSYNC_PATH}/domain-names`, listedBy: 'ListDomainNames' },
      {
        label: 'Functions',
        path: `${APPSYNC_PATH}/functions`,
        listedBy: 'ListFunctions',
        listedInside: GRAPHQL_APIS_PATH,
      },
      {
        label: 'Source API associations',
        path: `${APPSYNC_PATH}/source-api-associations`,
        listedBy: 'ListSourceApiAssociations',
        listedInside: GRAPHQL_APIS_PATH,
      },
    ],
  },
];
